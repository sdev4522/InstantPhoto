import { useCallback, useMemo, useState } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Avatar } from '@/components/avatar';
import { BRAND, GradientFill } from '@/components/gradient';
import { Icon, type IconName } from '@/components/icons';
import { Enter, PressScale, PulseDot, useCountUp } from '@/components/motion';
import { Bars, Ring } from '@/components/ring';
import { Screen, T, Tile } from '@/components/screen';
import { Spinner } from '@/components/ui/spinner';
import { refreshMe } from '@/lib/api';
import { businessStats, greeting } from '@/lib/business';
import { helperStatus } from '@/lib/helper';
import { useT } from '@/lib/i18n';
import { alpha, useKit } from '@/lib/kit';
import { resetSession, useStore } from '@/lib/store';
import { usePrepare } from '@/lib/use-pick';

/*
 * Layout follows how a counter operator actually uses the phone:
 *  1. Identity + printer readiness (one glance: "can I print right now?")
 *  2. Setup checklist only until done (endowed progress, then it disappears)
 *  3. The one primary action, biggest and highest-contrast
 *  4. Secondary actions side by side
 *  5. Loss-aversion nudge only when sheets are about to run out
 *  6. Business: money first (why they use the app), goal progress, 7-day trend
 *  7. Growth (referral) last — never in the way of serving a customer
 */
export default function Home() {
  const t = useT();
  const router = useRouter();
  const { colors } = useKit();
  const lang = useStore((s) => s.lang);
  const profile = useStore((s) => s.profile);
  const pairing = useStore((s) => s.pairing);
  const quota = useStore((s) => s.quota);
  const free = useStore((s) => s.config.free_sheets);
  const basicPrice = useStore((s) => s.config.prices.basic);
  const plan = useStore((s) => s.plan);
  const jobs = useStore((s) => s.jobs);
  const rate = useStore((s) => s.prefs.rate);
  const goal = useStore((s) => s.prefs.goal);
  const code = useStore((s) => s.referralCode);
  const hasLast = useStore((s) => s.lastSheetFiles.length > 0);
  const [online, setOnline] = useState<boolean | null>(null);
  const { busy, pickGallery } = usePrepare();
  const biz = useMemo(() => businessStats(jobs, rate), [jobs, rate]);
  const earn = useCountUp(biz.earnings);
  const left = Math.max(0, quota);

  useFocusEffect(useCallback(() => {
    let live = true;
    refreshMe();
    const ping = async () => { const st = pairing ? await helperStatus(pairing) : null; if (live) setOnline(!!st?.ok); };
    ping();
    const id = setInterval(ping, 8000);
    return () => { live = false; clearInterval(id); };
  }, [pairing]));

  const firstName = profile.name.trim().split(/\s+/)[0];
  const steps: { done: boolean; label: string; icon: IconName; href: Href }[] = [
    { done: !!profile.name.trim() && !!profile.shop.trim(), label: t.setupProfile, icon: 'user', href: '/profile' },
    { done: !!pairing, label: t.setupPrinter, icon: 'printer', href: '/pair' },
    { done: jobs.some((j) => j.kind === 'test' && j.status === 'done'), label: t.setupTest, icon: 'sparkles', href: '/calibration' },
  ];
  const doneN = steps.filter((s) => s.done).length;
  const start = (fn: () => void) => () => { resetSession(); fn(); };
  const statusColor = online ? colors.success : colors.mutedForeground;
  let i = 0;

  return (
    <Screen header={false}>
      {/* 1. Identity + readiness */}
      <Enter i={i++} style={s.row}>
        <View style={{ flex: 1 }}>
          <T muted size="sm">{greeting(lang)},</T>
          <Text numberOfLines={1} style={[s.name, { color: colors.foreground }]}>{firstName || t.appName}</Text>
          <PressScale onPress={() => router.push(pairing ? '/settings' : '/pair')} style={[s.row, { gap: 6, marginTop: 4 }]} hitSlop={8}>
            <PulseDot color={online ? colors.success : pairing ? colors.warning : colors.danger} live={!!online} />
            <Text numberOfLines={1} style={{ color: statusColor, fontSize: 13.5, fontWeight: '600', flexShrink: 1 }}>
              {online ? `${pairing?.printer ?? t.printerReady}` : t.printerNotReady}{profile.shop ? ` · ${profile.shop}` : ''}
            </Text>
          </PressScale>
        </View>
        <PressScale onPress={() => router.push('/settings')} accessibilityLabel={t.settings} style={[s.avatarRing, { borderColor: alpha(BRAND.mid, 0.5) }]}>
          <Avatar name={profile.name} size={48} />
        </PressScale>
      </Enter>

      {/* 2. Setup checklist (only until complete) */}
      {doneN < steps.length && (
        <Enter i={i++}>
          <Tile style={{ gap: 12 }}>
            <View style={[s.row, { gap: 12 }]}>
              <Ring value={doneN} max={steps.length} size={46} stroke={5} color={BRAND.mid} track={colors.muted} label={`${doneN}/${steps.length}`} />
              <View style={{ flex: 1 }}><T bold>{t.setupTitle}</T><T muted size="sm">{t.setupDone(doneN, steps.length)}</T></View>
            </View>
            {steps.map((st) => (
              <PressScale key={st.label} disabled={st.done} onPress={() => router.push(st.href)} style={[s.row, s.step, { backgroundColor: st.done ? 'transparent' : colors.muted }]}>
                <View style={[s.check, { backgroundColor: st.done ? colors.success : 'transparent', borderColor: st.done ? colors.success : colors.border }]}>
                  {st.done && <Icon name="check" size={13} stroke={3.5} />}
                </View>
                <Text style={{ flex: 1, color: st.done ? colors.mutedForeground : colors.foreground, fontWeight: '600', textDecorationLine: st.done ? 'line-through' : 'none' }}>{st.label}</Text>
                {!st.done && <Icon name="chevron" size={16} color={colors.mutedForeground} />}
              </PressScale>
            ))}
          </Tile>
        </Enter>
      )}

      {/* 3. Primary action */}
      <Enter i={i++}>
        <PressScale onPress={start(() => router.push('/camera'))} style={s.hero} scaleTo={0.975} accessibilityLabel={t.shoot}>
          <GradientFill />
          <View style={s.heroBadge}><Icon name="bolt" size={14} color="#fff" /><Text style={s.heroBadgeT}>10s</Text></View>
          <View style={{ flex: 1 }} />
          <View style={[s.row, { gap: 14 }]}>
            <View style={s.camCircle}><Icon name="camera" size={28} color={BRAND.mid} stroke={2.2} /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.heroTitle}>{t.shoot}</Text>
              <Text style={s.heroSub}>{t.heroSub}</Text>
            </View>
          </View>
        </PressScale>
      </Enter>

      {/* 4. Secondary actions */}
      <Enter i={i++} style={[s.row, { alignItems: 'stretch' }]}>
        <Tile style={s.quick} onPress={start(pickGallery)}>
          <View style={[s.iconTile, { backgroundColor: alpha('#7C5CFF', 0.16) }]}>{busy ? <Spinner size="sm" color="#7C5CFF" /> : <Icon name="image" color="#7C5CFF" />}</View>
          <View style={{ flex: 1 }}><T bold>{t.gallery}</T><T muted size="xs" style={{ marginTop: 1 }}>{busy ? t.processing : t.galleryHint}</T></View>
        </Tile>
        <Tile style={[s.quick, { opacity: hasLast ? 1 : 0.5 }]} onPress={hasLast ? () => router.push({ pathname: '/print', params: { reprint: '1' } }) : undefined}>
          <View style={[s.iconTile, { backgroundColor: alpha('#10B981', 0.16) }]}><Icon name="refresh" color="#10B981" /></View>
          <View style={{ flex: 1 }}><T bold>{t.reprint}</T><T muted size="xs" style={{ marginTop: 1 }}>{hasLast ? t.reprintHint : t.noLast}</T></View>
        </Tile>
      </Enter>

      {/* 5. Loss aversion: only when it matters */}
      {plan === 'free' && left <= 5 && (
        <Enter i={i++}>
          <PressScale onPress={() => router.push('/plans')} style={[s.row, s.nudge, { backgroundColor: alpha(colors.warning, 0.12), borderColor: alpha(colors.warning, 0.4) }]}>
            <Icon name="bolt" color={colors.warning} />
            <View style={{ flex: 1 }}>
              <T bold color={colors.warning}>{t.lowSheets(left)}</T>
              <T size="sm" muted>{t.lowSheetsCta(basicPrice)}</T>
            </View>
            <Icon name="chevron" color={colors.warning} />
          </PressScale>
        </Enter>
      )}

      {/* 6. Business */}
      <Enter i={i++}>
        <Tile onPress={() => router.push('/history')} style={{ gap: 16 }}>
          <View style={s.row}>
            <T muted size="sm" style={{ flex: 1, fontWeight: '700' }}>{t.bizToday}</T>
            {biz.delta !== null && (
              <View style={[s.chip, { backgroundColor: alpha(biz.delta >= 0 ? colors.success : colors.danger, 0.14) }]}>
                <Text style={{ color: biz.delta >= 0 ? colors.success : colors.danger, fontWeight: '700', fontSize: 12 }}>{t.vsYesterday(biz.delta)}</Text>
              </View>
            )}
          </View>
          <View>
            <Text style={[s.money, { color: colors.foreground }]}>₹{earn.toLocaleString('en-IN')}</Text>
            <T muted size="xs">{t.estimate(rate)}</T>
          </View>
          <View style={[s.row, { gap: 8 }]}>
            <Stat label={t.customers} value={String(biz.customers)} />
            <Stat label={t.sheetsWord} value={String(biz.sheets)} />
            <Stat label={t.avgTime} value={biz.avgSec !== null ? `${biz.avgSec}s` : '—'} />
          </View>
          <View style={{ gap: 6 }}>
            <View style={[s.track, { backgroundColor: colors.muted }]}>
              <View style={{ width: `${Math.min(100, (biz.customers / Math.max(goal, 1)) * 100)}%`, height: '100%', borderRadius: 4, backgroundColor: colors.success }} />
            </View>
            <T muted size="xs">{t.goalLeft(goal - biz.customers)}</T>
          </View>
          <View style={{ gap: 6 }}>
            <T muted size="xs" style={{ fontWeight: '700' }}>{t.last7}</T>
            <Bars data={biz.week} color={BRAND.mid} muted={colors.muted} text={colors.mutedForeground} />
          </View>
        </Tile>
      </Enter>

      {/* Sheets left (free plan only) */}
      {plan === 'free' && left > 5 && (
        <Enter i={i++}>
          <Tile onPress={() => router.push('/plans')} style={[s.row, { gap: 14 }]}>
            <Ring value={left} max={Math.max(free, left)} color={BRAND.mid} track={colors.muted} label={String(left)} />
            <View style={{ flex: 1 }}><T bold>{left} {t.sheetsLeftShort}</T><T muted size="sm">{t.lowSheetsCta(basicPrice)}</T></View>
            <Icon name="chevron" color={colors.mutedForeground} />
          </Tile>
        </Enter>
      )}

      {/* 7. Growth */}
      <Enter i={i++}>
        <Tile onPress={() => (code ? Share.share({ message: `TurantPhoto — passport photo 10 second me print. Code: ${code}` }) : router.push('/referral'))}
          style={[s.row, { gap: 14 }]}>
          <View style={[s.iconTile, { backgroundColor: alpha('#F59E0B', 0.16) }]}><Icon name="gift" color="#F59E0B" /></View>
          <View style={{ flex: 1 }}><T bold>{t.inviteTitle}</T><T muted size="sm">{t.inviteSub}</T></View>
          {!!code && <View style={[s.code, { borderColor: colors.border, backgroundColor: colors.muted }]}><Text style={{ color: colors.foreground, fontWeight: '800', letterSpacing: 1 }}>{code}</Text></View>}
        </Tile>
      </Enter>

      <Animated.View entering={FadeIn.delay(700)} style={[s.row, { justifyContent: 'center', gap: 6, paddingTop: 4 }]}>
        <Icon name="shield" size={14} color={colors.mutedForeground} />
        <T muted size="xs" style={{ flexShrink: 1 }}>{t.privacy}</T>
      </Animated.View>
    </Screen>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const { colors } = useKit();
  return (
    <View style={[s.stat, { backgroundColor: colors.muted }]}>
      <Text style={{ color: colors.foreground, fontSize: 20, fontWeight: '800' }}>{value}</Text>
      <Text style={{ color: colors.mutedForeground, fontSize: 11.5, fontWeight: '600' }} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { fontSize: 30, fontWeight: '800', letterSpacing: -0.8 },
  avatarRing: { borderWidth: 2, borderRadius: 30, padding: 2 },
  step: { paddingHorizontal: 12, height: 46, borderRadius: 14, gap: 10 },
  check: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  hero: { height: 190, borderRadius: 30, overflow: 'hidden', padding: 22, shadowColor: '#E11D48', shadowOpacity: 0.35, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 10 },
  heroBadge: { position: 'absolute', top: 18, right: 18, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.22)', paddingHorizontal: 10, height: 28, borderRadius: 14 },
  heroBadgeT: { color: '#fff', fontWeight: '800', fontSize: 13 },
  camCircle: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  heroTitle: { color: '#fff', fontSize: 28, fontWeight: '800', letterSpacing: -0.6 },
  heroSub: { color: 'rgba(255,255,255,0.85)', fontSize: 14 },
  quick: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  iconTile: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  nudge: { padding: 16, borderRadius: 20, borderWidth: 1 },
  chip: { paddingHorizontal: 10, height: 26, borderRadius: 13, justifyContent: 'center' },
  money: { fontSize: 42, fontWeight: '800', letterSpacing: -1.2 },
  stat: { flex: 1, borderRadius: 14, paddingVertical: 10, alignItems: 'center', gap: 2 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  code: { paddingHorizontal: 10, height: 32, borderRadius: 10, borderWidth: 1, justifyContent: 'center' },
});
