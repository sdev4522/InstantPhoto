import { useState } from 'react';
import { Linking, View } from 'react-native';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';

import { Avatar } from '@/components/avatar';
import { Group, Row } from '@/components/group';
import { Icon } from '@/components/icons';
import { Enter, PressScale } from '@/components/motion';
import { Screen, T } from '@/components/screen';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Dialog } from '@/components/ui/dialog';
import { API_URL, deleteAccount, logoutServer } from '@/lib/api';
import { toast } from '@/components/ui/toast';
import { useT } from '@/lib/i18n';
import { useKit } from '@/lib/kit';
import { PAPERS } from '@/lib/sheet';
import { activeProfile, setState, useStore, type Lang } from '@/lib/store';

const PRIVACY_URL = process.env.EXPO_PUBLIC_PRIVACY_URL || (API_URL ? `${API_URL}/privacy` : '');

export default function Settings() {
  const t = useT();
  const router = useRouter();
  const { colors } = useKit();
  const lang = useStore((s) => s.lang);
  const pairing = useStore((s) => s.pairing);
  const prof = useStore((s) => activeProfile(s));
  const mobile = useStore((s) => s.mobile);
  const profile = useStore((s) => s.profile);
  const prefs = useStore((s) => s.prefs);
  const defaults = useStore((s) => s.defaults);
  const plan = useStore((s) => s.plan);
  const jobs = useStore((s) => s.jobs.length);
  const referralOn = useStore((s) => s.config.flags?.referral_enabled !== false); // Console → Config → feature flags
  const [confirm, setConfirm] = useState(false);
  const [del, setDel] = useState(false);


  const free = plan === 'free';
  const lookLabel = { normal: t.lookNormal, studio: t.lookStudio, bright: t.lookBright }[prefs.look];
  const printerOk = prof.route === 'ipp' ? !!prof.ipp : prof.route === 'system' || !!pairing;
  const printerName = prof.route === 'ipp' ? prof.ipp?.model ?? prof.name : prof.route === 'system' ? t.routeSystem : pairing ? (pairing.printer ?? prof.printer_name_windows ?? 'PC Helper') : t.connectPrinter;

  return (
    <Screen title={t.settings}>
      {/* 1. Who + plan, in one card */}
      <Enter i={0}>
        <PressScale onPress={() => router.push('/profile')} scaleTo={0.98}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 24, backgroundColor: colors.card, borderWidth: 0.5, borderColor: colors.border }}>
          <Avatar name={profile.name} size={54} />
          <View style={{ flex: 1, gap: 2 }}>
            <T size="lg" bold>{profile.name || t.addName}</T>
            <T muted size="sm">{profile.shop || `+91 ${mobile ?? ''}`}</T>
          </View>
          <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99, backgroundColor: free ? colors.muted : '#FBBF2433' }}>
            <T size="xs" bold>{plan.toUpperCase()}</T>
          </View>
          <Icon name="chevron" size={18} color={colors.mutedForeground} />
        </PressScale>
      </Enter>

      {free && (
        <Enter i={1}>
          <Group>
            <Row icon="bolt" tint="#F59E0B" title={t.plans} subtitle={t.upgradeShort} chevron onPress={() => router.push('/plans')} />
          </Group>
        </Enter>
      )}

      {/* 2. Printing: the things operators actually change */}
      <Enter i={2}>
        <Group title={t.printSection}>
          <Row icon="printer" tint={printerOk ? '#10B981' : '#EF4444'} title={t.printers} value={printerName} chevron
            onPress={() => router.push(printerOk ? '/printers' : '/printer-setup')} />
          <Row icon="sparkles" tint="#7C5CFF" title={t.calibration} value={prof.calibrated_at ? `✓ ${(prof.scale_correction * 100).toFixed(1)}%` : t.notCalibrated} chevron
            onPress={() => router.push('/calibration')} />
          <Row icon="image" tint="#0EA5E9" title={t.printDefaults} value={`${PAPERS[defaults.paper].label} · ${defaults.count} · ${lookLabel}`} chevron
            onPress={() => router.push('/preferences')} />
        </Group>
      </Enter>

      {/* 3. App: language inline (most used), the rest one tap away */}
      <Enter i={3}>
        <Group title={t.appSection}>
          <Row icon="id" tint="#E11D48" title={t.language}
            right={<View style={{ width: 150 }}><SegmentedControl value={lang} onValueChange={(v) => setState({ lang: v as Lang })} options={[{ value: 'hi', label: 'हिंदी' }, { value: 'en', label: 'EN' }]} /></View>} />
          <Row icon="shield" tint="#10B981" title={t.preferences} subtitle={t.preferencesSub} chevron onPress={() => router.push('/preferences')} />
        </Group>
      </Enter>

      {/* 4. Everything else */}
      <Enter i={4}>
        <Group title={t.more}>
          <Row icon="refresh" tint="#6366F1" title={t.history} value={jobs ? String(jobs) : undefined} chevron onPress={() => router.push('/history')} />
          {referralOn && <Row icon="gift" tint="#10B981" title={t.referral} chevron onPress={() => router.push('/referral')} />}
          {!free && <Row icon="bolt" tint="#F59E0B" title={t.plans} value={plan.toUpperCase()} chevron onPress={() => router.push('/plans')} />}
          <Row icon="user" tint="#22C55E" title={t.supportTitle} chevron onPress={() => router.push('/support')} />
          {!!PRIVACY_URL && <Row icon="shield" tint="#64748B" title={t.privacyPolicy} chevron onPress={() => Linking.openURL(PRIVACY_URL)} />}
        </Group>
      </Enter>

      <Enter i={5}>
        <Group footer={`${t.version} ${Constants.expoConfig?.version ?? '1.0.0'}`}>
          <Row icon="close" tint="#EF4444" title={t.logout} danger onPress={() => setConfirm(true)} />
          <Row icon="shield" tint="#64748B" title={t.deleteAccount} subtitle={t.deleteAccountSub} onPress={() => setDel(true)} />
        </Group>
      </Enter>

      <Dialog open={confirm} onOpenChange={setConfirm} tone="danger" variant="destructive" title={t.logoutConfirm}
        confirmLabel={t.logout} cancelLabel={t.cancel} onConfirm={() => { logoutServer(); }} />
      <Dialog open={del} onOpenChange={setDel} tone="danger" variant="destructive" title={t.deleteAccountConfirm} description={t.deleteAccountHint}
        confirmLabel={t.deleteAccount} cancelLabel={t.cancel}
        onConfirm={() => { deleteAccount().catch((e: Error) => toast.error(e.message)); }} />
    </Screen>
  );
}
