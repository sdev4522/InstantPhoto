import { useMemo } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Canvas, Group, Picture } from '@shopify/react-native-skia';

import { Screen, T } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { ChipGroup } from '@/components/ui/chip-group';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { useT } from '@/lib/i18n';
import { useKit } from '@/lib/kit';
import { sheetPicture } from '@/lib/render';
import { COUNTS, layoutSheet, PAPERS, type PaperId } from '@/lib/sheet';
import { setSession, setState, useSession, useStore } from '@/lib/store';
import { usePhoto } from '@/lib/use-photo';

export default function Sheet() {
  const t = useT();
  const router = useRouter();
  const { colors } = useKit();
  const { width } = useWindowDimensions();
  const photo = usePhoto();
  const count = useSession((s) => s.count);
  const paper = useSession((s) => s.paper);
  const calib = useStore((s) => s.calib);
  const L = useMemo(() => layoutSheet(paper, count), [paper, count]);
  const page = useMemo(() => (photo ? sheetPicture(photo, L.pages[0], L.pageW, L.pageH, calib) : null), [photo, L, calib]);

  const maxW = width - 36, maxH = 380;
  const k = page ? Math.min(maxW / page.W, maxH / page.H) : 1;

  const save = (patch: { count?: number; paper?: PaperId }) => {
    setSession(patch);
    setState((s) => ({ defaults: { ...s.defaults, ...patch } }));
  };

  return (
    <Screen footer={<Button size="lg" block onPress={() => router.push('/print')}>🖨️ {t.print} · {L.sheets} {t.sheetsWord}</Button>}>
      <T bold>{t.howMany}</T>
      <ChipGroup size="lg" options={COUNTS.map((c) => ({ value: String(c), label: String(c) }))} value={[String(count)]}
        onValueChange={(v) => v[0] && save({ count: Number(v[0]) })} />
      <T bold>{t.paper}</T>
      <SegmentedControl size="lg" value={paper} onValueChange={(v) => save({ paper: v as PaperId })}
        options={(Object.keys(PAPERS) as PaperId[]).map((p) => ({ value: p, label: PAPERS[p].label }))} />
      <T muted>{t.perSheet(L.perSheet)} · {t.sheetsNeeded(L.sheets)}</T>
      <View style={{ alignItems: 'center' }}>
        {page && (
          <Canvas style={{ width: page.W * k, height: page.H * k, borderWidth: 1, borderColor: colors.border }}>
            <Group transform={[{ scale: k }]}><Picture picture={page.picture} /></Group>
          </Canvas>
        )}
      </View>
    </Screen>
  );
}
