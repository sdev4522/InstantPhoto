// Shop-side numbers for the home "business" card. Customers = new prints only (not reprints/tests).
import type { PrintJob } from './store';

const dayKey = (t: number) => new Date(t).toDateString();
const isCustomer = (j: PrintJob) => j.status === 'done' && (j.kind ?? 'new') === 'new';

export function businessStats(jobs: PrintJob[], rate: number) {
  const now = Date.now();
  const today = dayKey(now);
  const yest = dayKey(now - 864e5);
  const days: { label: string; customers: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now - i * 864e5);
    days.push({ label: d.toLocaleDateString('en-IN', { weekday: 'narrow' }), customers: 0 });
  }
  const idx = new Map(days.map((_, i) => [dayKey(now - (6 - i) * 864e5), i]));
  let customers = 0, yCustomers = 0, sheets = 0, msSum = 0, msN = 0;
  for (const j of jobs) {
    if (j.status !== 'done' || j.kind === 'test') continue;
    const k = dayKey(j.at);
    if (k === today) sheets += j.sheets;
    if (!isCustomer(j)) continue;
    const i = idx.get(k);
    if (i !== undefined) days[i].customers++;
    if (k === today) { customers++; if (j.ms && j.ms < 15 * 60e3) { msSum += j.ms; msN++; } }
    if (k === yest) yCustomers++;
  }
  return {
    customers, sheets, earnings: customers * rate,
    avgSec: msN ? Math.round(msSum / msN / 1000) : null,
    delta: yCustomers ? Math.round(((customers - yCustomers) / yCustomers) * 100) : null,
    week: days,
  };
}

export function greeting(lang: 'hi' | 'en', h = new Date().getHours()) {
  if (lang === 'hi') return h < 12 ? 'सुप्रभात' : h < 17 ? 'नमस्ते' : 'शुभ संध्या';
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
