import { useState } from 'react';
import { Share } from 'react-native';

import { Screen, T } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FloatingInput } from '@/components/ui/floating-input';
import { toast } from '@/components/ui/toast';
import { applyReferral } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useStore } from '@/lib/store';

export default function Referral() {
  const t = useT();
  const code = useStore((s) => s.referralCode);
  const [friend, setFriend] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Screen title={t.referral}>
      <Card padding={18} gap={8}>
        <T bold>🎁 {t.inviteTitle}</T>
        <T muted>{t.inviteSub}</T>
        <T muted size="sm">{t.yourCode}</T>
        <T size="xxl" bold>{code ?? '—'}</T>
        <Button size="lg" block disabled={!code} onPress={() => Share.share({ message: `TurantPhoto — passport photo 10 second me print. Code: ${code}` })}>{t.share}</Button>
      </Card>
      <FloatingInput label={t.applyCode} autoCapitalize="characters" value={friend} onChangeText={setFriend} />
      <Button variant="soft" loading={busy} disabled={!friend} onPress={async () => {
        setBusy(true);
        try { await applyReferral(friend.trim()); toast.success('✓'); } catch (e) { toast.error(String((e as Error).message)); }
        finally { setBusy(false); }
      }}>{t.apply}</Button>
    </Screen>
  );
}
