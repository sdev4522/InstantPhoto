import { useForm } from '@inertiajs/react';
import { Bell } from 'lucide-react';
import { Layout } from '@/components/layout';
import { Badge, Button, Card, CardHeader, Confirm, Input, Label, Select, Textarea } from '@/components/ui';
import { useState } from 'react';
import { num } from '@/lib/utils';

export default function Broadcast({ reachable }: { reachable: number }) {
  const f = useForm({ title: '', body: '', audience: 'all' });
  const [ask, setAsk] = useState(false);
  return (
    <Layout title="Broadcast" subtitle="Push a message to shop phones">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="New message" action={<Badge tone="green">Expo push</Badge>} />
          <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); setAsk(true); }}>
            <div><Label error={f.errors.audience}>Audience</Label><Select value={f.data.audience} onChange={(e) => f.setData('audience', e.target.value)}><option value="all">All shops</option><option value="free">Free plan</option><option value="paid">Paid plans</option></Select></div>
            <div><Label hint={`${f.data.title.length}/60`} error={f.errors.title}>Title</Label><Input maxLength={60} value={f.data.title} onChange={(e) => f.setData('title', e.target.value)} placeholder="नया फीचर: Wi-Fi से सीधा प्रिंट" /></div>
            <div><Label hint={`${f.data.body.length}/240`} error={f.errors.body}>Message</Label><Textarea maxLength={240} value={f.data.body} onChange={(e) => f.setData('body', e.target.value)} /></div>
            <Button className="w-full" disabled={f.processing || !f.data.title || !f.data.body}>Send to {num(reachable)} phones</Button>
          </form>
        </Card>
        <div>
          <p className="mb-3 text-xs font-medium text-muted-foreground">Preview</p>
          <div className="rounded-2xl border bg-card p-4 shadow-lg">
            <div className="flex gap-3">
              <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground"><Bell className="size-4" /></div>
              <div className="min-w-0">
                <div className="flex justify-between text-[11px] text-muted-foreground"><span>TurantPhoto</span><span>now</span></div>
                <div className="truncate text-sm font-semibold">{f.data.title || 'Title'}</div>
                <div className="line-clamp-3 text-sm text-muted-foreground">{f.data.body || 'Message text appears here.'}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <Confirm open={ask} onClose={() => setAsk(false)} confirmLabel="Send" title={`Send to ${f.data.audience === 'all' ? 'all' : f.data.audience} shops?`} body="Push notifications cannot be recalled."
        onConfirm={() => f.post('/console/broadcast', { onSuccess: () => f.reset() })} />
    </Layout>
  );
}
