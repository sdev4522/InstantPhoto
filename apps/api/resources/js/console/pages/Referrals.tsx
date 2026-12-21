import { useState } from 'react';
import { Layout } from '@/components/layout';
import { Badge, Button, Card, CardHeader, statusTone, Table } from '@/components/ui';
import { date } from '@/lib/utils';

type Who = { id: number; name: string | null; shop_name: string | null; mobile: string } | null;
type R = { id: number; status: string; rewarded_at: string | null; created_at: string; referrer: Who; referee: Who; flags: string[] };
const FLAG: Record<string, string> = { same_device: 'Same phone', burst: '3+ in a day' };
const who = (u: Who) => (u ? <a href={`/console/users/${u.id}`} className="hover:text-primary">{u.shop_name || u.name || u.mobile}<div className="text-[11px] text-muted-foreground">{u.mobile}</div></a> : '—');

export default function Referrals({ referrals }: { referrals: R[] }) {
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const flagged = referrals.filter((r) => r.flags.length).length;
  const rows = onlyFlagged ? referrals.filter((r) => r.flags.length) : referrals;
  return (
    <Layout title="Referrals" subtitle="Latest 200 · fraud flags are hints, check before acting">
      <Card>
        <CardHeader title={`${referrals.length} referrals`} description={`${flagged} flagged`}
          action={<Button variant={onlyFlagged ? 'soft' : 'outline'} size="sm" onClick={() => setOnlyFlagged(!onlyFlagged)}>Flagged only</Button>} />
        <Table head={['When', 'Referrer', 'New shop', 'Status', 'Flags']} empty={!rows.length}>
          {rows.map((r) => (
            <tr key={r.id} className={r.flags.length ? 'bg-danger/[0.03]' : ''}>
              <td className="whitespace-nowrap text-muted-foreground">{date(r.created_at)}</td><td>{who(r.referrer)}</td><td>{who(r.referee)}</td>
              <td><Badge tone={statusTone(r.status)}>{r.status}</Badge></td>
              <td className="space-x-1">{r.flags.map((f) => <Badge key={f} tone="red">{FLAG[f] ?? f}</Badge>)}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </Layout>
  );
}
