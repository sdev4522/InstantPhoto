/* shadcn/ui-style primitives (copied pattern, no runtime dependency on a UI kit). */
import { cva, type VariantProps } from 'class-variance-authority';
import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

const button = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-foreground shadow-sm hover:brightness-110',
        outline: 'border bg-card hover:bg-accent',
        ghost: 'hover:bg-accent',
        danger: 'bg-danger text-white hover:brightness-110',
        soft: 'bg-primary/10 text-primary hover:bg-primary/15',
      },
      size: { sm: 'h-8 px-3', md: 'h-9 px-4', lg: 'h-11 px-5 text-base', icon: 'size-9' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof button>>(
  ({ className, variant, size, ...p }, ref) => <button ref={ref} className={cn(button({ variant, size }), className)} {...p} />,
);

export const Card = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn('rounded-lg border bg-card shadow-[0_1px_2px_rgba(0,0,0,0.04)]', className)} {...p} />;
export const CardHeader = ({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode }) => (
  <div className="flex items-start justify-between gap-4 border-b px-5 py-4">
    <div>
      <h3 className="text-sm font-semibold">{title}</h3>
      {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
    </div>
    {action}
  </div>
);

const field = 'h-9 w-full rounded-md border bg-card px-3 text-sm outline-none transition placeholder:text-muted-foreground focus:border-primary focus:ring-4 focus:ring-ring';
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => <input ref={ref} className={cn(field, className)} {...p} />);
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={cn(field, 'h-auto min-h-20 py-2', className)} {...p} />;
export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => <select className={cn(field, 'pr-8', className)} {...p} />;
export const Label = ({ children, hint, error }: { children: ReactNode; hint?: ReactNode; error?: string }) => (
  <div className="mb-1.5 flex items-baseline justify-between gap-2">
    <span className="text-xs font-medium">{children}</span>
    {error ? <span className="text-xs text-danger">{error}</span> : hint && <span className="text-xs text-muted-foreground">{hint}</span>}
  </div>
);

const tones = {
  neutral: 'bg-muted text-muted-foreground',
  green: 'bg-success/12 text-success',
  amber: 'bg-warning/15 text-[oklch(0.55_0.14_70)] dark:text-warning',
  red: 'bg-danger/12 text-danger',
  rose: 'bg-primary/10 text-primary',
  blue: 'bg-sky-500/12 text-sky-600 dark:text-sky-400',
};
export const Badge = ({ tone = 'neutral', children }: { tone?: keyof typeof tones; children: ReactNode }) => (
  <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tracking-wide', tones[tone])}>{children}</span>
);

export const statusTone = (s: string): keyof typeof tones =>
  ({ done: 'green', captured: 'green', paid: 'green', deleted: 'neutral', active: 'green', resolved: 'green', rewarded: 'green', first_print: 'blue', failed: 'red', blocked: 'red', open: 'amber', held: 'amber', unknown: 'amber', pending: 'amber', cancelled: 'neutral', closed: 'neutral' } as const)[s] ?? 'neutral';

export const Switch = ({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) => (
  <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
    className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:ring-4 focus-visible:ring-ring', checked ? 'bg-primary' : 'bg-muted-foreground/30')}>
    <span className={cn('absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform', checked && 'translate-x-4')} />
  </button>
);

export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            {head.map((h, i) => <th key={i} className="px-5 py-2.5 font-medium whitespace-nowrap">{h}</th>)}
          </tr>
        </thead>
        <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0 [&>tr:hover]:bg-accent/50 [&_td]:px-5 [&_td]:py-3">{children}</tbody>
      </table>
      {empty && <p className="px-5 py-12 text-center text-sm text-muted-foreground">Nothing here yet.</p>}
    </div>
  );
}
