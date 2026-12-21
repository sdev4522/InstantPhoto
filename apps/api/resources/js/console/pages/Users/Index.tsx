import { Link, router } from '@inertiajs/react';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { Layout, Pager } from '@/components/layout';
import { Badge, Card, Input, Select, statusTone, Table } from '@/components/ui';
import { num, type Paginated } from '@/lib/utils';

type U = { id: number; name: string | null; shop_name: string | null; mobile: string; city: string | null; status: string; plan: string; quota: number; prints: number; created_at: string };

export default function UsersIndex({ users, filters }: { users: Paginated<U>; filters: { q: string; status: string } }) {
  const [q, setQ] = useState(filters.q);
  const go = (patch: Partial<typeof filters>) => router.get('/console/users', { ...filters, q, ...patch }, { preserveState: true, replace: true });
  return (
    <Layout title="Shops" subtitle={`${num(users.total)} CSC shops`}>
      <Card>
        <form onSubmit={(e) => { e.preventDefault(); go({}); }} className="flex flex-wrap gap-3 border-b p-4">
          <div className="relative min-w-60 flex-1">
            <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
            <Input className="pl-9" placeholder="Mobile, name, shop, city or referral code" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Select className="w-36" value={filters.status} onChange={(e) => go({ status: e.target.value })}>
            <option value="">All status</option><option value="active">Active</option><option value="blocked">Blocked</option>
          </Select>
        </form>
        <Table head={['Shop', 'Mobile', 'Plan', 'Quota', 'Prints', 'Status', 'Joined']} empty={!users.data.length}>
          {users.data.map((u) => (
            <tr key={u.id}>
              <td><Link href={`/console/users/${u.id}`} className="font-medium hover:text-primary">{u.shop_name || u.name || 'Unnamed'}</Link><div className="text-xs text-muted-foreground">{u.city || ''}</div></td>
              <td className="tabular-nums">{u.mobile}</td>
              <td><Badge tone={u.plan === 'free' ? 'neutral' : 'rose'}>{u.plan.toUpperCase()}</Badge></td>
              <td className={u.plan === 'free' && u.quota <= 0 ? 'font-medium text-danger tabular-nums' : 'tabular-nums'}>{u.plan === 'free' ? u.quota : '∞'}</td>
              <td className="tabular-nums">{num(u.prints)}</td>
              <td><Badge tone={statusTone(u.status)}>{u.status}</Badge></td>
              <td className="text-muted-foreground">{u.created_at}</td>
            </tr>
          ))}
        </Table>
        <Pager prev={users.prev_page_url} next={users.next_page_url} page={users.current_page} last={users.last_page} total={users.total} />
      </Card>
    </Layout>
  );
}
