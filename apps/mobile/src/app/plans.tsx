import { Screen, T } from '@/components/screen';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { toast } from '@/components/ui/toast';
import { useT } from '@/lib/i18n';
import { useStore } from '@/lib/store';

// Prices come from /api/config (admin-editable). Play Billing / Razorpay = Phase 4.
export default function Plans() {
  const t = useT();
  const prices = useStore((s) => s.config.prices);
  const plan = useStore((s) => s.plan);
  const quota = useStore((s) => s.quota);
  const rows = [
    { id: 'basic', name: 'Basic', price: prices.basic, desc: t.basicDesc },
    { id: 'pro', name: 'Pro', price: prices.pro, desc: t.proDesc },
  ] as const;
  return (
    <Screen title={t.plans}>
      {plan === 'free' && <T muted>{t.freeLeft}: {Math.max(0, quota)}</T>}
      {rows.map((r) => (
        <Card key={r.id} padding={18} gap={8} highlight={r.id === 'pro' ? 'border' : 'none'}>
          <T size="lg" bold>{r.name} {plan === r.id && <Badge tone="success">✓</Badge>}</T>
          <T size="xxl" bold>₹{r.price}<T muted size="sm">{t.perMonth}</T></T>
          <T muted>{r.desc}</T>
          <Button size="lg" block disabled={plan === r.id} onPress={() => toast.info(t.comingSoon)}>{t.choose}</Button>
        </Card>
      ))}
    </Screen>
  );
}
