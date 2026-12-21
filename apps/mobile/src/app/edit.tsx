import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Canvas, Picture } from '@shopify/react-native-skia';

import { CropEditor } from '@/components/crop-editor';
import { Icon } from '@/components/icons';
import { LookPicker } from '@/components/look-picker';
import { Enter } from '@/components/motion';
import { Label, Screen, T, Tile } from '@/components/screen';
import { OptionRow } from '@/components/swatch';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/toast';
import { IDENTITY } from '@/lib/autofix';
import { useT } from '@/lib/i18n';
import { useKit } from '@/lib/kit';
import { autoTone, measureFace } from '@/lib/photo';
import { photoPicture } from '@/lib/render';
import { ADJ_DEFAULT, LOOKS, type LookId } from '@/lib/retouch';
import { AUTO_CROP } from '@/lib/sheet';
import { setSession, setState, useSession, type Bg } from '@/lib/store';
import { usePhoto } from '@/lib/use-photo';

const PW = 245, PH = 315; // 35:45 preview

export default function Edit() {
  const t = useT();
  const router = useRouter();
  const { colors } = useKit();
  const photo = usePhoto();
  const s = useSession((x) => x);
  const [cropping, setCropping] = useState(false);
  const [showOrig, setShowOrig] = useState(false);
  const pic = useMemo(() => (photo && !cropping ? photoPicture(photo, PW, PH) : null), [photo, cropping]);
  const orig = useMemo(() => (photo && showOrig ? photoPicture({ ...photo, look: 'normal', adj: ADJ_DEFAULT, tone: IDENTITY }, PW, PH) : null), [photo, showOrig]);
  const manual = s.crop.zoom !== 1 || s.crop.dx !== 0 || s.crop.dy !== 0;
  const skin = s.adj.skin < 0 ? LOOKS[s.look].skin : s.adj.skin;

  const setBg = (v: Bg) => {
    if (v !== 'normal' && !s.fgUri) return toast.info(t.bgUnavailable);
    setSession({ bg: v });
    setState((p) => ({ defaults: { ...p.defaults, bg: v } }));
  };
  const auto = () => {
    if (!photo) return;
    const q = s.face ? measureFace(photo.src, s.face) : null;
    setSession({ tone: autoTone(photo.src, photo.crop, s.face).tone, adj: ADJ_DEFAULT, stats: q ? { L: q.L, side: q.side } : s.stats, look: s.look === 'normal' ? 'studio' : s.look });
  };

  return (
    <Screen title={t.edit} subtitle={t.step(1, 3)} step={{ n: 1, of: 3 }} scroll={!cropping}
      footer={cropping ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button size="lg" variant="secondary" disabled={!manual} onPress={() => setSession({ crop: AUTO_CROP })}>✨ {t.autoCrop}</Button>
          <Button size="lg" style={{ flex: 1 }} onPress={() => setCropping(false)}>{t.done}</Button>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button size="lg" variant="secondary" onPress={() => router.replace('/camera')}>{t.retake}</Button>
          <Button size="lg" style={{ flex: 1 }} disabled={!photo} onPress={() => router.push('/sheet')}>{t.next}</Button>
        </View>
      )}
    >
      <Enter i={0}><Tile style={{ alignItems: 'center', paddingVertical: cropping ? 14 : 22, backgroundColor: colors.muted }}>
        {cropping && photo ? (
          <>
            <CropEditor photo={photo} value={s.crop} onChange={(crop) => setSession({ crop })} frameW={PW} frameH={PH} />
            <T muted size="xs" style={{ marginTop: 10, textAlign: 'center' }}>{t.cropHint}</T>
          </>
        ) : (
          <>
            <View style={{ width: PW, height: PH, borderRadius: 4, overflow: 'hidden', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 8 }}>
              {pic ? (
                <Pressable onPressIn={() => setShowOrig(true)} onPressOut={() => setShowOrig(false)} accessibilityLabel={t.holdCompare}>
                  <Canvas style={{ width: PW, height: PH }}><Picture picture={orig ?? pic} /></Canvas>
                  {showOrig && <View style={{ position: 'absolute', top: 8, left: 8, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}><T size="xs" color="#fff" bold>{t.original}</T></View>}
                </Pressable>
              ) : <Spinner label={t.processing} labelPosition="bottom" />}
            </View>
            <T muted size="xs" style={{ marginTop: 10 }}>👆 {t.holdCompare} · 35 × 45 mm</T>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <Button size="sm" variant="soft" pill disabled={!photo} onPress={() => setCropping(true)}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Icon name="crop" size={15} color={colors.foreground} /><T size="sm" bold>{t.crop}</T></View>
              </Button>
              {manual && <Button size="sm" variant="soft" pill onPress={() => setSession({ crop: AUTO_CROP })}>✨ {t.autoCrop}</Button>}
            </View>
          </>
        )}
      </Tile></Enter>

      {!cropping && <>
        <Enter i={1}><Label>{t.background}</Label></Enter>
        <Enter i={2}><OptionRow value={s.bg} onChange={setBg}
          options={[{ value: 'white', label: t.white, fill: '#FFFFFF' }, { value: 'blue', label: t.blue, fill: '#4A90D9' }, { value: 'normal', label: t.normal, fill: 'transparent' }]} /></Enter>

        <Enter i={3}><Label right={<Button size="sm" variant="soft" pill onPress={auto}>✨ {t.autoFix}</Button>}>{t.look}</Label></Enter>
        <Enter i={3}><LookPicker photo={photo} value={s.look} onChange={(v: LookId) => setSession({ look: v, adj: { ...s.adj, skin: -1 } })}
          labels={{ normal: t.lookNormal, studio: t.lookStudio, bright: t.lookBright }} /></Enter>
        <T muted size="xs">{t.lookNote}</T>

        <Label right={<T bold>{s.adj.light > 0 ? '+' : ''}{Math.round(s.adj.light * 100)}</T>}>{t.light}</Label>
        <Slider min={-1} max={1} step={0.02} value={s.adj.light} onValueChange={(v) => setSession({ adj: { ...s.adj, light: v } })} leftIcon="sun-low" rightIcon="sun-high" />
        <Label right={<T bold>{Math.round(skin * 100)}</T>}>{t.skin}</Label>
        <Slider min={0} max={1} step={0.02} value={skin} onValueChange={(v) => setSession({ adj: { ...s.adj, skin: v } })} />
        <T muted size="xs">{t.skinHint}</T>
        <Label right={<T bold>{s.adj.color > 0 ? '+' : ''}{Math.round(s.adj.color * 100)}</T>}>{t.color}</Label>
        <Slider min={-1} max={1} step={0.02} value={s.adj.color} onValueChange={(v) => setSession({ adj: { ...s.adj, color: v } })} />
      </>}
    </Screen>
  );
}
