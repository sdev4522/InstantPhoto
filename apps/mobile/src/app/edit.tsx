import { useMemo } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Canvas, Picture } from '@shopify/react-native-skia';

import { Screen, T } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Slider } from '@/components/ui/slider';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/toast';
import { useT } from '@/lib/i18n';
import { useKit } from '@/lib/kit';
import { autoBrightness, luminance, photoPicture } from '@/lib/render';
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

  const setBg = (v: string) => {
    if (v !== 'normal' && !s.fgUri) return toast.info(t.bgUnavailable);
    setSession({ bg: v as Bg });
    setState((p) => ({ defaults: { ...p.defaults, bg: v as Bg } }));
  };
  const auto = () => photo && setSession({ brightness: autoBrightness(luminance(photo.src, photo.crop)), contrast: 1.08 });

  return (
    <Screen
      footer={
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button size="lg" variant="outline" onPress={() => router.replace('/camera')}>{t.retake}</Button>
          <Button size="lg" style={{ flex: 1 }} disabled={!photo} onPress={() => router.push('/sheet')}>{t.next}</Button>
        </View>
      }
    >
      <View style={{ alignItems: 'center' }}>
        <View style={{ width: PW, height: PH, borderRadius: 6, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
          {pic ? <Canvas style={{ width: PW, height: PH }}><Picture picture={pic} /></Canvas> : <Spinner label={t.processing} labelPosition="bottom" />}
        </View>
        <T muted size="xs" style={{ marginTop: 6 }}>35 × 45 mm</T>
      </View>

      <T bold>{t.background}</T>
      <SegmentedControl size="lg" value={s.bg} onValueChange={setBg}
        options={[{ value: 'white', label: `⬜ ${t.white}` }, { value: 'blue', label: `🟦 ${t.blue}` }, { value: 'normal', label: t.normal }]} />

      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <T bold style={{ flex: 1 }}>{t.light}</T>
        <Button size="sm" variant="soft" onPress={auto}>✨ {t.autoFix}</Button>
      </View>
      <Slider min={-0.3} max={0.3} step={0.01} value={s.brightness} onValueChange={(v) => setSession({ brightness: v })} leftIcon="sun-low" rightIcon="sun-high" />
      <T bold>{t.contrast}</T>
      <Slider min={0.7} max={1.5} step={0.01} value={s.contrast} onValueChange={(v) => setSession({ contrast: v })} />
      <T bold>{t.zoom}</T>
      <Slider min={0.8} max={1.4} step={0.01} value={s.zoom} onValueChange={(v) => setSession({ zoom: v })} leftIcon="minus" rightIcon="plus" />
    </Screen>
  );
}
