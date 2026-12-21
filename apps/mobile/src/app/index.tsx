import { useCallback, useState } from 'react';
import { Pressable, Share, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { Screen, T } from '@/components/screen';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { refreshMe } from '@/lib/api';
import { helperStatus } from '@/lib/helper';
import { useT } from '@/lib/i18n';
import { useKit } from '@/lib/kit';
import { resetSession, todayPrints, useStore } from '@/lib/store';
import { usePrepare } from '@/lib/use-pick';

export default function Home() {
  const t = useT();
  const router = useRouter();
  const { colors } = useKit();
  const pairing = useStore((s) => s.pairing);
  const quota = useStore((s) => s.quota);
  const plan = useStore((s) => s.plan);
  const jobs = useStore((s) => s.jobs);
  const code = useStore((s) => s.referralCode);
  const hasLast = useStore((s) => s.lastSheetFiles.length > 0);
  const [online, setOnline] = useState<boolean | null>(null);
  const { busy, pickGallery } = usePrepare();

  useFocusEffect(useCallback(() => {
    let live = true;
    refreshMe();
    const ping = async () => { const st = pairing ? await helperStatus(pairing) : null; if (live) setOnline(!!st?.ok); };
    ping();
    const id = setInterval(ping, 8000);
    return () => { live = false; clearInterval(id); };
  }, [pairing]));

  const start = (fn: () => void) => () => { resetSession(); fn(); };

  return (
    <Screen>
      <Pressable onPress={() => router.push(pairing ? '/settings' : '/pair')} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: online ? colors.success : colors.danger }} />
        <T bold>{online ? t.printerOn : pairing ? t.printerOff : t.connectPrinter}</T>
        <View style={{ flex: 1 }} />
        <Button size="sm" variant="ghost" onPress={() => router.push('/settings')}>⚙️ {t.settings}</Button>
      </Pressable>

      <Button size="lg" block onPress={start(() => router.push('/camera'))} style={{ height: 120 }} textStyle={{ fontSize: 26 }}>
        {t.takePhoto}
      </Button>
      <Button size="lg" variant="soft" block onPress={start(pickGallery)} disabled={busy} left={busy ? <Spinner size="sm" /> : undefined}>
        🖼️ {busy ? t.processing : t.fromGallery}
      </Button>
      {hasLast && <Button size="lg" variant="outline" block onPress={() => router.push({ pathname: '/print', params: { reprint: '1' } })}>🔁 {t.reprintLast}</Button>}

      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Card style={{ flex: 1 }} padding={16}>
          <T muted size="sm">{t.todayPrints}</T>
          <T size="xxl" bold>{todayPrints(jobs)}</T>
        </Card>
        <Card style={{ flex: 1 }} padding={16} onPress={() => router.push('/plans')}>
          <T muted size="sm">{t.freeLeft}</T>
          {plan === 'free' ? (
            <T size="xxl" bold style={{ color: quota <= 3 ? colors.danger : colors.foreground }}>{Math.max(0, quota)}</T>
          ) : (
            <Badge tone="success" size="lg">{t.unlimited}</Badge>
          )}
        </Card>
      </View>

      <Card highlight="border" padding={16} onPress={() => code ? Share.share({ message: `TurantPhoto — passport photo 10 second me print. Code: ${code}` }) : router.push('/referral')}>
        <T bold>🎁 {t.inviteTitle}</T>
        <T muted size="sm">{t.inviteSub}{code ? ` · ${code}` : ''}</T>
      </Card>
      <T muted size="xs">🔒 {t.privacy}</T>
    </Screen>
  );
}
