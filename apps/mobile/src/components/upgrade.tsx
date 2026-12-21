import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';

import { useT } from '@/lib/i18n';
import { useStore } from '@/lib/store';
import { GradientFill } from './gradient';
import { Icon } from './icons';
import { PressScale } from './motion';
import { Ring } from './ring';

const GOLD = '#FBBF24';

/** Premium upsell card (free plan only). Turns urgent (amber) when sheets run low. */
export function UpgradeCard() {
  const t = useT();
  const router = useRouter();
  const plan = useStore((s) => s.plan);
  const quota = useStore((s) => s.quota);
  const free = useStore((s) => s.config.free_sheets);
  const price = useStore((s) => s.config.prices.basic);
  const rate = useStore((s) => s.prefs.rate);
  if (plan !== 'free') return null;
  const left = Math.max(0, quota);
  const low = left <= 5;
  const payback = Math.max(1, Math.ceil(price / Math.max(rate, 1)));
  return (
    <PressScale onPress={() => router.push('/plans')} style={s.card} scaleTo={0.975} accessibilityLabel={t.upCta}>
      <GradientFill colors={low ? ['#78350F', '#B45309', '#F59E0B'] : ['#1E1B4B', '#3B0764', '#831843']} />
      <View style={s.row}>
        <Ring value={left} max={Math.max(free, left)} size={58} stroke={6} color={low ? '#FEF3C7' : GOLD} track="rgba(255,255,255,0.18)" label={String(left)} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={[s.row, { gap: 6 }]}>
            <Icon name="crown" size={16} color={GOLD} />
            <Text style={s.kicker}>{low ? t.upLow(left) : t.sheetsLeftLine(left)}</Text>
          </View>
          <Text style={s.title}>{t.upTitle}</Text>
          <Text style={s.sub}>{t.upSub(payback)} · {t.upPer(price)}</Text>
        </View>
      </View>
      <View style={s.btn}>
        <Text style={s.btnT}>{t.upCta}</Text>
        <Icon name="chevron" size={16} color="#111" stroke={2.6} />
      </View>
    </PressScale>
  );
}

/** Compact header pill — always one tap from the paywall. */
export function ProPill() {
  const router = useRouter();
  const plan = useStore((s) => s.plan);
  if (plan !== 'free') return null;
  return (
    <PressScale onPress={() => router.push('/plans')} style={s.pill} hitSlop={8} accessibilityLabel="Upgrade to Pro">
      <GradientFill glow={false} colors={['#F59E0B', '#FBBF24']} />
      <Icon name="crown" size={14} color="#111" stroke={2.4} />
      <Text style={{ color: '#111', fontWeight: '800', fontSize: 12.5 }}>PRO</Text>
    </PressScale>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 26, overflow: 'hidden', padding: 18, gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  kicker: { color: GOLD, fontWeight: '800', fontSize: 12.5, letterSpacing: 0.3 },
  title: { color: '#fff', fontSize: 21, fontWeight: '800', letterSpacing: -0.4 },
  sub: { color: 'rgba(255,255,255,0.78)', fontSize: 13 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, height: 46, borderRadius: 23, backgroundColor: GOLD },
  btnT: { color: '#111', fontWeight: '800', fontSize: 16 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 30, paddingHorizontal: 10, borderRadius: 15, overflow: 'hidden' },
});
