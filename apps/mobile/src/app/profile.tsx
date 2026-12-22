import { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Avatar } from '@/components/avatar';
import { Enter } from '@/components/motion';
import { Label, Screen, T, Tile } from '@/components/screen';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FloatingInput } from '@/components/ui/floating-input';
import { toast } from '@/components/ui/toast';
import { saveProfile } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useStore } from '@/lib/store';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function Profile() {
  const t = useT();
  const router = useRouter();
  const saved = useStore((s) => s.profile);
  const mobile = useStore((s) => s.mobile);
  const plan = useStore((s) => s.plan);
  const [p, setP] = useState(saved);
  const [busy, setBusy] = useState(false);
  const emailErr = p.email && !EMAIL.test(p.email.trim()) ? t.badEmail : undefined;
  const dirty = JSON.stringify(p) !== JSON.stringify(saved);
  const set = (k: keyof typeof p) => (v: string) => setP((x) => ({ ...x, [k]: v }));

  const save = async () => {
    if (emailErr) return;
    setBusy(true);
    const clean = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.trim()])) as typeof p;
    const r = await saveProfile(clean);
    setBusy(false);
    toast.success(r.synced ? t.saved : t.savedLocal);
    router.back();
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen title={t.profile} footer={<Button size="lg" block disabled={!dirty || !!emailErr} loading={busy} onPress={save}>{t.save}</Button>}>
        <Enter i={0}>
          <Tile style={{ alignItems: 'center', gap: 10, paddingVertical: 24 }}>
            <Avatar name={p.name} size={84} />
            <T size="xl" bold>{p.name.trim() || t.addName}</T>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <T muted>+91 {mobile}</T>
              <Badge tone={plan === 'free' ? 'neutral' : 'success'} variant="soft">{plan.toUpperCase()}</Badge>
            </View>
          </Tile>
        </Enter>
        <Enter i={1}><Label>{t.profile}</Label></Enter>
        <Enter i={2} style={{ gap: 12 }}>
          <FloatingInput label={t.name} value={p.name} onChangeText={set('name')} autoCapitalize="words" textContentType="name" maxLength={120} clearable />
          <FloatingInput label={t.email} value={p.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} textContentType="emailAddress" error={emailErr} success={!!p.email && !emailErr} maxLength={190} clearable />
        </Enter>
        <Enter i={3}><Label>{t.shop}</Label></Enter>
        <Enter i={4} style={{ gap: 12 }}>
          <FloatingInput label={t.shop} value={p.shop} onChangeText={set('shop')} autoCapitalize="words" maxLength={160} />
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ flex: 1 }}><FloatingInput label={t.city} value={p.city} onChangeText={set('city')} autoCapitalize="words" maxLength={100} /></View>
            <View style={{ flex: 1 }}><FloatingInput label={t.stateName} value={p.state} onChangeText={set('state')} autoCapitalize="words" maxLength={100} /></View>
          </View>
        </Enter>
      </Screen>
    </KeyboardAvoidingView>
  );
}
