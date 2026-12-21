import { router, useForm } from '@inertiajs/react';
import { Layout, Pager } from '@/components/layout';
import { Badge, Button, Card, Select, statusTone, Textarea } from '@/components/ui';
import { date, type Paginated } from '@/lib/utils';

type T = { id: number; message: string; status: string; reply: string | null; created_at: string; user: { id: number; name: string | null; shop_name: string | null; mobile: string } | null };

function Ticket({ t }: { t: T }) {
  const f = useForm({ reply: t.reply ?? '', status: t.status === 'open' ? 'resolved' : t.status });
  return (
    <div className="space-y-3 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <a href={t.user ? `/console/users/${t.user.id}` : '#'} className="text-sm font-medium hover:text-primary">{t.user?.shop_name || t.user?.name || t.user?.mobile || 'Unknown'}</a>
          <div className="text-xs text-muted-foreground">#{t.id} · {date(t.created_at)} · +91 {t.user?.mobile}</div>
        </div>
        <Badge tone={statusTone(t.status)}>{t.status}</Badge>
      </div>
      <p className="rounded-md bg-muted px-3 py-2 text-sm whitespace-pre-wrap">{t.message}</p>
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); f.post(`/console/support/${t.id}`, { preserveScroll: true }); }}>
        <Textarea className="min-h-10 flex-1" placeholder="Reply (shown in the app)" value={f.data.reply} onChange={(e) => f.setData('reply', e.target.value)} />
        <div className="flex gap-2 sm:flex-col">
          <Select className="sm:w-32" value={f.data.status} onChange={(e) => f.setData('status', e.target.value)}><option value="open">Open</option><option value="resolved">Resolved</option><option value="closed">Closed</option></Select>
          <Button disabled={f.processing}>Save</Button>
        </div>
      </form>
    </div>
  );
}

export default function Support({ tickets, filters }: { tickets: Paginated<T>; filters: { status: string } }) {
  return (
    <Layout title="Support" subtitle={`${tickets.total} tickets`}
      actions={<Select className="h-8 w-32" value={filters.status} onChange={(e) => router.get('/console/support', { status: e.target.value }, { preserveState: true })}>
        <option value="open">Open</option><option value="resolved">Resolved</option><option value="closed">Closed</option><option value="all">All</option></Select>}>
      <Card className="divide-y">
        {tickets.data.length === 0 && <p className="p-12 text-center text-sm text-muted-foreground">Inbox zero 🎉</p>}
        {tickets.data.map((t) => <Ticket key={t.id} t={t} />)}
        <Pager prev={tickets.prev_page_url} next={tickets.next_page_url} page={tickets.current_page} last={tickets.last_page} total={tickets.total} />
      </Card>
    </Layout>
  );
}
