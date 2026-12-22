import { Head, useForm } from '@inertiajs/react';
import { Button, Input, Label } from '@/components/ui';

export default function Login() {
  const f = useForm({ email: '', password: '', remember: true });
  return (
    <div className="grid min-h-screen place-items-center bg-[radial-gradient(ellipse_at_top,var(--color-primary)/0.08,transparent_60%)] p-4">
      <Head title="Sign in" />
      <form onSubmit={(e) => { e.preventDefault(); f.post('/console/login'); }} className="rise w-full max-w-sm rounded-xl border bg-card p-7 shadow-xl shadow-black/5">
        <div className="mb-6 flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-primary text-lg font-bold text-primary-foreground">T</div>
          <div>
            <h1 className="font-semibold">TurantPhoto Console</h1>
            <p className="text-xs text-muted-foreground">Team access only</p>
          </div>
        </div>
        <div className="space-y-4">
          <div>
            <Label error={f.errors.email}>Email</Label>
            <Input type="email" autoFocus autoComplete="username" value={f.data.email} onChange={(e) => f.setData('email', e.target.value)} />
          </div>
          <div>
            <Label error={f.errors.password}>Password</Label>
            <Input type="password" autoComplete="current-password" value={f.data.password} onChange={(e) => f.setData('password', e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={f.data.remember} onChange={(e) => f.setData('remember', e.target.checked)} className="accent-[var(--primary)]" /> Keep me signed in
          </label>
          <Button className="w-full" size="lg" disabled={f.processing}>{f.processing ? 'Signing in…' : 'Sign in'}</Button>
        </div>
      </form>
    </div>
  );
}
