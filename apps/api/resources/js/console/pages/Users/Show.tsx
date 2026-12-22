import { router, useForm, usePage } from '@inertiajs/react';
import { Ban, CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { Layout } from '@/components/layout';
import { Badge, Button, Card, CardHeader, Confirm, Input, Label, Select, statusTone, Table } from '@/components/ui';
import { date, inr, type Shared } from '@/lib/utils';

type Props = {
  user: { id: number; name: string | null; shop_name: string | null; email: string | null; mobile: string; city: string | null; state: string | null; language: string; referral_code: string; status: string; plan: string; plan_ends_at: string | null; quota: number; created_at: string };
  devices: { platform: string; app_version: string | null; updated_at: string }[];
  printers: { profile_id: string; route: string; printer_model: string | null; paper: string | null; scale_correction: number | null; helper_version: string | null; ok_jobs: number; failed_jobs: number; last_error: string | null; updated_at: string }[];
  jobs: { id: number; count: number; sheets: number; paper: string; status: string; kind: string; route: string | null; printer_model: string | null; error: string | null; debited: boolean; created_at: string }[];
  ledger: { id: number; type: string; sheets_delta: number; balance_after: number; reference: string | null; created_at: string }[];
  payments: { id: number; amount: string; method: string; plan: string | null; status: string; invoice_no: string | null; created_at: string }[];
  tickets: { id: number; message: string; status: string; reply: string | null; created_at: string }[];
};

export default function UserShow({ user, devices, printers, jobs, ledger, payments, tickets }: Props) {
  const { admin } = usePage<Shared>().props;
  const quota = useForm({ sheets: 20, note: '' });
  const plan = useForm({ plan: user.plan, days: 30 });
  const blocked = user.status === 'blocked';
  const [ask, setAsk] = useState(false);

  return (
    <Layout title={user.shop_name || user.name || 'Unnamed shop'} subtitle={`+91 ${user.mobile} · ${[user.city, user.state].filter(Boolean).join(', ') || 'no city'} · joined ${date(user.created_at)}`}
      back={{ href: '/console/users', label: 'Shops' }}>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5">
          <div className="flex items-center justify-between"><span className="text-xs text-muted-foreground">Plan</span><Badge tone={user.plan === 'free' ? 'neutral' : 'rose'}>{user.plan.toUpperCase()}</Badge></div>
          <div className="mt-3 text-3xl font-semibold tabular-nums">{user.plan === 'free' ? user.quota : '∞'}<span className="ml-1 text-sm font-normal text-muted-foreground">sheets left</span></div>
          {user.plan_ends_at && <p className="mt-1 text-xs text-muted-foreground">Renews / ends {user.plan_ends_at}</p>}
          <dl className="mt-4 grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Status</dt><dd><Badge tone={statusTone(user.status)}>{user.status}</Badge></dd>
            <dt className="text-muted-foreground">Email</dt><dd className="truncate">{user.email || '—'}</dd>
            <dt className="text-muted-foreground">Referral code</dt><dd className="font-mono">{user.referral_code}</dd>
            <dt className="text-muted-foreground">Language</dt><dd>{user.language === 'hi' ? 'Hindi' : 'English'}</dd>
            <dt className="text-muted-foreground">Phones</dt><dd>{devices.map((d) => `${d.platform} ${d.app_version ?? ''}`).join(', ') || '—'}</dd>
          </dl>
          <Button variant={blocked ? 'outline' : 'danger'} size="sm" className="mt-5 w-full"
            onClick={() => setAsk(true)}>
            {blocked ? <><CheckCircle2 /> Unblock</> : <><Ban /> Block shop</>}
          </Button>
        </Card>

        <Card>
          <CardHeader title="Add or remove sheets" description="Goodwill credit, refunds for failed prints" />
          <form className="space-y-3 p-5" onSubmit={(e) => { e.preventDefault(); quota.post(`/console/users/${user.id}/quota`, { preserveScroll: true, onSuccess: () => quota.reset('note') }); }}>
            <div className="flex gap-2">{[5, 20, 50].map((n) => <Button key={n} type="button" variant={quota.data.sheets === n ? 'soft' : 'outline'} size="sm" onClick={() => quota.setData('sheets', n)}>+{n}</Button>)}</div>
            <div><Label error={quota.errors.sheets} hint="negative to remove">Sheets</Label><Input type="number" value={quota.data.sheets} onChange={(e) => quota.setData('sheets', Number(e.target.value))} /></div>
            <div><Label>Note</Label><Input placeholder="e.g. paper jam refund" value={quota.data.note} onChange={(e) => quota.setData('note', e.target.value)} /></div>
            <Button className="w-full" disabled={quota.processing}>Apply</Button>
          </form>
        </Card>

        <Card>
          <CardHeader title="Change plan" description={admin?.role === 'super_admin' ? 'Manual grant, e.g. cash / UPI paid offline' : 'Super admin only'} />
          <form className="space-y-3 p-5" onSubmit={(e) => { e.preventDefault(); plan.post(`/console/users/${user.id}/plan`, { preserveScroll: true }); }}>
            <div><Label>Plan</Label><Select value={plan.data.plan} onChange={(e) => plan.setData('plan', e.target.value)}><option value="free">Free</option><option value="basic">Basic</option><option value="pro">Pro</option></Select></div>
            <div><Label error={plan.errors.days}>Days</Label><Input type="number" value={plan.data.days} disabled={plan.data.plan === 'free'} onChange={(e) => plan.setData('days', Number(e.target.value))} /></div>
            <Button className="w-full" disabled={plan.processing || admin?.role !== 'super_admin'}>Save plan</Button>
          </form>
        </Card>
      </div>

      <Card>
        <CardHeader title="Printers at this shop" description="Reported by the app: route, calibration, Helper version, success" />
        <Table head={['Printer', 'Route', 'Paper', 'Scale', 'Helper', 'OK / failed', 'Last error', 'Seen']} empty={!printers.length}>
          {printers.map((p) => (
            <tr key={p.profile_id}>
              <td className="font-medium">{p.printer_model ?? '—'}</td><td>{p.route}</td><td>{p.paper ?? '—'}</td>
              <td className="num">{p.scale_correction ? `${(p.scale_correction * 100).toFixed(1)}%` : '—'}</td>
              <td className="font-mono text-xs">{p.helper_version ?? '—'}</td>
              <td className="num">{p.ok_jobs} / <span className={p.failed_jobs ? 'text-danger' : ''}>{p.failed_jobs}</span></td>
              <td className="font-mono text-[11px] text-muted-foreground">{p.last_error ?? '—'}</td>
              <td className="text-muted-foreground">{date(p.updated_at)}</td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card>
        <CardHeader title="Recent prints" description="Billing is decided on the server: tests and reprints within the free window are not charged" />
        <Table head={['When', 'Photos', 'Sheets', 'Paper', 'Kind', 'Route', 'Printer', 'Status', 'Charged']} empty={!jobs.length}>
          {jobs.map((j) => (
            <tr key={j.id}>
              <td className="whitespace-nowrap text-muted-foreground">{date(j.created_at)}</td>
              <td className="tabular-nums">{j.count}</td><td className="tabular-nums">{j.sheets}</td><td>{j.paper}</td>
              <td>{j.kind}</td><td>{j.route ?? '—'}</td><td className="max-w-40 truncate">{j.printer_model ?? '—'}</td>
              <td><Badge tone={statusTone(j.status)}>{j.status}</Badge>{j.error && <div className="mt-0.5 text-[11px] text-muted-foreground">{j.error}</div>}</td>
              <td>{j.debited ? 'Yes' : <span className="text-muted-foreground">No</span>}</td>
            </tr>
          ))}
        </Table>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Quota ledger" />
          <Table head={['When', 'Type', 'Δ', 'Balance']} empty={!ledger.length}>
            {ledger.map((l) => (
              <tr key={l.id}>
                <td className="whitespace-nowrap text-muted-foreground">{date(l.created_at)}</td>
                <td>{l.type}<div className="max-w-52 truncate text-[11px] text-muted-foreground">{l.reference}</div></td>
                <td className={l.sheets_delta > 0 ? 'text-success tabular-nums' : 'tabular-nums'}>{l.sheets_delta > 0 ? '+' : ''}{l.sheets_delta}</td>
                <td className="tabular-nums">{l.balance_after}</td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card>
          <CardHeader title="Payments & tickets" />
          <Table head={['When', 'What', 'Status']} empty={!payments.length && !tickets.length}>
            {payments.map((p) => (
              <tr key={`p${p.id}`}><td className="text-muted-foreground">{date(p.created_at)}</td><td>{inr(p.amount)} · {p.plan ?? ''} · {p.method}</td><td><Badge tone={statusTone(p.status)}>{p.status}</Badge></td></tr>
            ))}
            {tickets.map((t) => (
              <tr key={`t${t.id}`}><td className="text-muted-foreground">{date(t.created_at)}</td><td className="max-w-72 truncate">#{t.id} {t.message}</td><td><Badge tone={statusTone(t.status)}>{t.status}</Badge></td></tr>
            ))}
          </Table>
        </Card>
      </div>
      <Confirm open={ask} onClose={() => setAsk(false)} danger={!blocked} confirmLabel={blocked ? 'Unblock' : 'Block shop'}
        title={blocked ? 'Unblock this shop?' : 'Block this shop?'} body={blocked ? 'They can sign in again.' : 'They are logged out on every phone immediately and cannot sign in.'}
        onConfirm={() => router.post(`/console/users/${user.id}/block`, {}, { preserveScroll: true })} />
    </Layout>
  );
}
