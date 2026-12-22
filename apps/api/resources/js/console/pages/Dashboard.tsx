import { Link, router } from '@inertiajs/react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CreditCard, IndianRupee, LifeBuoy, Printer, Store, TrendingUp, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Layout } from '@/components/layout';
import { Badge, Card, CardHeader, Empty, Tabs } from '@/components/ui';
import { cn, inr, num } from '@/lib/utils';

type Pair = { value: number; prev: number };
type Day = { date: string; sheets: number; revenue: number; signups: number; shops: number };
type Props = {
  range: number;
  kpi: { revenue: Pair; sheets: Pair; signups: Pair; active_shops: Pair; mrr: number; paying: number; users: number; conversion_pct: number; churn_pct: number };
  series: Day[];
  planMix: { plan: string; n: number }[];
  routes: { route: string; total: number; failed: number }[];
  topShops: { id: number; name: string; city: string | null; sheets: number; jobs: number }[];
  errors: { error: string; n: number }[];
  attention: { open_tickets: number; failed_today: number; pending_payments: number };
  activity: { id: number; admin: string; action: string; subject: string | null; at: string }[];
};

const ROUTE: Record<string, string> = { ipp: 'Wi-Fi direct', helper: 'PC Helper', system: 'Android print', gallery: 'Gallery' };
const PLAN_COLORS = ['var(--muted-foreground)', 'oklch(0.7 0.15 230)', 'var(--primary)'];
const tip = { contentStyle: { background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, fontSize: 12, boxShadow: '0 8px 24px -12px rgb(0 0 0 / .25)' }, cursor: { stroke: 'var(--border)' } };
const day = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

function Delta({ value: v, prev }: Pair) {
  if (!prev && !v) return <span className="text-muted-foreground">—</span>;
  if (!prev) return <span className="text-success">new</span>;
  const pct = Math.round(((v - prev) / prev) * 100);
  const up = pct >= 0;
  return (
    <span className={cn('inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold', up ? 'bg-success/12 text-success' : 'bg-danger/12 text-danger')}>
      {up ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}{Math.abs(pct)}%
    </span>
  );
}

function Kpi({ label, icon: Icon, pair, format, data, k }: { label: string; icon: typeof Store; pair: Pair; format: (n: number) => string; data: Day[]; k: keyof Day }) {
  return (
    <Card className="relative overflow-hidden p-4">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><Icon className="size-3.5" />{label}</span>
        <Delta {...pair} />
      </div>
      <div className="num mt-2 text-[28px] leading-none font-semibold">{format(pair.value)}</div>
      <div className="mt-1 text-[11px] text-muted-foreground">vs {format(pair.prev)} previous period</div>
      <div className="-mx-4 -mb-4 mt-3 h-12">
        <ResponsiveContainer>
          <AreaChart data={data} margin={{ top: 2, bottom: 0, left: 0, right: 0 }}>
            <defs><linearGradient id={`s-${k}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--primary)" stopOpacity={0.22} /><stop offset="1" stopColor="var(--primary)" stopOpacity={0} /></linearGradient></defs>
            <Area type="monotone" dataKey={k} stroke="var(--primary)" strokeWidth={1.5} fill={`url(#s-${k})`} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

const METRICS = [
  { value: 'sheets', label: 'Sheets' },
  { value: 'revenue', label: 'Revenue' },
  { value: 'signups', label: 'Signups' },
  { value: 'shops', label: 'Active shops' },
] as const;

export default function Dashboard(p: Props) {
  const [metric, setMetric] = useState<(typeof METRICS)[number]['value']>('sheets');
  const fmt = metric === 'revenue' ? inr : num;
  const total = p.series.reduce((a, d) => a + d[metric], 0);
  const planTotal = p.planMix.reduce((a, x) => a + x.n, 0) || 1;
  const attention = [
    { n: p.attention.open_tickets, label: 'open support tickets', href: '/console/support', icon: LifeBuoy },
    { n: p.attention.failed_today, label: 'failed prints today', href: '/console/prints?status=failed', icon: AlertTriangle },
    { n: p.attention.pending_payments, label: 'payments stuck in pending (24h)', href: '/console/payments?status=pending', icon: CreditCard },
  ].filter((a) => a.n > 0);

  return (
    <Layout title="Overview" subtitle={`Last ${p.range} days, compared with the ${p.range} days before`}
      actions={<Tabs value={p.range} onChange={(v) => router.get('/console/dashboard', { range: v }, { preserveScroll: true, preserveState: true })}
        options={[{ value: 7, label: '7D' }, { value: 30, label: '30D' }, { value: 90, label: '90D' }]} />}>

      {attention.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {attention.map((a) => (
            <Link key={a.href} href={a.href} className="flex items-center gap-2 rounded-full border border-warning/30 bg-warning/10 px-3 py-1.5 text-xs font-medium hover:bg-warning/15">
              <a.icon className="size-3.5 text-[oklch(0.6_0.15_70)]" /><span className="num">{a.n}</span> {a.label}
            </Link>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Revenue" icon={IndianRupee} pair={p.kpi.revenue} format={inr} data={p.series} k="revenue" />
        <Kpi label="Sheets printed" icon={Printer} pair={p.kpi.sheets} format={num} data={p.series} k="sheets" />
        <Kpi label="Active shops" icon={Store} pair={p.kpi.active_shops} format={num} data={p.series} k="shops" />
        <Kpi label="New shops" icon={UserPlus} pair={p.kpi.signups} format={num} data={p.series} k="signups" />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title={<span className="flex items-baseline gap-2">{METRICS.find((m) => m.value === metric)!.label}<span className="num text-lg">{fmt(total)}</span></span>}
            description="Daily, selected period"
            action={<Tabs value={metric} onChange={setMetric} options={METRICS.map((m) => ({ value: m.value, label: m.label }))} />} />
          <div className="h-72 p-3 pr-5">
            <ResponsiveContainer>
              <AreaChart data={p.series} margin={{ left: -12, top: 8 }}>
                <defs><linearGradient id="main" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--primary)" stopOpacity={0.28} /><stop offset="1" stopColor="var(--primary)" stopOpacity={0} /></linearGradient></defs>
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
                <XAxis dataKey="date" tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" tickFormatter={day} minTickGap={28} />
                <YAxis tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" allowDecimals={false} tickFormatter={(v: number) => (metric === 'revenue' ? `₹${v >= 1000 ? Math.round(v / 1000) + 'k' : v}` : String(v))} />
                <Tooltip {...tip} labelFormatter={(d) => day(String(d))} formatter={(v) => [fmt(Number(v)), METRICS.find((m) => m.value === metric)!.label]} />
                <Area type="monotone" dataKey={metric} stroke="var(--primary)" strokeWidth={2.25} fill="url(#main)" activeDot={{ r: 4, strokeWidth: 0 }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeader title="Subscriptions" description={`MRR ${inr(p.kpi.mrr)} · ${num(p.kpi.paying)} paying`} />
          <div className="flex items-center gap-4 p-5">
            <div className="relative size-36 shrink-0">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={p.planMix} dataKey="n" nameKey="plan" innerRadius="70%" outerRadius="100%" paddingAngle={2} stroke="none" isAnimationActive={false}>
                    {p.planMix.map((_, i) => <Cell key={i} fill={PLAN_COLORS[i]} />)}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 grid place-items-center text-center">
                <div><div className="num text-xl font-semibold">{p.kpi.conversion_pct}%</div><div className="text-[10px] text-muted-foreground">free → paid</div></div>
              </div>
            </div>
            <ul className="flex-1 space-y-2.5 text-sm">
              {p.planMix.map((x, i) => (
                <li key={x.plan} className="flex items-center gap-2">
                  <span className="size-2.5 rounded-full" style={{ background: PLAN_COLORS[i] }} />
                  <span className="flex-1">{x.plan}</span>
                  <span className="num font-medium">{num(x.n)}</span>
                  <span className="num w-10 text-right text-xs text-muted-foreground">{Math.round((x.n * 100) / planTotal)}%</span>
                </li>
              ))}
              <li className="flex items-center justify-between border-t pt-2.5 text-xs text-muted-foreground">
                <span>Churn this period</span><span className={cn('num font-medium', p.kpi.churn_pct > 10 && 'text-danger')}>{p.kpi.churn_pct}%</span>
              </li>
            </ul>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Top shops" description="By sheets printed" action={<Link href="/console/users?sort=prints" className="text-xs font-medium text-primary">All →</Link>} />
          {p.topShops.length === 0 ? <Empty icon={<TrendingUp />} title="No prints yet" /> : (
            <ul className="divide-y">
              {p.topShops.map((s, i) => {
                const max = p.topShops[0].sheets || 1;
                return (
                  <li key={s.id}>
                    <Link href={`/console/users/${s.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-accent/50">
                      <span className="num w-4 text-xs text-muted-foreground">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{s.name}</div>
                        <div className="mt-1 h-1 rounded-full bg-muted"><div className="h-full rounded-full bg-primary/70" style={{ width: `${(s.sheets * 100) / max}%` }} /></div>
                      </div>
                      <span className="num text-sm font-medium">{num(s.sheets)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Print reliability" description="Success rate by route" action={<Link href="/console/printers" className="text-xs font-medium text-primary">Printers →</Link>} />
          <div className="space-y-4 p-5">
            {p.routes.length === 0 && <Empty icon={<Printer />} title="No print data yet" />}
            {p.routes.map((r) => {
              const ok = r.total ? Math.round(((r.total - r.failed) * 100) / r.total) : 100;
              return (
                <div key={r.route}>
                  <div className="mb-1.5 flex items-baseline justify-between text-sm">
                    <span>{ROUTE[r.route] ?? r.route}</span>
                    <span><span className={cn('num font-semibold', ok < 85 ? 'text-danger' : ok < 95 ? 'text-[oklch(0.6_0.15_70)]' : 'text-success')}>{ok}%</span> <span className="num text-xs text-muted-foreground">of {num(r.total)}</span></span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-danger/15"><div className="h-full rounded-full bg-success" style={{ width: `${ok}%` }} /></div>
                </div>
              );
            })}
            {p.errors.length > 0 && (
              <div className="h-28 pt-2">
                <ResponsiveContainer>
                  <BarChart data={p.errors} layout="vertical" margin={{ left: 0, right: 8 }}>
                    <XAxis type="number" hide /><YAxis type="category" dataKey="error" width={108} tickLine={false} axisLine={false} fontSize={10} stroke="var(--muted-foreground)" />
                    <Tooltip {...tip} cursor={{ fill: 'var(--accent)' }} />
                    <Bar dataKey="n" fill="var(--danger)" radius={[0, 4, 4, 0]} barSize={10} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Team activity" action={<Link href="/console/activity" className="text-xs font-medium text-primary">Log →</Link>} />
          {p.activity.length === 0 ? <Empty title="No admin actions yet" hint="Quota changes, plan grants, blocks and config edits appear here." /> : (
            <ol className="relative space-y-4 p-5 before:absolute before:top-6 before:bottom-6 before:left-[27px] before:w-px before:bg-border">
              {p.activity.map((a) => (
                <li key={a.id} className="relative flex gap-3 pl-1">
                  <span className="relative z-10 mt-1 size-3 shrink-0 rounded-full border-2 border-card bg-primary/70" />
                  <div className="min-w-0 text-sm">
                    <span className="font-medium">{a.admin}</span> <span className="text-muted-foreground">{a.action.replace('.', ' · ')}</span>
                    {a.subject && <Badge>{a.subject}</Badge>}
                    <div className="text-[11px] text-muted-foreground">{a.at}</div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>

      <p className="text-center text-[11px] text-muted-foreground">{num(p.kpi.users)} shops registered · data refreshes on every visit</p>
    </Layout>
  );
}
