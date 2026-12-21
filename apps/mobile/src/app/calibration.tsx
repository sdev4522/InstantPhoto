import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { Enter } from '@/components/motion';
import { Label, Screen, T, Tile } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { useT } from '@/lib/i18n';
import { setState, useStore } from '@/lib/store';

export default function Calibration() {
  const t = useT();
  const router = useRouter();
  const calib = useStore((s) => s.calib);
  const set = (p: Partial<typeof calib>) => setState({ calib: { ...calib, ...p } });
  return (
    <Screen title={t.calibration}
      footer={<View style={{ flexDirection: 'row', gap: 10 }}>
        <Button size="lg" variant="secondary" onPress={() => setState({ calib: { scale: 100, dx: 0, dy: 0 } })}>{t.reset}</Button>
        <Button size="lg" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/print', params: { test: '1' } })}>🧪 {t.testSheet}</Button>
      </View>}>
      <Enter i={0}><Tile><T muted>{t.calibHelp}</T></Tile></Enter>
      <Enter i={1}><Label right={<T bold>{calib.scale.toFixed(1)}%</T>}>{t.scale}</Label></Enter>
      <Enter i={2}><Slider min={90} max={110} step={0.5} value={calib.scale} onValueChange={(v) => set({ scale: v })} leftIcon="minus" rightIcon="plus" /></Enter>
      <Enter i={3}><Label right={<T bold>{calib.dx.toFixed(1)} mm</T>}>X ↔</Label></Enter>
      <Enter i={4}><Slider min={-5} max={5} step={0.5} value={calib.dx} onValueChange={(v) => set({ dx: v })} /></Enter>
      <Enter i={5}><Label right={<T bold>{calib.dy.toFixed(1)} mm</T>}>Y ↕</Label></Enter>
      <Enter i={6}><Slider min={-5} max={5} step={0.5} value={calib.dy} onValueChange={(v) => set({ dy: v })} /></Enter>
    </Screen>
  );
}
