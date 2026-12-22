import { Head, Link, router, usePage } from '@inertiajs/react';
import {
  Activity, BarChart3, ChevronRight, CreditCard, Gift, LifeBuoy, LogOut, Megaphone, Menu, Moon, Printer, ScrollText, Search, Settings2, ShieldCheck, Store, Sun, X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Kbd, Modal } from '@/components/ui';
import { cn, type Shared } from '@/lib/utils';

type NavItem = { href: string; label: string; icon: typeof BarChart3; admin?: boolean };
const NAV: { title: string; items: NavItem[] }[] = [
  { title: '', items: [{ href: '/console/dashboard', label: 'Overview', icon: BarChart3, admin: true }] },
  { title: 'Business', items: [
    { href: '/console/users', label: 'Shops', icon: Store },
    { href: '/console/payments', label: 'Payments', icon: CreditCard, admin: true },
    { href: '/console/referrals', label: 'Referrals', icon: Gift, admin: true },
  ] },
  { title: 'Operations', items: [
    { href: '/console/prints', label: 'Prints', icon: ScrollText, admin: true },
    { href: '/console/printers', label: 'Printers', icon: Printer, admin: true },
    { href: '/console/support', label: 'Support', icon: LifeBuoy },
    { href: '/console/broadcast', label: 'Broadcast', icon: Megaphone, admin: true },
  ] },
  { title: 'Settings', items: [
    { href: '/console/config', label: 'App config', icon: Settings2, admin: true },
    { href: '/console/team', label: 'Team', icon: ShieldCheck, admin: true },
    { href: '/console/activity', label: 'Activity log', icon: Activity, admin: true },
  ] },
];

type Hit = { id: number; name: string | null; shop_name: string | null; mobile: string; city: string | null };

function Palette({ open, onClose, items }: { open: boolean; onClose: () => void; items: NavItem[] }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { if (open) setTimeout(() => { setQ(''); setHits([]); setI(0); input.current?.focus(); }, 0); }, [open]);
  useEffect(() => {
    if (q.trim().length < 2) { const t = setTimeout(() => setHits([]), 0); return () => clearTimeout(t); }
    const ctl = new AbortController();
    const t = setTimeout(() => fetch(`/console/search?q=${encodeURIComponent(q)}`, { signal: ctl.signal, headers: { Accept: 'application/json' } })
      .then((r) => r.json()).then(setHits).catch(() => {}), 160);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);

  const pages = items.filter((n) => n.label.toLowerCase().includes(q.toLowerCase()));
  const rows = [
    ...pages.map((n) => ({ key: n.href, label: n.label, sub: 'Page', icon: n.icon, go: n.href })),
    ...hits.map((h) => ({ key: `u${h.id}`, label: h.shop_name || h.name || h.mobile, sub: `+91 ${h.mobile}${h.city ? ' · ' + h.city : ''}`, icon: Store, go: `/console/users/${h.id}` })),
  ];
  const go = (href: string) => { onClose(); router.visit(href); };

  return (
    <Modal open={open} onClose={onClose} className="max-w-lg overflow-hidden">
      <div className="flex items-center gap-3 border-b px-4">
        <Search className="size-4 text-muted-foreground" />
        <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setI(0); }} placeholder="Search shops by name, mobile, code… or jump to a page"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(x + 1, rows.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(x - 1, 0)); }
            if (e.key === 'Enter' && rows[i]) go(rows[i].go);
          }}
          className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
        <Kbd>Esc</Kbd>
      </div>
      <ul className="max-h-80 overflow-y-auto p-1.5">
        {rows.length === 0 && <li className="px-3 py-8 text-center text-sm text-muted-foreground">{q.length < 2 ? 'Type at least 2 characters to search shops' : 'No matches'}</li>}
        {rows.map((r, k) => (
          <li key={r.key}>
            <button onMouseEnter={() => setI(k)} onClick={() => go(r.go)}
              className={cn('flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm', k === i && 'bg-accent')}>
              <r.icon className="size-4 text-muted-foreground" />
              <span className="flex-1 truncate">{r.label}</span>
              <span className="truncate text-xs text-muted-foreground">{r.sub}</span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

export function Layout({ title, subtitle, actions, back, children }: { title: string; subtitle?: ReactNode; actions?: ReactNode; back?: { href: string; label: string }; children: ReactNode }) {
  const { props, url } = usePage<Shared>();
  const [open, setOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null);
  const flash = props.flash?.ok || props.flash?.error;

  useEffect(() => {
    if (!flash) return;
    const show = setTimeout(() => setToast({ text: flash, error: !!props.flash?.error }), 0);
    const hide = setTimeout(() => setToast(null), 3500);
    return () => { clearTimeout(show); clearTimeout(hide); };
  }, [flash, props.flash?.error]);

  const onKey = useCallback((e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); }
  }, []);
  useEffect(() => { addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey); }, [onKey]);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    try { localStorage.theme = next ? 'dark' : 'light'; } catch { /* private mode */ }
  };
  const isAdmin = props.admin?.role === 'super_admin';
  const groups = useMemo(() => NAV.map((g) => ({ ...g, items: g.items.filter((n) => !n.admin || isAdmin) })).filter((g) => g.items.length), [isAdmin]);
  const flat = groups.flatMap((g) => g.items);
  const initials = (props.admin?.name ?? '?').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  const sidebar = (
    <nav className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-5 pt-5 pb-4">
        <div className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-primary to-[oklch(0.5_0.2_10)] text-sm font-bold text-primary-foreground shadow-md shadow-primary/30">T</div>
        <div className="leading-tight">
          <div className="text-sm font-semibold tracking-tight">TurantPhoto</div>
          <div className="text-[11px] text-muted-foreground">Console</div>
        </div>
      </div>
      <button onClick={() => setPalette(true)} className="mx-3 mb-3 flex items-center gap-2 rounded-lg border bg-background/60 px-3 py-2 text-xs text-muted-foreground hover:border-primary/40">
        <Search className="size-3.5" /> <span className="flex-1 text-left">Search…</span> <Kbd>⌘K</Kbd>
      </button>
      <div className="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {groups.map((g) => (
          <div key={g.title || 'top'}>
            {g.title && <div className="mb-1.5 px-3 text-[10px] font-semibold tracking-[0.08em] text-muted-foreground/80 uppercase">{g.title}</div>}
            {g.items.map(({ href, label, icon: Icon }) => {
              const active = url === href || url.startsWith(href + '/') || url.startsWith(href + '?');
              return (
                <Link key={href} href={href} onClick={() => setOpen(false)} prefetch
                  className={cn('group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors', active ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground')}>
                  {active && <span className="absolute top-1.5 bottom-1.5 -left-3 w-[3px] rounded-r bg-primary" />}
                  <Icon className="size-4" /> {label}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
      <div className="border-t p-3">
        <div className="flex items-center gap-3 rounded-lg px-2 py-1.5">
          <div className="grid size-8 place-items-center rounded-full bg-muted text-xs font-semibold">{initials}</div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{props.admin?.name}</div>
            <div className="truncate text-[11px] text-muted-foreground">{isAdmin ? 'Super admin' : 'Support'}</div>
          </div>
          <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Toggle theme">{dark ? <Sun /> : <Moon />}</Button>
          <Button variant="ghost" size="icon" onClick={() => router.post('/console/logout')} aria-label="Log out"><LogOut /></Button>
        </div>
      </div>
    </nav>
  );

  return (
    <div className="console-bg min-h-full">
      <Head title={title} />
      <aside className="fixed inset-y-0 left-0 hidden w-64 border-r bg-card/70 backdrop-blur-xl lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="rise absolute inset-y-0 left-0 w-72 bg-card shadow-xl">{sidebar}</aside>
        </div>
      )}
      <main className="lg:pl-64">
        <header className="sticky top-0 z-30 border-b bg-background/70 backdrop-blur-xl">
          <div className="mx-auto flex max-w-[1400px] items-center gap-3 px-4 py-3 lg:px-8">
            <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)} aria-label="Menu"><Menu /></Button>
            <div className="min-w-0 flex-1">
              {back && (
                <Link href={back.href} className="mb-0.5 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                  {back.label} <ChevronRight className="size-3" />
                </Link>
              )}
              <h1 className="truncate text-lg font-semibold tracking-tight">{title}</h1>
              {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
            </div>
            <div className="flex items-center gap-2">{actions}</div>
            <Button variant="outline" size="icon" className="lg:hidden" onClick={() => setPalette(true)} aria-label="Search"><Search /></Button>
          </div>
        </header>
        <div className="rise mx-auto max-w-[1400px] space-y-6 p-4 lg:p-8">{children}</div>
      </main>
      <Palette open={palette} onClose={() => setPalette(false)} items={flat} />
      {toast && (
        <div className="pop fixed right-4 bottom-4 z-50 flex max-w-sm items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm shadow-2xl">
          <span className={cn('size-2 shrink-0 rounded-full', toast.error ? 'bg-danger' : 'bg-success')} />
          <span className="flex-1">{toast.text}</span>
          <button onClick={() => setToast(null)} className="text-muted-foreground" aria-label="Dismiss"><X className="size-3.5" /></button>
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
        <Button variant="outline" size="sm" disabled={!prev} onClick={() => prev && router.get(prev, {}, { preserveScroll: true, preserveState: true })}>Previous</Button>
        <Button variant="outline" size="sm" disabled={!next} onClick={() => next && router.get(next, {}, { preserveScroll: true, preserveState: true })}>Next</Button>
      </div>
    </div>
  );
}

export function Stat({ label, value, hint, tone, icon }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'up' | 'down'; icon?: ReactNode }) {
  return (
    <div className="card-glow rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between text-xs text-muted-foreground">{label}{icon && <span className="[&_svg]:size-4">{icon}</span>}</div>
      <div className="num mt-1.5 text-2xl font-semibold">{value}</div>
      {hint && <div className={cn('mt-1 text-xs', tone === 'up' ? 'text-success' : tone === 'down' ? 'text-danger' : 'text-muted-foreground')}>{hint}</div>}
    </div>
  );
}
