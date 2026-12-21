import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { Group, Row } from '@/components/group';
import { Enter } from '@/components/motion';
import { Label, Screen, T } from '@/components/screen';
import { OptionRow } from '@/components/swatch';
import { Button } from '@/components/ui/button';
import { FloatingInput } from '@/components/ui/floating-input';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { helperPrinters, helperSetProfile, type HelperPrinter } from '@/lib/helper';
import { useT } from '@/lib/i18n';
import { layoutSheet, type PaperId } from '@/lib/sheet';
import { activeProfile, saveProfile, setState, useStore, withPaper, type PrinterProfile } from '@/lib/store';

/** Printer profiles (printer-architecture.md §5): one per physical printer, ★ = default photo printer. */
export default function Printers() {
  const t = useT();
  const router = useRouter();
  const profiles = useStore((s) => s.profiles);
  const defId = useStore((s) => s.profileId);
  const pairing = useStore((s) => s.pairing);
  const active = useStore((s) => activeProfile(s));
  const [editId, setEditId] = useState(active.id);
  const p = profiles.find((x) => x.id === editId) ?? active;
  const [winPrinters, setWinPrinters] = useState<HelperPrinter[]>([]);

  useEffect(() => {
    if (!pairing) return;
    let live = true;
    helperPrinters(pairing).then((l) => live && setWinPrinters(l)).catch(() => {});
    return () => { live = false; };
  }, [pairing]);

  const up = (patch: Partial<PrinterProfile>) => {
    const next = { ...p, ...patch };
    saveProfile(next);
    // Keep the PC's copy of the profile in step (spec §7.2) — best effort, the phone stays the source.
    if (pairing && next.route === 'helper' && next.printer_name_windows) {
      helperSetProfile(pairing, {
        profile_id: next.id, printer_name: next.printer_name_windows, paper: next.paper, media: next.media, quality: next.quality,
        borderless: next.borderless, scale_correction: next.scale_correction, offset_x_mm: next.offset_x_mm, offset_y_mm: next.offset_y_mm,
      }).catch(() => {});
    }
  };
  const setPaper = (paper: PaperId) => up(withPaper(p, paper)); // each paper keeps its own calibration
  const perSheet = layoutSheet(p.paper, 1, 'passport_in', p.outer_margin_mm).perSheet;

  return (
    <Screen title={t.printers}>
      <Enter i={0}>
        <Group>
          {profiles.map((x) => (
            <Row key={x.id} icon="printer" tint={x.id === editId ? '#E11D48' : '#64748B'} title={`${x.id === defId ? '★ ' : ''}${x.name}`}
              subtitle={`${x.paper === '4x6' ? '4×6' : 'A4'} · ${x.calibrated_at ? t.calibrated : t.notCalibrated}`}
              right={x.id !== defId ? <Button size="sm" variant="soft" pill onPress={() => setState({ profileId: x.id })}>★ {t.defaultPrinter}</Button> : undefined}
              onPress={() => setEditId(x.id)} />
          ))}
          <Row icon="sparkles" tint="#10B981" title={t.addPrinter} chevron onPress={() => router.push('/printer-setup')} />
        </Group>
      </Enter>

      <Enter i={1}><FloatingInput label={t.printerProfile} value={p.name} onChangeText={(name) => up({ name })} /></Enter>

      <Label>{t.route}</Label>
      <SegmentedControl value={p.route} onValueChange={(v) => up({ route: v as PrinterProfile['route'] })}
        options={[...(p.ipp ? [{ value: 'ipp', label: t.routeIpp }] : []), { value: 'helper', label: t.routeHelper }, { value: 'system', label: t.routeSystem }]} />
      {p.route === 'ipp' && p.ipp && <T muted size="sm">📶 {p.ipp.model} · {p.ipp.uri.replace(/^ipps?:\/\//, '').split('/')[0]}</T>}

      {p.route === 'helper' && <>
        <Label>{t.choosePrinter}</Label>
        {winPrinters.length ? (
          <View style={{ gap: 8 }}>
            {winPrinters.map((w) => (
              <Button key={w.name} variant={p.printer_name_windows === w.name ? 'primary' : 'outline'} onPress={() => up({ printer_name_windows: w.name, name: p.name.startsWith(t.printers) || p.name === 'Photo printer' ? w.name : p.name })}>
                {`${p.printer_name_windows === w.name ? '✓ ' : ''}${w.name}${w.status && w.status !== 'ready' ? ` · ${w.status}` : ''}`}
              </Button>
            ))}
          </View>
        ) : (
          <Button variant="soft" onPress={() => router.push(pairing ? '/pair' : '/printer-setup')}>{pairing ? `${p.printer_name_windows ?? '—'}` : t.connectPrinter}</Button>
        )}
      </>}

      <Label right={<T muted size="sm">{perSheet} 📷 / sheet</T>}>{t.paper}</Label>
      <OptionRow value={p.paper} onChange={setPaper} options={[{ value: '4x6', label: t.paperSmall }, { value: 'a4', label: t.paperBig }]} />

      <Label>{t.media}</Label>
      <SegmentedControl value={p.media} onValueChange={(v) => up({ media: v as PrinterProfile['media'] })}
        options={[{ value: 'glossy', label: t.glossy }, { value: 'matte', label: t.matte }, { value: 'plain', label: t.plain }]} />
      <Label>{t.quality}</Label>
      <SegmentedControl value={p.quality} onValueChange={(v) => up({ quality: v as PrinterProfile['quality'] })}
        options={[{ value: 'high', label: t.high }, { value: 'standard', label: t.standard }]} />

      <Label right={<T bold>{p.outer_margin_mm.toFixed(1)}</T>}>{t.margin}</Label>
      <Slider min={2} max={10} step={0.5} value={p.outer_margin_mm} onValueChange={(v) => up({ outer_margin_mm: v })} />

      <Group footer={t.borderlessHint}>
        <Row icon="image" tint="#F59E0B" title={t.borderless} right={<Switch value={p.borderless} disabled={!p.calibrated_at} onValueChange={(v) => up({ borderless: v })} />} />
        <Row icon="sparkles" tint="#7C5CFF" title={t.calibration} value={p.calibrated_at ? `${(p.scale_correction * 100).toFixed(1)}%` : t.notCalibrated} chevron
          onPress={() => { setState({ profileId: p.id }); router.push('/calibration'); }} />
      </Group>
      <T muted size="xs">ℹ️ {t.driverGuide}</T>
    </Screen>
  );
}
