import { Link } from '@inertiajs/react';
import { Layout } from '@/components/layout';
import { Badge, Card, CardHeader, Table } from '@/components/ui';
import { date, num } from '@/lib/utils';

type M = { printer_model: string; route: string; shops: number; ok: number; failed: number; scale: number | null; last_seen: string };
const ROUTE: Record<string, string> = { ipp: 'Wi-Fi direct', helper: 'PC Helper', system: 'Android print' };

export default function Printers({ models, errors, blocked }: { models: M[]; errors: { last_error: string; n: number }[]; blocked: string[] }) {
  const isBlocked = (m: string) => blocked.some((b) => b && m.toLowerCase().includes(b.toLowerCase()));
  return (
    <Layout title="Printers" subtitle="Live compatibility matrix from shops (metadata only)">
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Models in the field" description="High failure on Wi-Fi direct? Add the model to the IPP blocklist in Config → it switches to the PC Helper." />
          <Table head={['Model', 'Route', 'Shops', 'Success', 'Avg scale', 'Last seen']} empty={!models.length}>
            {models.map((m) => {
              const total = m.ok + m.failed;
              const rate = total ? Math.round((m.ok * 100) / total) : null;
              return (
                <tr key={m.printer_model + m.route}>
                  <td className="font-medium">{m.printer_model}{m.route === 'ipp' && isBlocked(m.printer_model) && <span className="ml-2"><Badge tone="red">IPP blocked</Badge></span>}</td>
                  <td>{ROUTE[m.route] ?? m.route}</td>
                  <td className="tabular-nums">{num(m.shops)}</td>
                  <td>{rate === null ? '—' : <Badge tone={rate >= 95 ? 'green' : rate >= 80 ? 'amber' : 'red'}>{rate}% of {num(total)}</Badge>}</td>
                  <td className="tabular-nums">{m.scale ? `${(m.scale * 100).toFixed(1)}%` : '—'}</td>
                  <td className="text-muted-foreground">{date(m.last_seen)}</td>
                </tr>
              );
            })}
          </Table>
        </Card>
        <Card>
          <CardHeader title="Top last errors" action={<Link href="/console/config" className="text-xs font-medium text-primary">Blocklist →</Link>} />
          <ul className="divide-y">
            {errors.length === 0 && <li className="p-5 text-sm text-muted-foreground">No errors reported.</li>}
            {errors.map((e) => <li key={e.last_error} className="flex justify-between px-5 py-3 text-sm"><span className="font-mono text-xs">{e.last_error}</span><span className="tabular-nums text-muted-foreground">{e.n}</span></li>)}
          </ul>
        </Card>
      </div>
    </Layout>
  );
}
