import { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Group, Row } from '@/components/group';
import { Enter } from '@/components/motion';
import { Label, Screen, T, Tile } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { FloatingInput } from '@/components/ui/floating-input';
import { Progress } from '@/components/ui/progress';
import { toast } from '@/components/ui/toast';
import { ippUsable, probePrinter, scanLan, type FoundHelper, type FoundPrinter } from '@/lib/discovery';
import { useT } from '@/lib/i18n';
import { useKit } from '@/lib/kit';
import { createJob, renderToFiles, runJob } from '@/lib/print-job';
import { activeProfile, newProfile, saveProfile, setState, type PrinterProfile } from '@/lib/store';

type Phase = 'scan' | 'choose' | 'testing' | 'confirm' | 'helperBetter';

/**
 * Setup wizard (printer-helper-final-architecture.md §2): the app picks the route, the operator only confirms the test print.
 * Wi-Fi printer that takes PDF → Route W (Android). Otherwise / on iOS → PC Helper. Nothing → fallbacks.
 */
export default function PrinterSetup() {
  const t = useT();
  const router = useRouter();
  const { colors } = useKit();
  const ios = Platform.OS === 'ios'; // iOS: no silent IPP → Helper is the one-tap route (spec §2 iOS caveat)
  const [phase, setPhase] = useState<Phase>('scan');
  const [progress, setProgress] = useState(0);
  const [printers, setPrinters] = useState<FoundPrinter[]>([]);
  const [helpers, setHelpers] = useState<FoundHelper[]>([]);
  const [ip, setIp] = useState('');
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState<{ prof: PrinterProfile; jobId: string } | null>(null);
  const scanId = useRef(0);

  const scan = async () => {
    const my = ++scanId.current;
    setPhase('scan'); setProgress(0); setPrinters([]); setHelpers([]);
    await scanLan({
      ipp: !ios,
      onProgress: (p) => my === scanId.current && setProgress(p),
      onFound: (f) => {
        if (my !== scanId.current) return;
        if (f.kind === 'helper') setHelpers((l) => (l.some((x) => x.host === f.host) ? l : [...l, f]));
        else setPrinters((l) => (l.some((x) => x.host === f.host) ? l : [...l, f]));
      },
    });
    if (my === scanId.current) setPhase('choose');
  };
  useEffect(() => {
    const id = setTimeout(scan, 0);
    return () => { clearTimeout(id); scanId.current++; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const paper = activeProfile().paper;
  const usable = printers.filter((p) => ippUsable(p.caps, paper).ok)
    .sort((a, b) => Number(b.caps.mediaReady.some((m) => m.includes('4x6'))) - Number(a.caps.mediaReady.some((m) => m.includes('4x6'))));

  /** Case A: test print straight to the Wi-Fi printer. Silent fallback to the Helper route if it doesn't work. */
  const tryWifi = async (f: FoundPrinter) => {
    if (busy) return;
    const ok = ippUsable(f.caps, paper);
    if (!ok.ok) return setPhase('helperBetter');
    setBusy(true); setPhase('testing');
    const c = f.caps;
    const cur = activeProfile();
    const base = !cur.ipp && !cur.calibrated_at && cur.route !== 'helper' ? cur : newProfile({ paper });
    const prof: PrinterProfile = {
      ...base, route: 'ipp', name: c.makeModel || 'Wi-Fi printer',
      ipp: { uri: c.uri, uuid: c.uuid, model: c.makeModel, pdf: c.pdf, media: c.media, mediaTypes: c.mediaTypes, mediaCol: c.mediaCol, scalingNone: c.scalingNone, qualities: c.qualities, color: c.color },
      media: c.laser ? 'plain' : base.media,
    };
    try {
      const r = await renderToFiles(null, prof.paper, 1, prof);
      const job = createJob(r, { kind: 'test', profile: prof, route: 'ipp' });
      saveProfile(prof); // saved (not default yet) so the job engine can find it
      setTesting({ prof, jobId: job.id });
      const done = await runJob(job.id).catch(() => null);
      setPhase(done && done.status !== 'failed' && done.status !== 'queued' ? 'confirm' : 'helperBetter');
    } catch { setPhase('helperBetter'); } finally { setBusy(false); }
  };

  const addByIp = async () => {
    setBusy(true);
    const f = await probePrinter(ip.trim(), 3000);
    setBusy(false);
    if (!f) return toast.error(t.nothingFound);
    setPrinters((l) => [...l.filter((x) => x.host !== f.host), f]);
    tryWifi(f);
  };

  const confirmed = () => {
    if (!testing) return;
    saveProfile({ ...testing.prof, last_ok_job_at: Date.now() }, true);
    router.replace('/calibration');
  };

  /** Route W didn't produce paper → silently move on to the Helper route; the test profile is dropped. */
  const notPrinted = () => {
    if (testing) setState((st) => ({ profiles: st.profiles.filter((x) => x.id !== testing.prof.id || st.profileId === x.id) }));
    setTesting(null);
    setPhase('helperBetter');
  };

  const pdfOnly = () => {
    saveProfile({ ...activeProfile(), route: 'system' }, true);
    router.back();
  };

  const scanning = phase === 'scan';
  return (
    <Screen title={t.addPrinterTitle}
      footer={
        <>
          {phase === 'confirm' && <>
            <Button size="lg" block onPress={confirmed}>{t.yesPrinted}</Button>
            <Button size="lg" variant="outline" block onPress={notPrinted}>{t.noPrinted}</Button>
          </>}
          {(phase === 'choose' || phase === 'helperBetter') && <Button variant="ghost" block onPress={scan}>🔍 {t.scanAgain}</Button>}
        </>
      }>
      {(scanning || phase === 'testing') && (
        <View style={{ alignItems: 'center', gap: 14, paddingVertical: 24 }}>
          {scanning ? <Progress variant="circular" size="lg" value={Math.round(progress * 100)} /> : <Progress variant="circular" size="lg" indeterminate />}
          <T size="lg" bold>{scanning ? t.scanning : t.printing}</T>
          <T muted size="sm" style={{ textAlign: 'center' }}>{scanning ? t.scanningHint : t.testSheet}</T>
        </View>
      )}

      {/* Live results while scanning, full choice afterwards */}
      {(phase === 'scan' || phase === 'choose') && (usable.length > 0 || helpers.length > 0) && (
        <Enter i={0}>
          <Group>
            {usable.map((f) => (
              <Row key={f.host} icon="printer" tint="#10B981" title={f.caps.makeModel || f.host} subtitle={`${t.foundWifi} · ${f.host}`}
                right={<Button size="sm" pill onPress={() => tryWifi(f)}>{t.sendTest}</Button>} />
            ))}
            {helpers.map((h) => (
              <Row key={h.host} icon="printer" tint="#7C5CFF" title={t.foundHelper} subtitle={`${h.host} · v${h.health.version}`}
                right={<Button size="sm" pill onPress={() => router.push({ pathname: '/pair', params: { host: h.host } })}>{t.useThis}</Button>} />
            ))}
          </Group>
        </Enter>
      )}
      {phase === 'choose' && usable.some((f) => f.caps.laser) && <T size="sm" style={{ color: colors.warning }}>⚠️ {t.laserWarn}</T>}

      {phase === 'confirm' && (
        <View style={{ alignItems: 'center', gap: 10, paddingVertical: 24 }}>
          <T size="xxl">🖨️</T>
          <T size="xl" bold>{t.didItPrint}</T>
          <T muted style={{ textAlign: 'center' }}>{t.didItPrintHint}</T>
        </View>
      )}

      {phase === 'helperBetter' && (
        <Tile style={{ backgroundColor: colors.muted }}><T style={{ textAlign: 'center' }}>💻 {t.helperBetter}</T></Tile>
      )}

      {(phase === 'choose' || phase === 'helperBetter') && (
        <Enter i={1} style={{ gap: 12 }}>
          {phase === 'choose' && !usable.length && !helpers.length && (
            <View style={{ gap: 6, alignItems: 'center', paddingVertical: 8 }}>
              <T size="lg" bold>{t.nothingFound}</T>
              <T muted size="sm" style={{ textAlign: 'center' }}>{t.nothingFoundHint}</T>
            </View>
          )}
          {ios && <T muted size="sm" style={{ textAlign: 'center' }}>{t.iosHelperNote}</T>}
          <Button size="lg" variant={helpers.length || usable.length ? 'outline' : 'primary'} block onPress={() => router.push('/pair')}>💻 {t.pairHelper}</Button>
          {!ios && (
            <>
              <Label>{t.addByIp}</Label>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <FloatingInput label="IP" placeholder="192.168.1.40" keyboardType="numbers-and-punctuation" autoCapitalize="none" autoCorrect={false}
                    value={ip} onChangeText={(v) => setIp(v.replace(/[^0-9.]/g, ''))} />
                </View>
                <Button loading={busy} disabled={!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip.trim())} onPress={addByIp}>{t.sendTest}</Button>
              </View>
            </>
          )}
          <Button variant="ghost" block onPress={pdfOnly}>📤 {t.pdfOnly}</Button>
        </Enter>
      )}
    </Screen>
  );
}
