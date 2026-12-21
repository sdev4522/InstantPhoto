import { router } from '@inertiajs/react';
import { Layout, Pager } from '@/components/layout';
import { Badge, Card, CardHeader, Select, statusTone, Table } from '@/components/ui';
import { date, inr, type Paginated } from '@/lib/utils';

type Who = { id: number; name: string | null; shop_name: string | null; mobile: string } | null;
type P = { id: number; amount: string; method: string; plan: string | null; status: string; invoice_no: string | null; gateway_payment_id: string | null; created_at: string; user: Who };
type S = { id: number; plan: string; status: string; starts_at: string | null; ends_at: string | null; user: Who };
const who = (u: Who) => (u ? <a href={`/console/users/${u.id}`} className="font-medium hover:text-primary">{u.shop_name || u.name || u.mobile}</a> : '—');

export default function Payments({ payments, subscriptions, filters }: { payments: Paginated<P>; subscriptions: S[]; filters: { status: string } }) {
  return (
    <Layout title="Payments" subtitle="Razorpay / Play Billing / manual">
      <Card>
        <CardHeader title="Payments" action={
          <Select className="h-8 w-36" value={filters.status} onChange={(e) => router.get('/console/payments', { status: e.target.value }, { preserveState: true })}>
            <option value="">All</option><option value="captured">Captured</option><option value="pending">Pending</option><option value="failed">Failed</option>
          </Select>} />
        <Table head={['When', 'Shop', 'Amount', 'Plan', 'Method', 'Invoice', 'Status']} empty={!payments.data.length}>
          {payments.data.map((p) => (
            <tr key={p.id}>
              <td className="whitespace-nowrap text-muted-foreground">{date(p.created_at)}</td><td>{who(p.user)}</td>
              <td className="font-medium tabular-nums">{inr(p.amount)}</td><td>{p.plan ?? '—'}</td><td>{p.method}</td>
              <td className="font-mono text-xs">{p.invoice_no ?? p.gateway_payment_id ?? '—'}</td><td><Badge tone={statusTone(p.status)}>{p.status}</Badge></td>
            </tr>
          ))}
        </Table>
        <Pager prev={payments.prev_page_url} next={payments.next_page_url} page={payments.current_page} last={payments.last_page} total={payments.total} />
      </Card>
      <Card>
        <CardHeader title="Recent subscriptions" />
        <Table head={['Shop', 'Plan', 'Starts', 'Ends', 'Status']} empty={!subscriptions.length}>
          {subscriptions.map((s) => (
            <tr key={s.id}><td>{who(s.user)}</td><td><Badge tone="rose">{s.plan.toUpperCase()}</Badge></td><td className="text-muted-foreground">{date(s.starts_at)}</td><td className="text-muted-foreground">{date(s.ends_at)}</td><td><Badge tone={statusTone(s.status)}>{s.status}</Badge></td></tr>
          ))}
        </Table>
      </Card>
    </Layout>
  );
}
