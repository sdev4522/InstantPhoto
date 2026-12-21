import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Canvas, Picture } from '@shopify/react-native-skia';

import { CropEditor } from '@/components/crop-editor';
import { LookPicker } from '@/components/look-picker';
import { Screen, T } from '@/components/screen';
import { OptionRow } from '@/components/swatch';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Slider } from '@/components/ui/slider';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/toast';
import { IDENTITY } from '@/lib/autofix';
import { useT } from '@/lib/i18n';
import { autoTone, measureFace } from '@/lib/photo';
import { photoPicture } from '@/lib/render';
import { ADJ_DEFAULT, LOOKS, type LookId } from '@/lib/retouch';
import { AUTO_CROP } from '@/lib/sheet';
import { setSession, setState, useSession, type Bg } from '@/lib/store';
import { usePhoto } from '@/lib/use-photo';

type Tab = 'look' | 'adjust' | 'bg' | 'crop';
const ASPECT = 35 / 45;
const CROP_M = 22; // dimmed context around the crop frame

/** Step 1 — iPhone-Photos layout: the photo is fixed on top and always visible; one compact tool panel below. */
export default function Edit() {
  const t = useT();
  const router = useRouter();
  const photo = usePhoto();
  const s = useSession((x) => x);
  const [tab, setTab] = useState<Tab>('look');
  const [showOrig, setShowOrig] = useState(false);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const cropping = tab === 'crop';

  // Biggest 35:45 box that fits the free area (minus room for the crop context when cropping).
  const m = cropping ? CROP_M : 0;
  const PH = Math.max(0, Math.floor(Math.min(area.h - 2 * m, (area.w - 2 * m) / ASPECT)));
  const PW = Math.floor(PH * ASPECT);

  const pic = useMemo(() => (photo && !cropping && PW > 0 ? photoPicture(photo, PW, PH) : null), [photo, cropping, PW, PH]);
  const orig = useMemo(() => (photo && showOrig && PW > 0 ? photoPicture({ ...photo, look: 'normal', adj: ADJ_DEFAULT, tone: IDENTITY }, PW, PH) : null), [photo, showOrig, PW, PH]);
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

  const slider = (label: string, value: number, min: number, signed: boolean, on: (v: number) => void) => (
    <View style={{ gap: 2 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T size="sm" bold>{label}</T>
        <T size="sm" muted>{signed && value > 0 ? '+' : ''}{Math.round(value * 100)}</T>
      </View>
      <Slider min={min} max={1} step={0.02} value={value} onValueChange={on} />
    </View>
  );

  return (
    <Screen title={t.edit} subtitle={t.step(1, 3)} step={{ n: 1, of: 3 }} scroll={false}
      right={<Button size="sm" variant="soft" pill onPress={auto} disabled={!photo}>✨ {t.autoFix}</Button>}
      footer={
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button size="lg" variant="secondary" onPress={() => router.replace('/camera')}>{t.retake}</Button>
          <Button size="lg" style={{ flex: 1 }} disabled={!photo} onPress={() => router.push('/sheet')}>{t.next}</Button>
        </View>
      }
    >
      {/* Photo: fixed, fills the free space, live with every change */}
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {!photo || PW <= 0 ? <Spinner label={t.processing} labelPosition="bottom" /> : cropping ? (
          <CropEditor photo={photo} value={s.crop} onChange={(crop) => setSession({ crop })} frameW={PW} frameH={PH} margin={CROP_M} />
        ) : (
          <Pressable onPressIn={() => setShowOrig(true)} onPressOut={() => setShowOrig(false)} accessibilityLabel={t.holdCompare}
            style={{ width: PW, height: PH, borderRadius: 6, overflow: 'hidden', backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 8 }}>
            {pic && <Canvas style={{ width: PW, height: PH }}><Picture picture={orig ?? pic} /></Canvas>}
            <View style={{ position: 'absolute', top: 8, left: 8, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
              <T size="xs" color="#fff" bold>{showOrig ? t.original : '👆 ' + t.holdCompare}</T>
            </View>
          </Pressable>
        )}
      </View>

      {/* Tools: one tab at a time, fixed height so the photo never jumps */}
      <View style={{ gap: 12, paddingTop: 10 }}>
        <SegmentedControl value={tab} onValueChange={(v) => setTab(v as Tab)}
          options={[{ value: 'look', label: t.tabLook }, { value: 'adjust', label: t.tabAdjust }, { value: 'bg', label: t.tabBg }, { value: 'crop', label: t.crop }]} />
        <View style={{ height: 156, justifyContent: 'center' }}>
          {tab === 'look' && (
            <LookPicker photo={photo} value={s.look} onChange={(v: LookId) => setSession({ look: v, adj: { ...s.adj, skin: -1 } })}
              labels={{ normal: t.lookNormal, studio: t.lookStudio, bright: t.lookBright }} />
          )}
          {tab === 'adjust' && (
            <View style={{ gap: 6 }}>
              {slider(t.light, s.adj.light, -1, true, (v) => setSession({ adj: { ...s.adj, light: v } }))}
              {slider(t.skin, skin, 0, false, (v) => setSession({ adj: { ...s.adj, skin: v } }))}
              {slider(t.color, s.adj.color, -1, true, (v) => setSession({ adj: { ...s.adj, color: v } }))}
            </View>
          )}
          {tab === 'bg' && (
            <OptionRow value={s.bg} onChange={setBg}
              options={[{ value: 'white', label: t.white, fill: '#FFFFFF' }, { value: 'blue', label: t.blue, fill: '#4A90D9' }, { value: 'normal', label: t.normal, fill: 'transparent' }]} />
          )}
          {tab === 'crop' && (
            <View style={{ gap: 12, alignItems: 'center' }}>
              <T muted size="sm" style={{ textAlign: 'center' }}>{t.cropHint}</T>
              <Button variant="soft" pill disabled={!manual} onPress={() => setSession({ crop: AUTO_CROP })}>✨ {t.autoCrop}</Button>
            </View>
          )}
        </View>
      </View>
    </Screen>
  );
}
