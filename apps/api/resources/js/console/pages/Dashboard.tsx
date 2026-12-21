import { Link } from '@inertiajs/react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Layout, Stat } from '@/components/layout';
import { Badge, Card, CardHeader, Table } from '@/components/ui';
import { inr, num } from '@/lib/utils';

type Props = {
  kpi: { users: number; new_users_7d: number; active_shops_7d: number; active_shops_30d: number; mrr: number; paid_active: number; conversion_pct: number; churn_pct: number; revenue_30d: number; open_tickets: number };
  series: { date: string; jobs: number; sheets: number }[];
  routes: { route: string; total: number; failed: number }[];
  recentUsers: { id: number; name: string | null; shop_name: string | null; mobile: string; city: string | null; created_at: string }[];
};

const ROUTE = { ipp: 'Wi-Fi direct', helper: 'PC Helper', system: 'Android print', gallery: 'Gallery' } as Record<string, string>;

export default function Dashboard({ kpi, series, routes, recentUsers }: Props) {
  const sheets30 = series.reduce((a, d) => a + d.sheets, 0);
  return (
    <Layout title="Overview" subtitle="Last 30 days unless noted">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="MRR" value={inr(kpi.mrr)} hint={`${num(kpi.paid_active)} paying shops`} />
        <Stat label="Active shops" value={num(kpi.active_shops_7d)} hint={`7 days · ${num(kpi.active_shops_30d)} in 30 days`} />
        <Stat label="Free → paid" value={`${kpi.conversion_pct}%`} hint={`Churn ${kpi.churn_pct}%`} tone={kpi.churn_pct > 10 ? 'down' : undefined} />
        <Stat label="Shops" value={num(kpi.users)} hint={`+${num(kpi.new_users_7d)} this week`} tone={kpi.new_users_7d ? 'up' : undefined} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Sheets printed per day" description={`${num(sheets30)} sheets · revenue ${inr(kpi.revenue_30d)}`} />
          <div className="h-64 p-3 pr-5">
            <ResponsiveContainer>
              <AreaChart data={series} margin={{ left: -16 }}>
                <defs>
                  <linearGradient id="g" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0" stopColor="var(--primary)" stopOpacity={0.25} />
                    <stop offset="1" stopColor="var(--primary)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="date" tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" tickFormatter={(d: string) => d.slice(8)} interval={4} />
                <YAxis tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" allowDecimals={false} />
                <Tooltip contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }} />
                <Area type="monotone" dataKey="sheets" stroke="var(--primary)" strokeWidth={2} fill="url(#g)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeader title="Print routes" description="Jobs and failure rate by route" />
          <div className="space-y-4 p-5">
            {routes.length === 0 && <p className="text-sm text-muted-foreground">No print data yet.</p>}
            {routes.map((r) => {
              const fail = r.total ? Math.round((r.failed * 100) / r.total) : 0;
              return (
                <div key={r.route}>
                  <div className="mb-1.5 flex justify-between text-sm"><span>{ROUTE[r.route] ?? r.route}</span><span className="tabular-nums text-muted-foreground">{num(r.total)}</span></div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-success" style={{ width: `${100 - fail}%` }} /></div>
                  <div className="mt-1 text-[11px] text-muted-foreground">{fail}% failed</div>
                </div>
              );
            })}
            {kpi.open_tickets > 0 && (
              <Link href="/console/support" className="flex items-center justify-between rounded-md bg-warning/10 px-3 py-2 text-sm">
                Open support tickets <Badge tone="amber">{kpi.open_tickets}</Badge>
              </Link>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Newest shops" action={<Link href="/console/users" className="text-xs font-medium text-primary">View all →</Link>} />
        <Table head={['Shop', 'Mobile', 'City', 'Joined']} empty={!recentUsers.length}>
          {recentUsers.map((u) => (
            <tr key={u.id} className="cursor-pointer" onClick={() => (location.href = `/console/users/${u.id}`)}>
              <td><div className="font-medium">{u.shop_name || u.name || 'Unnamed'}</div>{u.shop_name && u.name && <div className="text-xs text-muted-foreground">{u.name}</div>}</td>
              <td className="tabular-nums">{u.mobile}</td>
              <td>{u.city || '—'}</td>
              <td className="text-muted-foreground">{u.created_at}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </Layout>
  );
}
