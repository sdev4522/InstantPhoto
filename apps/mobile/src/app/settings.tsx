import { Linking, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Screen, T } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ListItem } from '@/components/ui/list-item';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Slider } from '@/components/ui/slider';
import { useT } from '@/lib/i18n';
import { PAPERS } from '@/lib/sheet';
import { setState, useStore, type Lang } from '@/lib/store';

const SUPPORT_WA = process.env.EXPO_PUBLIC_SUPPORT_WHATSAPP || '';

export default function Settings() {
  const t = useT();
  const router = useRouter();
  const lang = useStore((s) => s.lang);
  const pairing = useStore((s) => s.pairing);
  const calib = useStore((s) => s.calib);
  const jobs = useStore((s) => s.jobs);
  const mobile = useStore((s) => s.mobile);

  return (
    <Screen title={t.settings}>
      <T bold>{t.language}</T>
      <SegmentedControl value={lang} onValueChange={(v) => setState({ lang: v as Lang })} options={[{ value: 'hi', label: 'हिंदी' }, { value: 'en', label: 'English' }]} />

      <T bold>{t.printerPairing}</T>
      <Card padding={14} gap={10}>
        <T>{pairing ? `${pairing.printer ?? 'PC'} · ${pairing.host}` : t.printerOff}</T>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button style={{ flex: 1 }} onPress={() => router.push('/pair')}>{t.connectPrinter}</Button>
          {pairing && <Button variant="outline" onPress={() => setState({ pairing: null })}>{t.unpair}</Button>}
        </View>
      </Card>

      <T bold>{t.calibration}</T>
      <Card padding={14} gap={10}>
        <T muted size="sm">{t.calibHelp}</T>
        <T>{t.scale}: {calib.scale.toFixed(1)}%</T>
        <Slider min={90} max={110} step={0.5} value={calib.scale} onValueChange={(v) => setState({ calib: { ...calib, scale: v } })} />
        <T>X: {calib.dx.toFixed(1)} mm · Y: {calib.dy.toFixed(1)} mm</T>
        <Slider min={-5} max={5} step={0.5} value={calib.dx} onValueChange={(v) => setState({ calib: { ...calib, dx: v } })} />
        <Slider min={-5} max={5} step={0.5} value={calib.dy} onValueChange={(v) => setState({ calib: { ...calib, dy: v } })} />
        <Button variant="soft" onPress={() => router.push({ pathname: '/print', params: { test: '1' } })}>🧪 {t.testSheet}</Button>
      </Card>

      <T bold>{t.history}</T>
      <Card padding={0}>
        {jobs.slice(0, 15).map((j) => (
          <ListItem key={j.id} title={`${j.count} × ${PAPERS[j.paper].label}`} subtitle={new Date(j.at).toLocaleString()}
            meta={{ done: '✅', failed: '❌', printing: '⏳', queued: '⏳', rendering: '⏳' }[j.status]} />
        ))}
        {!jobs.length && <View style={{ padding: 14 }}><T muted>—</T></View>}
      </Card>

      <ListItem title={t.plans} chevron onPress={() => router.push('/plans')} />
      <ListItem title={t.referral} chevron onPress={() => router.push('/referral')} />
      {!!SUPPORT_WA && <ListItem title={t.help} chevron onPress={() => Linking.openURL(`https://wa.me/${SUPPORT_WA}`)} />}
      <T muted size="xs">{mobile}</T>
      <Button variant="ghost" onPress={() => setState({ token: null })}>{t.logout}</Button>
    </Screen>
  );
}
