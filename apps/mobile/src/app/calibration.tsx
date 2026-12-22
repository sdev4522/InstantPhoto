import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { Enter } from '@/components/motion';
import { Label, Screen, T, Tile } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { toast } from '@/components/ui/toast';
import { solveCalibration } from '@/lib/calibrate';
import { useT } from '@/lib/i18n';
import { useKit } from '@/lib/kit';
import { PAPERS } from '@/lib/sheet';
import { activeProfile, saveProfile, useStore } from '@/lib/store';

/** 2-minute wizard (printer-architecture.md §4): print → measure box → measure crosses → save correction. */
export default function Calibration() {
  const t = useT();
  const router = useRouter();
  const { colors } = useKit();
  const prof = useStore((s) => activeProfile(s));
  const tested = useStore((s) => s.jobs.some((j) => j.kind === 'test' && j.status === 'done' && j.at > (prof.calibrated_at ?? 0)));
  const [m, setM] = useState({ boxW: 35, boxH: 45, left: 10, top: 10 });
  const set = (p: Partial<typeof m>) => setM({ ...m, ...p });
  const P = PAPERS[prof.paper];
  const preview = solveCalibration(prof, m, P.w, P.h);
  const exact = m.boxW === 35 && m.boxH === 45 && m.left === 10 && m.top === 10;

  const save = () => {
    const r = solveCalibration(prof, m, P.w, P.h);
    saveProfile({ ...prof, scale_correction: r.scale_correction, offset_x_mm: r.offset_x_mm, offset_y_mm: r.offset_y_mm, calibrated_at: Date.now() });
    if (r.aspectOff) toast.warning(t.calAspect);
    toast.success(t.calSaved);
    setM({ boxW: 35, boxH: 45, left: 10, top: 10 });
  };
  const reset = () => saveProfile({ ...prof, scale_correction: 1, offset_x_mm: 0, offset_y_mm: 0, calibrated_at: null });

  const step = (n: number, title: string, done: boolean, children?: React.ReactNode, sub?: string) => (
    <Tile style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? colors.success : colors.muted }}>
          <T bold size="sm" color={done ? '#fff' : colors.foreground}>{done ? '✓' : n}</T>
        </View>
        <T bold style={{ flex: 1 }}>{title}</T>
      </View>
      {!!sub && <T muted size="sm">{sub}</T>}
      {children}
    </Tile>
  );

  return (
    <Screen title={t.calibration} subtitle={`${prof.name} · ${PAPERS[prof.paper].label}`}
      footer={<View style={{ flexDirection: 'row', gap: 10 }}>
        <Button size="lg" variant="secondary" onPress={reset}>{t.reset}</Button>
        <Button size="lg" style={{ flex: 1 }} disabled={exact} onPress={save}>{t.calSave}</Button>
      </View>}>
      <Enter i={0}>{step(1, t.calStep1, tested,
        <Button variant="soft" onPress={() => router.push({ pathname: '/print', params: { test: '1' } })}>🧪 {t.testSheet}</Button>, t.calStep1Sub)}</Enter>
      <Enter i={1}>{step(2, t.calStep2, !exact && (m.boxW !== 35 || m.boxH !== 45), <>
        <Label right={<T bold>{m.boxW.toFixed(1)} mm</T>}>{t.calW}</Label>
        <Slider min={32} max={38} step={0.1} value={m.boxW} onValueChange={(v) => set({ boxW: +v.toFixed(1) })} leftIcon="minus" rightIcon="plus" />
        <Label right={<T bold>{m.boxH.toFixed(1)} mm</T>}>{t.calH}</Label>
        <Slider min={42} max={48} step={0.1} value={m.boxH} onValueChange={(v) => set({ boxH: +v.toFixed(1) })} leftIcon="minus" rightIcon="plus" />
      </>)}</Enter>
      <Enter i={2}>{step(3, t.calStep3, m.left !== 10 || m.top !== 10, <>
        <Label right={<T bold>{m.left.toFixed(1)} mm</T>}>{t.calLeft}</Label>
        <Slider min={5} max={15} step={0.1} value={m.left} onValueChange={(v) => set({ left: +v.toFixed(1) })} />
        <Label right={<T bold>{m.top.toFixed(1)} mm</T>}>{t.calTop}</Label>
        <Slider min={5} max={15} step={0.1} value={m.top} onValueChange={(v) => set({ top: +v.toFixed(1) })} />
      </>)}</Enter>
      <Enter i={3}><T muted size="xs" style={{ textAlign: 'center' }}>
        {prof.calibrated_at ? `✓ ${t.calibrated}` : t.notCalibrated} · {t.scale} {(prof.scale_correction * 100).toFixed(1)}% · X {prof.offset_x_mm} · Y {prof.offset_y_mm} mm
        {!exact ? `  →  ${(preview.scale_correction * 100).toFixed(1)}% · X ${preview.offset_x_mm} · Y ${preview.offset_y_mm}` : ''}
      </T></Enter>
    </Screen>
  );
}
