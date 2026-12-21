import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { useAnimatedStyle, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GradientFill } from '@/components/gradient';
import { Icon, type IconName } from '@/components/icons';
import { Enter, PressScale } from '@/components/motion';
import { MAX_W } from '@/components/screen';
import { toast } from '@/components/ui/toast';
import { startUpgrade } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { alpha, useKit } from '@/lib/kit';
import { useStore } from '@/lib/store';

type PlanId = 'basic' | 'pro';
const GOLD = '#FBBF24';

/*
 * Paywall built on: one clear default (Basic, "most popular"), Pro as the anchor,
 * price reframed per day, payback in the operator's OWN customers (uses their rate),
 * honest "soon" tags for features not shipped yet, trust row, sticky CTA in thumb reach.
 */
export default function Plans() {
  const t = useT();
  const router = useRouter();
  const ins = useSafeAreaInsets();
  const { colors } = useKit();
  const prices = useStore((s) => s.config.prices);
  const plan = useStore((s) => s.plan);
  const quota = useStore((s) => s.quota);
  const free = useStore((s) => s.config.free_sheets);
  const rate = useStore((s) => s.prefs.rate);
  const [sel, setSel] = useState<PlanId>(plan === 'pro' ? 'pro' : 'basic');
  const [busy, setBusy] = useState(false);

  const plans: Record<PlanId, { name: string; price: number; tag: string; feats: { icon: IconName; label: string; soon?: boolean }[] }> = {
    basic: { name: 'Basic', price: prices.basic, tag: t.popular, feats: [
      { icon: 'infinity', label: t.fUnlimited }, { icon: 'refresh', label: t.fReprint }, { icon: 'printer', label: t.fPrinters },
    ] },
    pro: { name: 'Pro', price: prices.pro, tag: t.everything, feats: [
      { icon: 'infinity', label: t.fUnlimited }, { icon: 'id', label: t.fPresets, soon: true }, { icon: 'card', label: t.fPvc, soon: true }, { icon: 'user', label: t.fSupport },
    ] },
  };
  const cur = plans[sel];
  const payback = Math.max(1, Math.ceil(cur.price / Math.max(rate, 1)));
  const onPlan = plan === sel;

  const buy = async () => {
    setBusy(true);
    try {
      const r = await startUpgrade(sel);
      toast.info(r.ok ? t.orderMade : t.comingSoon);
    } catch (e) { toast.error(String((e as Error).message)); }
    finally { setBusy(false); }
  };

  const rows: [string, string, string, string][] = [
    [t.fFree(free), '✓', '✓', '✓'],
    [t.fCore, '✓', '✓', '✓'],
    [t.fUnlimited, '—', '✓', '✓'],
    [t.fReprint, '—', '✓', '✓'],
    [t.fPresets, '—', '—', t.soon],
    [t.fPvc, '—', '—', t.soon],
    [t.fSupport, '—', '—', '✓'],
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        {/* Hero */}
        <View style={[s.hero, { paddingTop: ins.top + 14 }]}>
          <GradientFill colors={['#1E1B4B', '#3B0764', '#831843']} />
          <View style={[s.col, { gap: 14 }]}>
            <PressScale onPress={() => router.back()} style={s.close} accessibilityLabel="Close"><Icon name="close" size={18} /></PressScale>
            <Enter i={0} style={s.crown}><Icon name="crown" size={30} color={GOLD} stroke={2.2} /></Enter>
            <Enter i={1}><Text style={s.heroT}>{t.plansHero}</Text></Enter>
            <Enter i={2}><Text style={s.heroS}>{t.plansHeroSub}</Text></Enter>
            <Enter i={3} style={s.statusChip}>
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>
                {t.current}: {plan === 'free' ? `${t.freePlan} · ${t.sheetsLeftLine(Math.max(0, quota))}` : plan.toUpperCase()}
              </Text>
            </Enter>
          </View>
        </View>

        <View style={[s.col, { paddingHorizontal: 20, gap: 14, marginTop: -26 }]}>
          {/* Plan selector */}
          {(Object.keys(plans) as PlanId[]).map((id, i) => (
            <Enter key={id} i={4 + i}>
              <PlanCard active={sel === id} current={plan === id} name={plans[id].name} price={plans[id].price} tag={plans[id].tag}
                perDay={t.perDay(plans[id].price)} perMonth={t.perMonth} feats={plans[id].feats} soon={t.soon} onPress={() => setSel(id)} highlight={id === 'basic'} />
            </Enter>
          ))}

          {/* ROI in the operator's own numbers */}
          <Enter i={6} style={[s.roi, { backgroundColor: alpha(colors.success, 0.12), borderColor: alpha(colors.success, 0.35) }]}>
            <Icon name="sparkles" size={18} color={colors.success} />
            <Text style={{ color: colors.success, fontWeight: '700', flex: 1 }}>{t.roi(payback, rate)}</Text>
          </Enter>

          {/* Comparison */}
          <Enter i={7}>
            <Text style={[s.label, { color: colors.mutedForeground }]}>{t.compare}</Text>
            <View style={[s.table, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[s.tr, { borderColor: colors.border }]}>
                <Text style={[s.td1, { color: colors.mutedForeground }]} />
                {[t.freePlan, 'Basic', 'Pro'].map((h) => <Text key={h} style={[s.td, { color: colors.foreground, fontWeight: '800' }]}>{h}</Text>)}
              </View>
              {rows.map((r, ri) => (
                <View key={ri} style={[s.tr, ri < rows.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border }]}>
                  <Text style={[s.td1, { color: colors.foreground }]}>{r[0]}</Text>
                  {r.slice(1).map((c, ci) => (
                    <Text key={ci} style={[s.td, { color: c === '✓' ? colors.success : c === '—' ? colors.mutedForeground : GOLD, fontWeight: '700', fontSize: c.length > 2 ? 11 : 15 }]}>{c}</Text>
                  ))}
                </View>
              ))}
            </View>
          </Enter>

          {/* Trust */}
          <Enter i={8} style={{ flexDirection: 'row', gap: 8 }}>
            {([['lock', t.trustCancel], ['card', t.trustPay], ['shield', t.trustPrivacy]] as [IconName, string][]).map(([ic, l]) => (
              <View key={l} style={[s.trust, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Icon name={ic} size={18} color={colors.mutedForeground} />
                <Text style={{ color: colors.mutedForeground, fontSize: 11.5, textAlign: 'center', fontWeight: '600' }}>{l}</Text>
              </View>
            ))}
          </Enter>
        </View>
      </ScrollView>

      {/* Sticky CTA */}
      <View style={[s.footer, { paddingBottom: ins.bottom + 12, backgroundColor: colors.background, borderColor: colors.border }]}>
        <View style={s.col}>
          <PressScale onPress={buy} disabled={busy || onPlan} style={[s.cta, (busy || onPlan) && { opacity: 0.6 }]} scaleTo={0.97}>
            <GradientFill glow={false} colors={['#F59E0B', GOLD]} />
            <Icon name={onPlan ? 'check' : 'crown'} size={18} color="#111" stroke={2.4} />
            <Text style={s.ctaT}>{onPlan ? t.youAreOn(cur.name) : t.getPlan(cur.name, cur.price)}</Text>
          </PressScale>
          <Text style={{ color: colors.mutedForeground, fontSize: 12, textAlign: 'center', marginTop: 8 }}>{t.perDay(cur.price)} · {t.trustCancel}</Text>
        </View>
      </View>
    </View>
  );
}

function PlanCard({ active, current, highlight, name, price, tag, perDay, perMonth, feats, soon, onPress }: {
  perMonth: string; active: boolean; current: boolean; highlight: boolean; name: string; price: number; tag: string; perDay: string; soon: string;
  feats: { icon: IconName; label: string; soon?: boolean }[]; onPress: () => void;
}) {
  const { colors } = useKit();
  const ring = useAnimatedStyle(() => ({ borderColor: active ? GOLD : colors.border, transform: [{ scale: withSpring(active ? 1 : 0.985) }] }));
  return (
    <PressScale onPress={onPress} scaleTo={0.98} accessibilityState={{ selected: active }}>
      <Animated.View style={[s.plan, { backgroundColor: colors.card }, ring]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={[s.radio, { borderColor: active ? GOLD : colors.border }]}>{active && <View style={s.radioDot} />}</View>
          <Text style={{ color: colors.foreground, fontSize: 20, fontWeight: '800', flex: 1 }}>{name}</Text>
          {current ? <Tag text="✓" color={colors.success} /> : <Tag text={tag} color={highlight ? GOLD : colors.mutedForeground} />}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
          <Text style={{ color: colors.foreground, fontSize: 36, fontWeight: '800', letterSpacing: -1 }}>₹{price}</Text>
          <Text style={{ color: colors.mutedForeground, marginBottom: 7 }}>{perMonth} · {perDay}</Text>
        </View>
        <View style={{ gap: 8 }}>
          {feats.map((f) => (
            <View key={f.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Icon name={f.icon} size={16} color={active ? GOLD : colors.mutedForeground} />
              <Text style={{ color: colors.foreground, flex: 1, fontSize: 14.5 }}>{f.label}</Text>
              {f.soon && <Tag text={soon} color={colors.mutedForeground} />}
            </View>
          ))}
        </View>
      </Animated.View>
    </PressScale>
  );
}

function Tag({ text, color }: { text: string; color: string }) {
  return (
    <View style={{ paddingHorizontal: 9, height: 22, borderRadius: 11, justifyContent: 'center', backgroundColor: alpha(color, 0.16) }}>
      <Text style={{ color, fontSize: 11.5, fontWeight: '800' }}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  col: { width: '100%', maxWidth: MAX_W, alignSelf: 'center' },
  hero: { paddingHorizontal: 20, paddingBottom: 46, overflow: 'hidden' },
  close: { alignSelf: 'flex-end', width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  crown: { width: 60, height: 60, borderRadius: 20, backgroundColor: 'rgba(251,191,36,0.16)', alignItems: 'center', justifyContent: 'center' },
  heroT: { color: '#fff', fontSize: 30, fontWeight: '800', letterSpacing: -0.8 },
  heroS: { color: 'rgba(255,255,255,0.8)', fontSize: 15.5 },
  statusChip: { alignSelf: 'flex-start', paddingHorizontal: 12, height: 30, borderRadius: 15, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  plan: { borderRadius: 24, borderWidth: 2, padding: 18, gap: 12 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: GOLD },
  roi: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 18, borderWidth: 1 },
  label: { fontSize: 12.5, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 8, paddingHorizontal: 4 },
  table: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, minHeight: 46 },
  td1: { flex: 2.4, fontSize: 13, paddingVertical: 8 },
  td: { flex: 1, textAlign: 'center', fontSize: 13 },
  trust: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 12, paddingHorizontal: 6, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  footer: { paddingHorizontal: 20, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  cta: { height: 56, borderRadius: 28, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  ctaT: { color: '#111', fontWeight: '800', fontSize: 17 },
});
