import { Link, router } from '@inertiajs/react';
import { Download, Search } from 'lucide-react';
import { useState } from 'react';
import { Layout, Pager } from '@/components/layout';
import { Badge, Button, Card, Input, Select, statusTone, Table } from '@/components/ui';
import { date, type Paginated } from '@/lib/utils';

type J = { id: number; count: number; sheets: number; paper: string; status: string; kind: string; route: string | null; printer_model: string | null; error: string | null; debited: boolean; created_at: string; user: { id: number; name: string | null; shop_name: string | null; mobile: string } | null };
type F = { status?: string; route?: string; kind?: string; error?: string; q?: string };
const ROUTE: Record<string, string> = { ipp: 'Wi-Fi', helper: 'PC Helper', system: 'Android', gallery: 'Gallery' };

export default function Prints({ jobs, filters }: { jobs: Paginated<J>; filters: F }) {
  const [q, setQ] = useState(filters.q ?? '');
  const go = (patch: F) => router.get('/console/prints', { ...filters, q, ...patch }, { preserveState: true, replace: true });
  const qs = new URLSearchParams(Object.entries({ ...filters, q }).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <Layout title="Prints" subtitle="Every job synced from shop phones (metadata only)"
      actions={<a href={`/console/prints-export?${qs}`}><Button variant="outline" size="sm"><Download /> CSV</Button></a>}>
      <Card>
        <form onSubmit={(e) => { e.preventDefault(); go({}); }} className="flex flex-wrap gap-2 border-b p-4">
          <div className="relative min-w-56 flex-1">
            <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
            <Input className="pl-9" placeholder="Shop, mobile or printer model" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Select className="w-32" value={filters.status ?? ''} onChange={(e) => go({ status: e.target.value })}>
            <option value="">Any status</option>{['done', 'failed', 'unknown', 'held', 'queued', 'cancelled'].map((s) => <option key={s}>{s}</option>)}
          </Select>
          <Select className="w-32" value={filters.route ?? ''} onChange={(e) => go({ route: e.target.value })}>
            <option value="">Any route</option>{Object.entries(ROUTE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select className="w-28" value={filters.kind ?? ''} onChange={(e) => go({ kind: e.target.value })}>
            <option value="">Any kind</option><option value="new">New</option><option value="reprint">Reprint</option><option value="test">Test</option>
          </Select>
          {filters.error && <Button type="button" variant="soft" size="md" onClick={() => go({ error: '' })}>Error: {filters.error} ✕</Button>}
        </form>
        <Table head={['When', 'Shop', 'Photos', 'Sheets', 'Kind', 'Route', 'Printer', 'Status', 'Charged']} empty={!jobs.data.length}>
          {jobs.data.map((j) => (
            <tr key={j.id}>
              <td className="whitespace-nowrap text-muted-foreground">{date(j.created_at)}</td>
              <td>{j.user ? <Link href={`/console/users/${j.user.id}`} className="font-medium hover:text-primary">{j.user.shop_name || j.user.name || j.user.mobile}</Link> : '—'}</td>
              <td className="num">{j.count}</td><td className="num">{j.sheets} × {j.paper}</td>
              <td>{j.kind === 'new' ? <span className="text-muted-foreground">new</span> : <Badge tone={j.kind === 'test' ? 'blue' : 'neutral'}>{j.kind}</Badge>}</td>
              <td>{j.route ? ROUTE[j.route] ?? j.route : '—'}</td>
              <td className="max-w-44 truncate">{j.printer_model ?? '—'}</td>
              <td><Badge tone={statusTone(j.status)}>{j.status}</Badge>{j.error && <button onClick={() => go({ error: j.error! })} className="ml-1.5 font-mono text-[10px] text-muted-foreground hover:text-primary">{j.error}</button>}</td>
              <td>{j.debited ? 'Yes' : <span className="text-muted-foreground">Free</span>}</td>
            </tr>
          ))}
        </Table>
        <Pager prev={jobs.prev_page_url} next={jobs.next_page_url} page={jobs.current_page} last={jobs.last_page} total={jobs.total} />
      </Card>
    </Layout>
  );
}
