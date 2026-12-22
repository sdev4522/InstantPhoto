import { useCallback, useEffect, useState } from 'react';
import { Linking, TextInput, View } from 'react-native';

import { Screen, T } from '@/components/screen';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { toast } from '@/components/ui/toast';
import { myTickets, sendTicket, type Ticket } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useKit } from '@/lib/kit';

const SUPPORT_WA = process.env.EXPO_PUBLIC_SUPPORT_WHATSAPP || '';

/** In-app support: tickets go to Console → Support; replies written there show up here. */
export default function Support() {
  const t = useT();
  const { colors } = useKit();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState<Ticket[] | null>(null);

  const load = useCallback(() => { myTickets().then(setList).catch(() => setList([])); }, []);
  useEffect(() => { const id = setTimeout(load, 0); return () => clearTimeout(id); }, [load]);

  return (
    <Screen title={t.supportTitle}>
      <Card padding={16} gap={10}>
        <T muted size="sm">{t.supportAsk}</T>
        <TextInput value={msg} onChangeText={setMsg} multiline maxLength={2000} placeholder={t.supportPlaceholder} placeholderTextColor={colors.mutedForeground}
          style={{ minHeight: 96, textAlignVertical: 'top', borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12, fontSize: 16, color: colors.foreground }} />
        <Button loading={busy} disabled={msg.trim().length < 5} onPress={async () => {
          setBusy(true);
          try { await sendTicket(msg.trim()); setMsg(''); toast.success(t.supportSent); load(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
        }}>{t.supportSend}</Button>
        {!!SUPPORT_WA && <Button variant="ghost" onPress={() => Linking.openURL(`https://wa.me/${SUPPORT_WA}`)}>{t.supportWhatsapp}</Button>}
      </Card>

      {list?.length === 0 && <T muted size="sm" style={{ textAlign: 'center' }}>{t.supportNone}</T>}
      {list?.map((k) => (
        <Card key={k.id} padding={16} gap={8}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <T muted size="xs">#{k.id} · {new Date(k.created_at).toLocaleDateString()}</T>
            <Badge tone={k.reply ? 'success' : 'warning'}>{k.reply ? t.supportReply : t.supportWaiting}</Badge>
          </View>
          <T>{k.message}</T>
          {!!k.reply && (
            <View style={{ borderRadius: 12, padding: 12, backgroundColor: colors.muted }}>
              <T size="sm" bold>{t.supportReply}</T>
              <T size="sm">{k.reply}</T>
            </View>
          )}
        </Card>
      ))}
    </Screen>
  );
}
