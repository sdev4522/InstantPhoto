import { useState } from 'react';
import { Linking, View } from 'react-native';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';

import { Avatar } from '@/components/avatar';
import { Group, Row } from '@/components/group';
import { Icon } from '@/components/icons';
import { Enter, PressScale } from '@/components/motion';
import { Screen, T } from '@/components/screen';
import { UpgradeCard } from '@/components/upgrade';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Switch } from '@/components/ui/switch';
import { Dialog } from '@/components/ui/dialog';
import { logoutServer } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useKit } from '@/lib/kit';
import { COUNTS, PAPERS, type PaperId } from '@/lib/sheet';
import { setState, useStore, type Bg, type Lang, type Persisted } from '@/lib/store';

const SUPPORT_WA = process.env.EXPO_PUBLIC_SUPPORT_WHATSAPP || '';
const PRIVACY_URL = process.env.EXPO_PUBLIC_PRIVACY_URL || '';

export default function Settings() {
  const t = useT();
  const router = useRouter();
  const { colors } = useKit();
  const lang = useStore((s) => s.lang);
  const pairing = useStore((s) => s.pairing);
  const calib = useStore((s) => s.calib);
  const mobile = useStore((s) => s.mobile);
  const profile = useStore((s) => s.profile);
  const prefs = useStore((s) => s.prefs);
  const defaults = useStore((s) => s.defaults);
  const plan = useStore((s) => s.plan);
  const jobs = useStore((s) => s.jobs.length);
  const [confirm, setConfirm] = useState(false);

  const pref = <K extends keyof Persisted['prefs']>(k: K, v: Persisted['prefs'][K]) => setState((s) => ({ prefs: { ...s.prefs, [k]: v } }));
  const def = (patch: Partial<Persisted['defaults']>) => setState((s) => ({ defaults: { ...s.defaults, ...patch } }));

  return (
    <Screen title={t.settings}>
      {/* Profile card */}
      <Enter i={0}>
        <PressScale onPress={() => router.push('/profile')} scaleTo={0.98}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 24, backgroundColor: colors.card, borderWidth: 0.5, borderColor: colors.border }}>
          <Avatar name={profile.name} size={58} />
          <View style={{ flex: 1 }}>
            <T size="lg" bold>{profile.name || t.addName}</T>
            <T muted size="sm">{profile.shop || `+91 ${mobile ?? ''}`}</T>
            {!!profile.email && <T muted size="xs">{profile.email}</T>}
          </View>
          <Icon name="chevron" size={20} color={colors.mutedForeground} />
        </PressScale>
      </Enter>

      <Enter i={1}><UpgradeCard /></Enter>

      <Enter i={1}>
        <Group title={t.printerPairing}>
          <Row icon="printer" tint={pairing ? '#10B981' : '#EF4444'} title={pairing ? (pairing.printer ?? 'PC Helper') : t.connectPrinter}
            subtitle={pairing ? `${pairing.host}:${pairing.port}` : t.printerOff} chevron onPress={() => router.push('/pair')} />
          {pairing && <Row icon="close" tint="#EF4444" title={t.unpair} onPress={() => setState({ pairing: null })} />}
          <Row icon="sparkles" tint="#7C5CFF" title={t.calibration} value={`${calib.scale.toFixed(1)}%`} chevron onPress={() => router.push('/calibration')} />
        </Group>
      </Enter>

      <Enter i={2}>
        <Group title={t.printSection}>
          <View style={{ padding: 14, gap: 10 }}>
            <T size="sm" muted>{t.defaultPaper}</T>
            <SegmentedControl value={defaults.paper} onValueChange={(v) => def({ paper: v as PaperId })}
              options={(Object.keys(PAPERS) as PaperId[]).map((p) => ({ value: p, label: PAPERS[p].label }))} />
            <T size="sm" muted>{t.defaultCount}</T>
            <SegmentedControl value={String(defaults.count)} onValueChange={(v) => def({ count: Number(v) })}
              options={COUNTS.map((c) => ({ value: String(c), label: String(c) }))} />
            <T size="sm" muted>{t.defaultBg}</T>
            <SegmentedControl value={defaults.bg} onValueChange={(v) => def({ bg: v as Bg })}
              options={[{ value: 'white', label: t.white }, { value: 'blue', label: t.blue }, { value: 'normal', label: t.normal }]} />
          </View>
          <Row icon="sparkles" tint="#F59E0B" title={t.autoFixPref} subtitle={t.autoFixPrefSub} right={<Switch value={prefs.autoFix} onValueChange={(v) => pref('autoFix', v)} />} />
          <Row icon="shield" tint="#10B981" title={t.autoDelete} subtitle={t.privacy} right={<Switch value={prefs.autoDelete} onValueChange={(v) => pref('autoDelete', v)} />} />
        </Group>
      </Enter>

      <Enter i={3}>
        <Group title={t.business} footer={t.estimate(prefs.rate)}>
          <View style={{ padding: 14, gap: 10 }}>
            <T size="sm" muted>{t.rate}</T>
            <SegmentedControl value={String(prefs.rate)} onValueChange={(v) => pref('rate', Number(v))}
              options={[30, 40, 50, 60, 80, 100].map((r) => ({ value: String(r), label: `₹${r}` }))} />
            <T size="sm" muted>{t.goal}</T>
            <SegmentedControl value={String(prefs.goal)} onValueChange={(v) => pref('goal', Number(v))}
              options={[10, 20, 30, 50].map((g) => ({ value: String(g), label: String(g) }))} />
          </View>
        </Group>
      </Enter>

      <Enter i={3}>
        <Group title={t.appSection}>
          <View style={{ padding: 14, gap: 10 }}>
            <T size="sm" muted>{t.language}</T>
            <SegmentedControl value={lang} onValueChange={(v) => setState({ lang: v as Lang })} options={[{ value: 'hi', label: 'हिंदी' }, { value: 'en', label: 'English' }]} />
            <T size="sm" muted>{t.theme}</T>
            <SegmentedControl value={prefs.theme} onValueChange={(v) => pref('theme', v as Persisted['prefs']['theme'])}
              options={[{ value: 'system', label: t.themeSystem }, { value: 'light', label: t.themeLight }, { value: 'dark', label: t.themeDark }]} />
          </View>
          <Row icon="bolt" tint="#0EA5E9" title={t.haptics} right={<Switch value={prefs.haptics} onValueChange={(v) => pref('haptics', v)} />} />
        </Group>
      </Enter>

      <Enter i={4}>
        <Group title={t.account}>
          <Row icon="user" tint="#E11D48" title={t.editProfile} chevron onPress={() => router.push('/profile')} />
          <Row icon="bolt" tint="#F59E0B" title={t.plans} value={plan.toUpperCase()} chevron onPress={() => router.push('/plans')} />
          <Row icon="gift" tint="#10B981" title={t.referral} chevron onPress={() => router.push('/referral')} />
          <Row icon="refresh" tint="#6366F1" title={t.history} value={String(jobs)} chevron onPress={() => router.push('/history')} />
          {!!SUPPORT_WA && <Row icon="user" tint="#22C55E" title={t.help} chevron onPress={() => Linking.openURL(`https://wa.me/${SUPPORT_WA}`)} />}
          {!!PRIVACY_URL && <Row icon="shield" tint="#64748B" title={t.privacyPolicy} chevron onPress={() => Linking.openURL(PRIVACY_URL)} />}
        </Group>
      </Enter>

      <Enter i={5}>
        <Group footer={`${t.version} ${Constants.expoConfig?.version ?? '1.0.0'}`}>
          <Row icon="close" tint="#EF4444" title={t.logout} danger onPress={() => setConfirm(true)} />
        </Group>
      </Enter>

      <Dialog open={confirm} onOpenChange={setConfirm} tone="danger" variant="destructive" title={t.logoutConfirm}
        confirmLabel={t.logout} cancelLabel={t.cancel} onConfirm={() => { logoutServer(); }} />
    </Screen>
  );
}
