import { router } from '@inertiajs/react';
import { Layout, Pager } from '@/components/layout';
import { Badge, Card, Select, Table } from '@/components/ui';
import { date, type Paginated } from '@/lib/utils';

type I = { id: number; admin: string; action: string; subject_type: string | null; subject_id: number | null; meta: Record<string, unknown> | null; ip: string | null; at: string };
const GROUPS = ['shop', 'config', 'team', 'ticket', 'broadcast', 'auth', 'shops'];

export default function Activity({ items, filters }: { items: Paginated<I>; filters: { action?: string } }) {
  return (
    <Layout title="Activity log" subtitle="Every change made from the Console. Kept for audits."
      actions={<Select className="h-8 w-36" value={filters.action ?? ''} onChange={(e) => router.get('/console/activity', { action: e.target.value }, { preserveState: true })}>
        <option value="">All actions</option>{GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}</Select>}>
      <Card>
        <Table head={['When', 'Who', 'Action', 'On', 'Details', 'IP']} empty={!items.data.length}>
          {items.data.map((a) => (
            <tr key={a.id}>
              <td className="whitespace-nowrap text-muted-foreground">{date(a.at)}</td>
              <td className="font-medium">{a.admin}</td>
              <td><Badge tone={a.action.includes('block') || a.action.includes('removed') ? 'red' : a.action.startsWith('config') ? 'amber' : 'neutral'}>{a.action}</Badge></td>
              <td>{a.subject_type === 'user' ? <a href={`/console/users/${a.subject_id}`} className="hover:text-primary">shop #{a.subject_id}</a> : a.subject_type ? `${a.subject_type} #${a.subject_id}` : '—'}</td>
              <td className="max-w-80 truncate font-mono text-[11px] text-muted-foreground">{a.meta ? Object.entries(a.meta).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join('  ') : ''}</td>
              <td className="font-mono text-[11px] text-muted-foreground">{a.ip}</td>
            </tr>
          ))}
        </Table>
        <Pager prev={items.prev_page_url} next={items.next_page_url} page={items.current_page} last={items.last_page} total={items.total} />
      </Card>
    </Layout>
  );
}
