import { useForm } from '@inertiajs/react';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { Layout } from '@/components/layout';
import { Button, Card, CardHeader, Input, Label, Switch } from '@/components/ui';

type Printer = { ipp_enabled: boolean; ipp_blocked_models: string[]; helper_protocol: number; helper_min_version: string; helper_download_url: string };
type Cfg = { free_sheets: number; price_basic: number; price_pro: number; referral_reward_sheets: number; referral_monthly_cap: number; quota_grace_sheets: number; free_reprint_minutes: number; min_app_version: string; feature_flags: Record<string, boolean>; printer: Printer };

const NUMS: [keyof Cfg, string, string?][] = [
  ['free_sheets', 'Free sheets on signup'], ['quota_grace_sheets', 'Grace sheets', 'prints allowed below 0'],
  ['price_basic', 'Basic ₹ / month'], ['price_pro', 'Pro ₹ / month'],
  ['referral_reward_sheets', 'Referral reward (sheets)'], ['referral_monthly_cap', 'Referral cap / month'],
  ['free_reprint_minutes', 'Free reprint window', 'minutes'],
];

export default function Config({ config }: { config: Cfg }) {
  const f = useForm<Cfg>(config);
  const [model, setModel] = useState('');
  const e = f.errors as Record<string, string>;
  const p = f.data.printer;
  const setP = (patch: Partial<Printer>) => f.setData('printer', { ...p, ...patch });
  const addModel = () => { const m = model.trim(); if (m && !p.ipp_blocked_models.includes(m)) setP({ ipp_blocked_models: [...p.ipp_blocked_models, m] }); setModel(''); };

  return (
    <Layout title="Config" subtitle="Served to apps via /api/config — changes apply on next app launch"
      actions={<Button disabled={f.processing || !f.isDirty} onClick={() => f.post('/console/config', { preserveScroll: true })}>{f.isDirty ? 'Save changes' : 'Saved'}</Button>}>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Pricing & quota" />
          <div className="grid grid-cols-2 gap-4 p-5">
            {NUMS.map(([k, label, hint]) => (
              <div key={k}><Label hint={hint} error={e[k]}>{label}</Label>
                <Input type="number" value={f.data[k] as number} onChange={(ev) => f.setData(k, Number(ev.target.value) as never)} /></div>
            ))}
            <div><Label hint="force update below" error={e.min_app_version}>Min app version</Label>
              <Input value={f.data.min_app_version} onChange={(ev) => f.setData('min_app_version', ev.target.value)} /></div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Feature flags" />
          <ul className="divide-y">
            {Object.entries(f.data.feature_flags).map(([k, v]) => (
              <li key={k} className="flex items-center justify-between px-5 py-3 text-sm">
                <span className="font-mono text-xs">{k}</span>
                <Switch label={k} checked={!!v} onChange={(nv) => f.setData('feature_flags', { ...f.data.feature_flags, [k]: nv })} />
              </li>
            ))}
          </ul>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Printing" description="Wi-Fi direct (IPP) kill switch and PC Helper requirements" />
          <div className="grid gap-6 p-5 lg:grid-cols-2">
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-md border p-3">
                <div><div className="text-sm font-medium">Wi-Fi direct printing</div><div className="text-xs text-muted-foreground">Off → every shop uses the PC Helper</div></div>
                <Switch label="IPP enabled" checked={p.ipp_enabled} onChange={(v) => setP({ ipp_enabled: v })} />
              </div>
              <div>
                <Label hint="matched as substring, case-insensitive">IPP blocked models</Label>
                <div className="flex gap-2">
                  <Input placeholder="e.g. HP Smart Tank 515" value={model} onChange={(ev) => setModel(ev.target.value)} onKeyDown={(ev) => { if (ev.key === 'Enter') { ev.preventDefault(); addModel(); } }} />
                  <Button type="button" variant="outline" size="icon" onClick={addModel} aria-label="Add"><Plus /></Button>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {p.ipp_blocked_models.map((m) => (
                    <span key={m} className="inline-flex items-center gap-1 rounded-full bg-muted py-1 pr-1.5 pl-3 text-xs">
                      {m}<button type="button" onClick={() => setP({ ipp_blocked_models: p.ipp_blocked_models.filter((x) => x !== m) })} className="rounded-full p-0.5 hover:bg-background"><X className="size-3" /></button>
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 content-start gap-4">
              <div><Label error={e['printer.helper_protocol']}>Helper protocol</Label><Input type="number" value={p.helper_protocol} onChange={(ev) => setP({ helper_protocol: Number(ev.target.value) })} /></div>
              <div><Label error={e['printer.helper_min_version']}>Helper min version</Label><Input value={p.helper_min_version} onChange={(ev) => setP({ helper_min_version: ev.target.value })} /></div>
              <div className="col-span-2"><Label error={e['printer.helper_download_url']}>Helper download URL</Label><Input placeholder="https://…/TurantPhoto-Helper-setup.exe" value={p.helper_download_url} onChange={(ev) => setP({ helper_download_url: ev.target.value })} /></div>
            </div>
          </div>
        </Card>
      </div>
    </Layout>
  );
}
