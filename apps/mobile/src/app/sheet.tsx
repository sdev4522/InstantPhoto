import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Canvas, Group, Picture } from '@shopify/react-native-skia';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Label, Screen, T } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Spinner } from '@/components/ui/spinner';
import { useT } from '@/lib/i18n';
import { useKit } from '@/lib/kit';
import { sheetPicture } from '@/lib/render';
import { COUNTS, layoutSheet, type PaperId } from '@/lib/sheet';
import { activeProfile, setSession, setState, useSession, useStore } from '@/lib/store';
import { usePhoto } from '@/lib/use-photo';

const NO_CAL = { scale_correction: 1, offset_x_mm: 0, offset_y_mm: 0 };

/** Step 2: the sheet is the hero (always fully visible), two compact controls underneath. */
export default function Sheet() {
  const t = useT();
  const router = useRouter();
  const { colors } = useKit();
  const photo = usePhoto();
  const count = useSession((s) => s.count);
  const paper = useSession((s) => s.paper);
  const margin = useStore((s) => activeProfile(s).outer_margin_mm);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const L = useMemo(() => layoutSheet(paper, count, 'passport_in', margin), [paper, count, margin]);
  const page = useMemo(() => (photo ? sheetPicture(photo, L.pages[0], L.pageW, L.pageH, NO_CAL, true) : null), [photo, L]);
  const per = (p: PaperId) => layoutSheet(p, 1, 'passport_in', margin).perSheet;
  const k = page && area.w ? Math.min((area.w - 8) / page.W, (area.h - 8) / page.H) : 0;

  const save = (patch: { count?: number; paper?: PaperId }) => {
    setSession(patch);
    setState((s) => ({ defaults: { ...s.defaults, ...patch } }));
  };

  return (
    <Screen title={t.howMany} subtitle={t.step(2, 3)} step={{ n: 2, of: 3 }} scroll={false}
      footer={<Button size="lg" block disabled={!page} onPress={() => router.push('/print')}>🖨️ {t.print} · {t.sheetsN(L.sheets)}</Button>}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {page && k > 0 ? (
          <Animated.View key={`${paper}-${count}`} entering={FadeIn.duration(180)}
            style={{ width: page.W * k, height: page.H * k, backgroundColor: '#fff', borderRadius: 3, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 10 }}>
            <Canvas style={{ width: page.W * k, height: page.H * k }}>
              <Group transform={[{ scale: k }]}><Picture picture={page.picture} /></Group>
            </Canvas>
          </Animated.View>
        ) : <Spinner />}
      </View>

      <View style={{ gap: 10, paddingTop: 6 }}>
        <Label right={<T muted size="sm">{L.sheets > 1 ? `${L.sheets} × ` : ''}{t.perSheet(L.perSheet)}</T>}>{t.howMany}</Label>
        <SegmentedControl value={String(count)} onValueChange={(v) => save({ count: Number(v) })}
          options={COUNTS.map((c) => ({ value: String(c), label: String(c) }))} />
        <Label>{t.paper}</Label>
        <SegmentedControl value={paper} onValueChange={(v) => save({ paper: v as PaperId })}
          options={[{ value: '4x6', label: `4×6 · ${per('4x6')}` }, { value: 'a4', label: `A4 · ${per('a4')}` }]} />
        <T muted size="xs" style={{ textAlign: 'center', color: colors.mutedForeground }}>35 × 45 mm · 300 DPI</T>
      </View>
    </Screen>
  );
}
