import { router, useForm, usePage } from '@inertiajs/react';
import { KeyRound, Trash2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Layout } from '@/components/layout';
import { Badge, Button, Card, CardHeader, Confirm, Input, Label, Modal, Select, Table } from '@/components/ui';
import { date, type Shared } from '@/lib/utils';

type A = { id: number; name: string; email: string; role: 'super_admin' | 'support'; last_login_at: string | null; created_at: string };

function Reset({ admin, onClose }: { admin: A; onClose: () => void }) {
  const f = useForm({ role: admin.role as string, password: '' });
  return (
    <form onSubmit={(e) => { e.preventDefault(); f.post(`/console/team/${admin.id}`, { preserveScroll: true, onSuccess: onClose }); }}>
      <div className="space-y-4 p-5">
        <h3 className="font-semibold">Edit {admin.name}</h3>
        <div><Label>Role</Label><Select value={f.data.role} onChange={(e) => f.setData('role', e.target.value)}><option value="super_admin">Super admin</option><option value="support">Support</option></Select></div>
        <div><Label hint="leave empty to keep" error={f.errors.password}>New password</Label><Input type="password" autoComplete="new-password" value={f.data.password} onChange={(e) => f.setData('password', e.target.value)} /></div>
      </div>
      <div className="flex justify-end gap-2 border-t bg-muted/40 px-5 py-3"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={f.processing}>Save</Button></div>
    </form>
  );
}

export default function Team({ admins }: { admins: A[] }) {
  const me = usePage<Shared>().props.admin;
  const f = useForm({ name: '', email: '', role: 'support', password: '' });
  const [edit, setEdit] = useState<A | null>(null);
  const [del, setDel] = useState<A | null>(null);
  return (
    <Layout title="Team" subtitle="Who can sign in to the Console">
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={`${admins.length} members`} description="Support: shops + tickets only. Super admin: everything incl. money and config." />
          <Table head={['Member', 'Role', 'Last sign-in', '']}>
            {admins.map((a) => (
              <tr key={a.id}>
                <td><div className="font-medium">{a.name}{a.email === me?.email && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}</div><div className="text-xs text-muted-foreground">{a.email}</div></td>
                <td><Badge tone={a.role === 'super_admin' ? 'rose' : 'blue'}>{a.role === 'super_admin' ? 'Super admin' : 'Support'}</Badge></td>
                <td className="text-muted-foreground">{a.last_login_at ? date(a.last_login_at) : 'Never'}</td>
                <td className="text-right whitespace-nowrap">
                  <Button variant="ghost" size="sm" onClick={() => setEdit(a)}><KeyRound /> Edit</Button>
                  {a.email !== me?.email && <Button variant="ghost" size="sm" className="text-danger" onClick={() => setDel(a)}><Trash2 /></Button>}
                </td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card>
          <CardHeader title="Add member" />
          <form className="space-y-3 p-5" onSubmit={(e) => { e.preventDefault(); f.post('/console/team', { preserveScroll: true, onSuccess: () => f.reset() }); }}>
            <div><Label error={f.errors.name}>Name</Label><Input value={f.data.name} onChange={(e) => f.setData('name', e.target.value)} /></div>
            <div><Label error={f.errors.email}>Email</Label><Input type="email" value={f.data.email} onChange={(e) => f.setData('email', e.target.value)} /></div>
            <div><Label>Role</Label><Select value={f.data.role} onChange={(e) => f.setData('role', e.target.value)}><option value="support">Support</option><option value="super_admin">Super admin</option></Select></div>
            <div><Label hint="10+ chars, letters & numbers" error={f.errors.password}>Password</Label><Input type="password" autoComplete="new-password" value={f.data.password} onChange={(e) => f.setData('password', e.target.value)} /></div>
            <Button className="w-full" disabled={f.processing}><UserPlus /> Add</Button>
          </form>
        </Card>
      </div>
      <Modal open={!!edit} onClose={() => setEdit(null)}>{edit && <Reset admin={edit} onClose={() => setEdit(null)} />}</Modal>
      <Confirm open={!!del} onClose={() => setDel(null)} danger confirmLabel="Remove" title={`Remove ${del?.name}?`} body="They are signed out and can no longer access the Console."
        onConfirm={() => del && router.delete(`/console/team/${del.id}`, { preserveScroll: true })} />
    </Layout>
  );
}
