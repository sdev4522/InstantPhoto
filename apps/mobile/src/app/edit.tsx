import { useMemo } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Canvas, Picture } from '@shopify/react-native-skia';

import { Enter } from '@/components/motion';
import { Label, Screen, T, Tile } from '@/components/screen';
import { OptionRow } from '@/components/swatch';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/toast';
import { useT } from '@/lib/i18n';
import { useKit } from '@/lib/kit';
import { autoTone } from '@/lib/photo';
import { photoPicture } from '@/lib/render';
import { LOOKS, MAX_SMOOTH, type LookId } from '@/lib/retouch';
import { setSession, setState, useSession, type Bg } from '@/lib/store';
import { usePhoto } from '@/lib/use-photo';

const PW = 210, PH = 270; // 35:45 preview

export default function Edit() {
  const t = useT();
  const router = useRouter();
  const { colors } = useKit();
  const photo = usePhoto();
  const s = useSession((x) => x);
  const pic = useMemo(() => (photo ? photoPicture(photo, PW, PH) : null), [photo]);

  const setBg = (v: Bg) => {
    if (v !== 'normal' && !s.fgUri) return toast.info(t.bgUnavailable);
    setSession({ bg: v });
    setState((p) => ({ defaults: { ...p.defaults, bg: v } }));
  };
  const auto = () => photo && setSession({ tone: autoTone(photo.src, photo.crop, s.face).tone, brightness: 0, contrast: 1 });

  return (
    <Screen title={t.edit} subtitle={t.step(1, 3)} step={{ n: 1, of: 3 }}
      footer={
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button size="lg" variant="secondary" onPress={() => router.replace('/camera')}>{t.retake}</Button>
          <Button size="lg" style={{ flex: 1 }} disabled={!photo} onPress={() => router.push('/sheet')}>{t.next}</Button>
        </View>
      }
    >
      <Enter i={0}><Tile style={{ alignItems: 'center', paddingVertical: 22, backgroundColor: colors.muted }}>
        <View style={{ width: PW, height: PH, borderRadius: 4, overflow: 'hidden', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 8 }}>
          {pic ? <Canvas style={{ width: PW, height: PH }}><Picture picture={pic} /></Canvas> : <Spinner label={t.processing} labelPosition="bottom" />}
        </View>
        <T muted size="xs" style={{ marginTop: 10 }}>35 × 45 mm · 300 DPI</T>
      </Tile></Enter>

      <Enter i={1}><Label>{t.background}</Label></Enter>
      <Enter i={2}><OptionRow value={s.bg} onChange={setBg}
        options={[{ value: 'white', label: t.white, fill: '#FFFFFF' }, { value: 'blue', label: t.blue, fill: '#4A90D9' }, { value: 'normal', label: t.normal, fill: 'transparent' }]} /></Enter>

      <Enter i={3}><Label>{t.look}</Label></Enter>
      <Enter i={3}><OptionRow value={s.look} onChange={(v: LookId) => setSession({ look: v, smooth: LOOKS[v].smooth })}
        options={[{ value: 'natural', label: t.lookNatural }, { value: 'bright', label: `✨ ${t.lookBright}` }, { value: 'studio', label: t.lookStudio }, { value: 'off', label: t.lookOff }]} /></Enter>
      <Label right={<T bold>{Math.round((s.smooth / MAX_SMOOTH) * 100)}%</T>}>{t.skin}</Label>
      <Slider min={0} max={MAX_SMOOTH} step={0.01} value={s.smooth} onValueChange={(v) => setSession({ smooth: v })} />
      {s.smooth > 0.6 && <T muted size="xs">⚠️ {t.skinHint}</T>}
      <Enter i={3}><Label right={<Button size="sm" variant="soft" pill onPress={auto}>✨ {t.autoFix}</Button>}>{t.light}</Label></Enter>
      <Slider min={-0.3} max={0.3} step={0.01} value={s.brightness} onValueChange={(v) => setSession({ brightness: v })} leftIcon="sun-low" rightIcon="sun-high" />
      <Label>{t.contrast}</Label>
      <Slider min={0.7} max={1.5} step={0.01} value={s.contrast} onValueChange={(v) => setSession({ contrast: v })} />
      <Label>{t.zoom}</Label>
      <Slider min={0.8} max={1.4} step={0.01} value={s.zoom} onValueChange={(v) => setSession({ zoom: v })} leftIcon="minus" rightIcon="plus" />
    </Screen>
  );
}
