import { Head, Link, router, usePage } from '@inertiajs/react';
import { BarChart3, CreditCard, Gift, LifeBuoy, LogOut, Megaphone, Menu, Moon, Printer, Settings2, Sun, Users, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui';
import { cn, type Shared } from '@/lib/utils';

const NAV = [
  { href: '/console/dashboard', label: 'Overview', icon: BarChart3, admin: true },
  { href: '/console/users', label: 'Shops', icon: Users },
  { href: '/console/payments', label: 'Payments', icon: CreditCard, admin: true },
  { href: '/console/referrals', label: 'Referrals', icon: Gift, admin: true },
  { href: '/console/printers', label: 'Printers', icon: Printer, admin: true },
  { href: '/console/support', label: 'Support', icon: LifeBuoy },
  { href: '/console/broadcast', label: 'Broadcast', icon: Megaphone, admin: true },
  { href: '/console/config', label: 'Config', icon: Settings2, admin: true },
];

export function Layout({ title, subtitle, actions, children }: { title: string; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const { props, url } = usePage<Shared>();
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [toast, setToast] = useState<string | null>(null);
  const flash = props.flash?.ok || props.flash?.error;

  useEffect(() => {
    if (!flash) return;
    const show = setTimeout(() => setToast(flash), 0);
    const hide = setTimeout(() => setToast(null), 3200);
    return () => { clearTimeout(show); clearTimeout(hide); };
  }, [flash]);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    localStorage.theme = next ? 'dark' : 'light';
  };
  const isAdmin = props.admin?.role === 'super_admin';
  const nav = NAV.filter((n) => !n.admin || isAdmin);

  const sidebar = (
    <nav className="flex h-full flex-col gap-1 p-3">
      <div className="mb-4 flex items-center gap-2.5 px-2 pt-2">
        <div className="grid size-8 place-items-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">T</div>
        <div className="leading-tight">
          <div className="text-sm font-semibold">TurantPhoto</div>
          <div className="text-[11px] text-muted-foreground">Console</div>
        </div>
      </div>
      {nav.map(({ href, label, icon: Icon }) => {
        const active = url.startsWith(href);
        return (
          <Link key={href} href={href} onClick={() => setOpen(false)}
            className={cn('flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors', active ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground')}>
            <Icon className="size-4" /> {label}
          </Link>
        );
      })}
      <div className="mt-auto space-y-1 border-t pt-3">
        <div className="px-3 pb-1">
          <div className="truncate text-sm font-medium">{props.admin?.name}</div>
          <div className="text-[11px] text-muted-foreground">{isAdmin ? 'Super admin' : 'Support'}</div>
        </div>
        <button onClick={toggleTheme} className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
          {dark ? <Sun className="size-4" /> : <Moon className="size-4" />} {dark ? 'Light mode' : 'Dark mode'}
        </button>
        <button onClick={() => router.post('/console/logout')} className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
          <LogOut className="size-4" /> Log out
        </button>
      </div>
    </nav>
  );

  return (
    <div className="min-h-full">
      <Head title={title} />
      <aside className="fixed inset-y-0 left-0 hidden w-60 border-r bg-card lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="rise absolute inset-y-0 left-0 w-64 bg-card shadow-xl">{sidebar}</aside>
        </div>
      )}
      <main className="lg:pl-60">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b bg-background/80 px-4 py-3 backdrop-blur lg:px-8">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)} aria-label="Menu"><Menu /></Button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-semibold tracking-tight">{title}</h1>
            {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
          </div>
          {actions}
        </header>
        <div className="rise mx-auto max-w-7xl space-y-6 p-4 lg:p-8">{children}</div>
      </main>
      {toast && (
        <div className="rise fixed right-4 bottom-4 z-50 flex items-center gap-3 rounded-lg border bg-card px-4 py-3 text-sm shadow-lg">
          <span className={cn('size-2 rounded-full', props.flash?.error ? 'bg-danger' : 'bg-success')} />
          {toast}
          <button onClick={() => setToast(null)} className="text-muted-foreground"><X className="size-3.5" /></button>
        </div>
      )}
    </div>
  );
}

export function Pager({ prev, next, page, last, total }: { prev: string | null; next: string | null; page: number; last: number; total: number }) {
  return (
    <div className="flex items-center justify-between border-t px-5 py-3 text-xs text-muted-foreground">
      <span>{total.toLocaleString('en-IN')} total · page {page} of {Math.max(1, last)}</span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={!prev} onClick={() => prev && router.get(prev, {}, { preserveScroll: true })}>Previous</Button>
        <Button variant="outline" size="sm" disabled={!next} onClick={() => next && router.get(next, {}, { preserveScroll: true })}>Next</Button>
      </div>
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'up' | 'down' }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</div>
      {hint && <div className={cn('mt-1 text-xs', tone === 'up' ? 'text-success' : tone === 'down' ? 'text-danger' : 'text-muted-foreground')}>{hint}</div>}
    </div>
  );
}
