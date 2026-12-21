import { useCallback, useState } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import Animated, { FadeIn } from 'react-native-reanimated';

import { BRAND, GradientFill } from '@/components/gradient';
import { Icon } from '@/components/icons';
import { Enter, PressScale, PulseDot, useCountUp } from '@/components/motion';
import { IconButton, Label, Screen, T, Tile } from '@/components/screen';
import { Progress } from '@/components/ui/progress';
import { Spinner } from '@/components/ui/spinner';
import { refreshMe } from '@/lib/api';
import { helperStatus } from '@/lib/helper';
import { useT } from '@/lib/i18n';
import { alpha, useKit } from '@/lib/kit';
import { resetSession, todayPrints, useStore } from '@/lib/store';
import { usePrepare } from '@/lib/use-pick';

export default function Home() {
  const t = useT();
  const router = useRouter();
  const { colors } = useKit();
  const pairing = useStore((s) => s.pairing);
  const quota = useStore((s) => s.quota);
  const free = useStore((s) => s.config.free_sheets);
  const plan = useStore((s) => s.plan);
  const jobs = useStore((s) => s.jobs);
  const code = useStore((s) => s.referralCode);
  const hasLast = useStore((s) => s.lastSheetFiles.length > 0);
  const [online, setOnline] = useState<boolean | null>(null);
  const { busy, pickGallery } = usePrepare();
  const today = useCountUp(todayPrints(jobs));
  const left = useCountUp(Math.max(0, quota));

  useFocusEffect(useCallback(() => {
    let live = true;
    refreshMe();
    const ping = async () => { const st = pairing ? await helperStatus(pairing) : null; if (live) setOnline(!!st?.ok); };
    ping();
    const id = setInterval(ping, 8000);
    return () => { live = false; clearInterval(id); };
  }, [pairing]));

  const start = (fn: () => void) => () => { resetSession(); fn(); };
  const statusColor = online ? colors.success : pairing ? colors.warning : colors.danger;

  return (
    <Screen header={false}>
      {/* Top bar */}
      <Enter i={0} style={s.row}>
        <View style={{ flex: 1 }}>
          <T muted size="sm">{t.hello}</T>
          <Text style={[s.brand, { color: colors.foreground }]}>{t.appName}</Text>
        </View>
        <IconButton name="settings" label={t.settings} onPress={() => router.push('/settings')} />
      </Enter>

      {/* Printer status pill */}
      <Enter i={1}>
        <PressScale onPress={() => router.push(pairing ? '/settings' : '/pair')}
          style={[s.pill, { backgroundColor: alpha(statusColor, 0.12), borderColor: alpha(statusColor, 0.35) }]}>
          <PulseDot color={statusColor} live={!!online} />
          <Icon name="printer" size={16} color={statusColor} />
          <Text style={{ color: statusColor, fontWeight: '700', fontSize: 14 }}>
            {online ? pairing?.printer || t.printerOn : pairing ? t.printerOff : t.connectPrinter}
          </Text>
          {!online && <Icon name="chevron" size={16} color={statusColor} />}
        </PressScale>
      </Enter>

      {/* Hero CTA */}
      <Enter i={2}>
        <PressScale onPress={start(() => router.push('/camera'))} style={s.hero} scaleTo={0.975} accessibilityLabel={t.shoot}>
          <GradientFill />
          <View style={s.heroBadge}><Icon name="bolt" size={14} color="#fff" /><Text style={s.heroBadgeT}>10s</Text></View>
          <View style={{ flex: 1 }} />
          <View style={s.camCircle}><Icon name="camera" size={30} color={BRAND.mid} stroke={2.2} /></View>
          <Text style={s.heroTitle}>{t.shoot}</Text>
          <Text style={s.heroSub}>{t.heroSub}</Text>
        </PressScale>
      </Enter>

      {/* Bento: gallery + reprint */}
      <Enter i={3} style={s.row}>
        <Tile style={{ flex: 1, gap: 14 }} onPress={start(pickGallery)}>
          <View style={[s.iconTile, { backgroundColor: alpha('#7C5CFF', 0.16) }]}>
            {busy ? <Spinner size="sm" color="#7C5CFF" /> : <Icon name="image" color="#7C5CFF" />}
          </View>
          <View><T bold>{t.gallery}</T><T muted size="sm">{busy ? t.processing : t.galleryHint}</T></View>
        </Tile>
        <Tile style={{ flex: 1, gap: 14, opacity: hasLast ? 1 : 0.55 }} onPress={hasLast ? () => router.push({ pathname: '/print', params: { reprint: '1' } }) : undefined}>
          <View style={[s.iconTile, { backgroundColor: alpha('#10B981', 0.16) }]}><Icon name="refresh" color="#10B981" /></View>
          <View><T bold>{t.reprint}</T><T muted size="sm">{hasLast ? t.reprintHint : t.noLast}</T></View>
        </Tile>
      </Enter>

      {/* Stats */}
      <Enter i={4}><Label>{t.todayPrints}</Label></Enter>
      <Enter i={5} style={s.row}>
        <Tile style={{ flex: 1 }}>
          <T muted size="sm">{t.todayPrints}</T>
          <Text style={[s.big, { color: colors.foreground }]}>{today}</Text>
          <T muted size="xs">{t.sheetsWord}</T>
        </Tile>
        <Tile style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }} onPress={() => router.push('/plans')}>
          {plan === 'free' ? (
            <>
              <Progress variant="circular" size="sm" value={Math.max(0, quota)} max={Math.max(free, quota, 1)} color={quota <= 3 ? colors.danger : colors.primary} />
              <View style={{ flex: 1 }}>
                <T muted size="sm">{t.freeLeft}</T>
                <Text style={[s.big, { color: quota <= 3 ? colors.danger : colors.foreground, fontSize: 30 }]}>{left}</Text>
                <T muted size="xs">{t.ofFree(free)}</T>
              </View>
            </>
          ) : (
            <View><T muted size="sm">{t.freeLeft}</T><T size="lg" bold color={colors.success}>∞ {t.unlimited}</T></View>
          )}
        </Tile>
      </Enter>

      {/* Referral */}
      <Enter i={6}>
        <Tile onPress={() => (code ? Share.share({ message: `TurantPhoto — passport photo 10 second me print. Code: ${code}` }) : router.push('/referral'))}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={[s.iconTile, { backgroundColor: alpha('#F59E0B', 0.16) }]}><Icon name="gift" color="#F59E0B" /></View>
          <View style={{ flex: 1 }}>
            <T bold>{t.inviteTitle}</T>
            <T muted size="sm">{t.inviteSub}</T>
          </View>
          {!!code && <View style={[s.code, { borderColor: colors.border, backgroundColor: colors.muted }]}><Text style={{ color: colors.foreground, fontWeight: '800', letterSpacing: 1 }}>{code}</Text></View>}
        </Tile>
      </Enter>

      <Animated.View entering={FadeIn.delay(600)} style={[s.row, { justifyContent: 'center', gap: 6, paddingTop: 4 }]}>
        <Icon name="shield" size={14} color={colors.mutedForeground} />
        <T muted size="xs" style={{ flexShrink: 1 }}>{t.privacy}</T>
      </Animated.View>
    </Screen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  brand: { fontSize: 30, fontWeight: '800', letterSpacing: -0.8 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', paddingHorizontal: 14, height: 38, borderRadius: 19, borderWidth: 1 },
  hero: { height: 230, borderRadius: 30, overflow: 'hidden', padding: 22, shadowColor: '#E11D48', shadowOpacity: 0.35, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 10 },
  heroBadge: { position: 'absolute', top: 18, right: 18, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.22)', paddingHorizontal: 10, height: 28, borderRadius: 14 },
  heroBadgeT: { color: '#fff', fontWeight: '800', fontSize: 13 },
  camCircle: { width: 62, height: 62, borderRadius: 31, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  heroTitle: { color: '#fff', fontSize: 30, fontWeight: '800', letterSpacing: -0.6 },
  heroSub: { color: 'rgba(255,255,255,0.85)', fontSize: 15, marginTop: 2 },
  iconTile: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  big: { fontSize: 38, fontWeight: '800', letterSpacing: -1, marginTop: 2 },
  code: { paddingHorizontal: 10, height: 32, borderRadius: 10, borderWidth: 1, justifyContent: 'center' },
});
