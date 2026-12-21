import { useMemo } from 'react';
import { useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { Canvas, Group, Picture } from '@shopify/react-native-skia';

import { Enter } from '@/components/motion';
import { Label, Screen, T, Tile } from '@/components/screen';
import { OptionRow } from '@/components/swatch';
import { Button } from '@/components/ui/button';
import { ChipGroup } from '@/components/ui/chip-group';
import { useT } from '@/lib/i18n';
import { useKit } from '@/lib/kit';
import { sheetPicture } from '@/lib/render';
import { COUNTS, layoutSheet, PAPERS, type PaperId } from '@/lib/sheet';
import { setSession, setState, useSession, useStore, activeProfile } from '@/lib/store';
import { usePhoto } from '@/lib/use-photo';

export default function Sheet() {
  const t = useT();
  const router = useRouter();
  const { colors } = useKit();
  const { width } = useWindowDimensions();
  const photo = usePhoto();
  const count = useSession((s) => s.count);
  const paper = useSession((s) => s.paper);
  const calib = useStore((s) => activeProfile(s));
  const L = useMemo(() => layoutSheet(paper, count, 'passport_in', calib.outer_margin_mm), [paper, count, calib.outer_margin_mm]);
  const page = useMemo(() => (photo ? sheetPicture(photo, L.pages[0], L.pageW, L.pageH, calib) : null), [photo, L, calib]);

  const maxW = Math.min(width, 560) - 80, maxH = 360;
  const k = page ? Math.min(maxW / page.W, maxH / page.H) : 1;

  const save = (patch: { count?: number; paper?: PaperId }) => {
    setSession(patch);
    setState((s) => ({ defaults: { ...s.defaults, ...patch } }));
  };

  return (
    <Screen title={t.howMany} subtitle={t.step(2, 3)} step={{ n: 2, of: 3 }} footer={<Button size="lg" block onPress={() => router.push('/print')}>🖨️ {t.print} · {L.sheets} {t.sheetsWord}</Button>}>
      <Enter i={0}><Label>{t.howMany}</Label></Enter>
      <Enter i={1}><ChipGroup size="lg" options={COUNTS.map((c) => ({ value: String(c), label: String(c) }))} value={[String(count)]}
        onValueChange={(v) => v[0] && save({ count: Number(v[0]) })} /></Enter>
      <Enter i={2}><Label>{t.paper}</Label></Enter>
      <Enter i={3}><OptionRow value={paper} onChange={(v: PaperId) => save({ paper: v })}
        options={(Object.keys(PAPERS) as PaperId[]).map((p) => ({ value: p, label: PAPERS[p].label, caption: t.perSheet(layoutSheet(p, 1).perSheet) }))} /></Enter>
      <Enter i={4}><Tile style={{ alignItems: 'center', gap: 12, backgroundColor: colors.muted }}>
        <T muted size="sm">{t.sheetsNeeded(L.sheets)}</T>
        {page && (
          <Canvas style={{ width: page.W * k, height: page.H * k, borderRadius: 4, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 12 }}>
            <Group transform={[{ scale: k }]}><Picture picture={page.picture} /></Group>
          </Canvas>
        )}
      </Tile></Enter>
    </Screen>
  );
}
