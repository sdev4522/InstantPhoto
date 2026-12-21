import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { Screen, T, Tile } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Confetti } from '@/components/ui/confetti';
import { Progress } from '@/components/ui/progress';
import { toast } from '@/components/ui/toast';
import { UpgradeCard } from '@/components/upgrade';
import { canPrint } from '@/lib/api';
import { PrinterError, TransportError } from '@/lib/helper';
import { useT } from '@/lib/i18n';
import { useKit } from '@/lib/kit';
import { wipeFiles } from '@/lib/photo';
import {
  confirmUnknown, createJob, FREE_REPRINT_MS, printViaSystem, rememberLast, renderToFiles, reprintJob, resumeJob, runJob, saveToGallery, sharePdf,
  type JobUpdate, type Rendered,
} from '@/lib/print-job';
import { layoutSheet } from '@/lib/sheet';
import { activeProfile, getSession, getState, resetSession, useStore, type PrintJob } from '@/lib/store';
import { clearPhotoCache, usePhoto } from '@/lib/use-photo';

type Phase = 'rendering' | 'sending' | 'printing' | 'held' | 'unknown' | 'done' | 'failed' | 'offline' | 'quota';

export default function PrintScreen() {
  const t = useT();
  const router = useRouter();
  const { colors } = useKit();
  const { reprint, test, job: jobParam } = useLocalSearchParams<{ reprint?: string; test?: string; job?: string }>();
  const photo = usePhoto();
  const [phase, setPhase] = useState<Phase>('rendering');
  const [code, setCode] = useState('');
  const [warn, setWarn] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [rendered, setRendered] = useState<Rendered | null>(null);
  const [freeAgain, setFreeAgain] = useState(false);
  const started = useRef(false);
  const isTest = test === '1';
  const lang = useStore((st) => st.lang);

  const onUpdate = (u: JobUpdate) => {
    if (u.status === 'sending' || u.status === 'printing') setPhase(u.status);
    if (u.warnings?.includes('INK_LOW')) setWarn(true);
  };

  const drive = async (fn: () => Promise<PrintJob>) => {
    setCode('');
    try {
      const j = await fn();
      if (j.status === 'held') { setCode(j.error ?? 'PAUSED'); setPhase('held'); } else if (j.status === 'unknown') setPhase('unknown'); else setPhase('done');
    } catch (e) {
      if (e instanceof PrinterError) { setCode(e.code); setPhase('failed'); }
      else if (e instanceof TransportError) { setCode(String(e.message)); setPhase(e.message === 'OFFLINE' ? 'offline' : 'failed'); }
      else { setCode('UNKNOWN'); setPhase('failed'); }
    }
  };

  const start = async (j: PrintJob) => {
    setJobId(j.id);
    setFreeAgain(j.kind !== 'test');
    setTimeout(() => setFreeAgain(false), FREE_REPRINT_MS);
    if (j.route === 'system') return drive(async () => { await printViaSystem(j); return { ...j, status: 'done' }; });
    return drive(() => runJob(j.id, onUpdate));
  };

  useEffect(() => {
    if (started.current) return;
    if (!reprint && !jobParam && !isTest && !photo) return; // wait for decode
    started.current = true;
    (async () => {
      const s = getSession();
      const st = getState();
      try {
        if (jobParam || reprint) {
          const parent = jobParam
            ? st.jobs.find((x) => x.id === jobParam)
            : st.jobs.find((x) => x.pdf && st.lastSheetFiles.includes(x.pdf) && x.kind !== 'test');
          const j = parent && reprintJob(parent);
          if (!j) return router.back();
          if (j.debit && !canPrint(j.sheets)) return setPhase('quota');
          return start(j);
        }
        const paper = isTest ? activeProfile().paper : s.paper;
        if (!isTest && !canPrint(layoutSheet(paper, s.count, 'passport_in', activeProfile().outer_margin_mm).sheets)) return setPhase('quota');
        const r = await renderToFiles(isTest ? null : photo, paper, isTest ? 1 : s.count);
        setRendered(r);
        if (!isTest) rememberLast(r);
        await start(createJob(r, { kind: isTest ? 'test' : 'new' }));
      } catch (e) { setCode(String((e as Error).message)); setPhase('failed'); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo]);

  const job = () => getState().jobs.find((x) => x.id === jobId);
  const again = () => {
    const parent = job();
    const j = parent && reprintJob(parent);
    if (!j) return toast.error(t.perr.BAD_PDF);
    setPhase('sending');
    start(j);
  };
  const newCustomer = () => {
    const s = getSession();
    if (getState().prefs.autoDelete) wipeFiles([s.srcUri, s.fgUri]); // privacy: customer photo gone; last sheet kept for reprint
    clearPhotoCache();
    resetSession();
    router.dismissTo('/');
  };
  const fallback = async (fn: () => Promise<void>, msg?: string) => {
    try { await fn(); if (msg) toast.success(msg); } catch (e) { toast.error(String((e as Error).message)); }
  };

  const busy = phase === 'rendering' || phase === 'sending' || phase === 'printing';
  const j = job();
  const title = { rendering: t.rendering, sending: t.sending, printing: t.printing, held: t.held, unknown: t.unknownTitle, done: t.printed, failed: t.failed, offline: t.printerOff, quota: t.quotaOut }[phase];
  const viaHelper = (j?.route ?? activeProfile().route) === 'helper';
  const help = phase === 'unknown' ? t.unknownHint : phase === 'offline' ? (viaHelper ? t.helperOffline : t.perr.OFFLINE)
    : code ? (lang === 'hi' && j?.hint && j.error === code ? j.hint : t.perr[code] ?? code) : '';
  const streak = (getState().profiles.find((p) => p.id === j?.profileId)?.fail_streak ?? 0) >= 3;

  return (
    <Screen title={t.print} subtitle={isTest ? t.testSheet : t.step(3, 3)} step={isTest ? undefined : { n: 3, of: 3 }} back={!busy && phase !== 'done'}
      footer={
        <>
          {phase === 'done' && !isTest && <Button size="lg" block onPress={newCustomer}>👤 {t.newCustomer}</Button>}
          {phase === 'done' && isTest && <Button size="lg" block onPress={() => router.back()}>{t.done}</Button>}
          {phase === 'unknown' && <>
            <Button size="lg" block onPress={() => { confirmUnknown(jobId!, true); setPhase('done'); }}>{t.yesPrinted}</Button>
            <Button size="lg" variant="outline" block onPress={() => { confirmUnknown(jobId!, false); setCode('NOT_PRINTED'); setPhase('failed'); }}>{t.noPrinted}</Button>
          </>}
          {phase === 'held' && <Button size="lg" block onPress={() => { setPhase('printing'); drive(() => resumeJob(jobId!, onUpdate)); }}>▶️ {t.resume}</Button>}
          {phase === 'offline' && <Button size="lg" block onPress={() => { setPhase('sending'); drive(() => runJob(jobId!, onUpdate)); }}>🔁 {t.retry}</Button>}
          {(phase === 'done' || phase === 'failed' || phase === 'held') && !!jobId && (
            <Button size="lg" variant="outline" block onPress={again}>
              🔁 {phase === 'done' ? t.reprint : t.reprintFull}{freeAgain ? ` · ${t.freeReprint}` : ''}
            </Button>
          )}
          {phase === 'quota' && <Button size="lg" block onPress={() => router.push('/plans')}>{t.plans}</Button>}
          {!busy && phase !== 'done' && <Button variant="ghost" block onPress={() => router.back()}>← {t.cancel}</Button>}
        </>
      }
    >
      <View style={{ alignItems: 'center', gap: 16, paddingVertical: 26 }}>
        {busy && <Progress variant="circular" size="lg" indeterminate />}
        {phase === 'done' && <><Confetti autoplay /><T size="xxl">✅</T></>}
        {phase === 'held' && <T size="xxl">⏸️</T>}
        {phase === 'unknown' && <T size="xxl">❓</T>}
        <T size="xl" bold style={{ textAlign: 'center' }}>{title}</T>
        {!!help && (
          <Tile style={{ width: '100%', backgroundColor: phase === 'offline' ? colors.muted : colors.danger + '14' }}>
            <T style={{ textAlign: 'center', color: phase === 'offline' ? colors.foreground : colors.danger }}>{help}</T>
          </Tile>
        )}
        {phase === 'offline' && <T muted size="sm" style={{ textAlign: 'center' }}>💾 {t.jobQueued}</T>}
        {warn && <T size="sm" style={{ color: colors.warning, textAlign: 'center' }}>⚠️ {t.inkLow}</T>}
        {phase === 'done' && !isTest && <View style={{ width: '100%' }}><UpgradeCard /></View>}
      </View>
      {(phase === 'offline' || phase === 'failed') && j?.pdf && (
        <View style={{ gap: 10 }}>
          <Button size="lg" variant="soft" block onPress={() => fallback(async () => { await printViaSystem(j); setPhase('done'); })}>🖨️ {t.systemPrint}</Button>
          <Button size="lg" variant="soft" block onPress={() => fallback(() => sharePdf(j.pdf!))}>📤 {t.sharePdf}</Button>
          {!!rendered && <Button size="lg" variant="outline" block onPress={() => fallback(() => saveToGallery(rendered), t.savedGallery)}>💾 {t.saveGallery}</Button>}
          <Button variant={streak ? 'soft' : 'ghost'} block onPress={() => router.push('/printer-setup')}>{streak ? `⚠️ ${t.setupAgain}` : t.connectPrinter}</Button>
        </View>
      )}
    </Screen>
  );
}
