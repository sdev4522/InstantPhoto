import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';

import { Screen, T } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Confetti } from '@/components/ui/confetti';
import { UpgradeCard } from '@/components/upgrade';
import { Progress } from '@/components/ui/progress';
import { toast } from '@/components/ui/toast';
import { canPrint } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useKit } from '@/lib/kit';
import { wipeFiles } from '@/lib/photo';
import { printViaHelper, printViaSystem, rememberLast, renderToFiles, saveToGallery, type Rendered } from '@/lib/print-job';
import { layoutSheet } from '@/lib/sheet';
import { getSession, getState, resetSession } from '@/lib/store';
import { clearPhotoCache, usePhoto } from '@/lib/use-photo';

type Phase = 'rendering' | 'printing' | 'done' | 'failed' | 'offline' | 'quota';

export default function PrintScreen() {
  const t = useT();
  const router = useRouter();
  const { colors } = useKit();
  const { reprint, test } = useLocalSearchParams<{ reprint?: string; test?: string }>();
  const photo = usePhoto();
  const [phase, setPhase] = useState<Phase>('rendering');
  const [err, setErr] = useState('');
  const rendered = useRef<Rendered | null>(null);
  const [hasSheet, setHasSheet] = useState(false);
  const started = useRef(false);
  const isTest = test === '1';

  const send = async () => {
    const r = rendered.current!;
    setPhase('printing'); setErr('');
    try {
      await printViaHelper(r, () => setPhase('printing'), !isTest);
      setPhase('done');
    } catch (e) {
      const m = String((e as Error).message);
      if (m === 'HELPER_OFFLINE') setPhase('offline');
      else { setErr(m); setPhase('failed'); }
    }
  };

  useEffect(() => {
    if (started.current) return;
    if (!reprint && !isTest && !photo) return; // wait for decode
    started.current = true;
    (async () => {
      const s = getSession();
      const st = getState();
      try {
        let r: Rendered;
        if (reprint) {
          if (!st.lastMeta) return router.back();
          r = { files: st.lastSheetFiles, ...st.lastMeta };
        } else {
          if (!isTest && !canPrint(layoutSheet(s.paper, s.count).sheets)) return setPhase('quota');
          r = await renderToFiles(isTest ? null : photo, isTest ? st.defaults.paper : s.paper, isTest ? 1 : s.count);
          if (!isTest) rememberLast(r);
        }
        r = { ...r, kind: isTest ? 'test' : reprint ? 'reprint' : 'new', startedAt: s.startedAt };
        rendered.current = r;
        setHasSheet(true);
        if (!isTest && !canPrint(r.files.length)) return setPhase('quota');
        await send();
      } catch (e) { setErr(String((e as Error).message)); setPhase('failed'); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo]);

  const newCustomer = () => {
    const s = getSession();
    if (getState().prefs.autoDelete) wipeFiles([s.srcUri, s.fgUri]); // privacy: customer photo gone; last sheet kept for reprint
    clearPhotoCache();
    resetSession();
    router.dismissTo('/');
  };

  const fallback = async (fn: () => Promise<void>, msg?: string) => {
    try { await fn(); if (msg) toast.success(msg); setPhase('done'); } catch (e) { toast.error(String((e as Error).message)); }
  };

  const busy = phase === 'rendering' || phase === 'printing';
  return (
    <Screen title={t.print} subtitle={t.step(3, 3)} step={{ n: 3, of: 3 }} back={!busy && phase !== 'done'}
      footer={
        <>
          {phase === 'done' && <Button size="lg" block onPress={newCustomer}>👤 {t.newCustomer}</Button>}
          {(phase === 'done' || phase === 'failed') && <Button size="lg" variant="outline" block onPress={() => { if (phase === 'done' && rendered.current) rendered.current = { ...rendered.current, kind: 'reprint' }; send(); }}>🔁 {phase === 'done' ? t.reprint : t.retry}</Button>}
          {phase === 'quota' && <Button size="lg" block onPress={() => router.push('/plans')}>{t.plans}</Button>}
          {!busy && phase !== 'done' && <Button variant="ghost" block onPress={() => router.back()}>← {t.cancel}</Button>}
        </>
      }
    >
      <View style={{ alignItems: 'center', gap: 18, paddingVertical: 30 }}>
        {busy && <Progress variant="circular" size="lg" indeterminate />}
        {phase === 'done' && <><Confetti autoplay /><T size="xxl">✅</T></>}
        <T size="xl" bold style={{ textAlign: 'center' }}>
          {{ rendering: t.rendering, printing: t.printing, done: t.printed, failed: t.failed, offline: t.printerOff, quota: t.quotaOut }[phase]}
        </T>
        {phase === 'done' && !isTest && <View style={{ width: '100%' }}><UpgradeCard /></View>}
        {!!err && <T style={{ color: colors.danger, textAlign: 'center' }}>{err}</T>}
        {phase === 'offline' && <T muted style={{ textAlign: 'center' }}>{t.helperOffline}</T>}
      </View>
      {(phase === 'offline' || phase === 'failed') && hasSheet && (
        <View style={{ gap: 10 }}>
          <Button size="lg" variant="soft" block onPress={() => fallback(() => printViaSystem(rendered.current!, !isTest))}>🖨️ {t.systemPrint}</Button>
          <Button size="lg" variant="soft" block onPress={() => fallback(() => saveToGallery(rendered.current!), t.savedGallery)}>💾 {t.saveGallery}</Button>
          <Button size="lg" variant="outline" block onPress={() => Sharing.shareAsync(rendered.current!.files[0])}>📤 {t.share}</Button>
          <Button variant="ghost" block onPress={() => router.push('/pair')}>{t.connectPrinter}</Button>
        </View>
      )}
    </Screen>
  );
}
