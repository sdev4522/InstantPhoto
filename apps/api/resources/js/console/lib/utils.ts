import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
export const inr = (n: number | string) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 });
export const num = (n: number) => n.toLocaleString('en-IN');
export const date = (s?: string | null) => (s ? new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

export type Paginated<T> = { data: T[]; current_page: number; last_page: number; total: number; prev_page_url: string | null; next_page_url: string | null };
export type Admin = { name: string; email: string; role: 'super_admin' | 'support' };
export type Shared = { admin: Admin | null; flash: { ok?: string | null; error?: string | null }; errors: Record<string, string> };
