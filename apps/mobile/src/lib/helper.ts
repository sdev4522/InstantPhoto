// LAN client for the Windows Helper (contract documented on the agent board + apps/helper/README.md).
import type { Pairing } from './store';

export const HELPER_PORT = 47821;
const base = (p: Pairing) => `http://${p.host}:${p.port}`;

async function withTimeout<T>(ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try { return await fn(ac.signal); } finally { clearTimeout(t); }
}

export interface HelperStatus { ok: boolean; printer?: string; paper?: string; version?: string }

export async function helperStatus(p: Pairing, ms = 2500): Promise<HelperStatus | null> {
  try {
    return await withTimeout(ms, async (signal) => {
      const r = await fetch(`${base(p)}/status`, { signal, headers: { Authorization: `Bearer ${p.token}` } });
      return r.ok ? ((await r.json()) as HelperStatus) : null;
    });
  } catch { return null; }
}

export async function helperPrint(p: Pairing, job: { job_id: string; png_base64: string; paper: string; copies?: number }) {
  return withTimeout(30000, async (signal) => {
    const r = await fetch(`${base(p)}/print`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.token}` },
      body: JSON.stringify({ copies: 1, ...job }),
    });
    if (!r.ok) throw new Error(`helper ${r.status}`);
    return (await r.json()) as { job_id: string; status: string };
  });
}

/** Poll until done/failed (max ~90 s). */
export async function helperWait(p: Pairing, jobId: string, onStatus: (s: string) => void) {
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    try {
      const r = await withTimeout(3000, (signal) =>
        fetch(`${base(p)}/jobs/${encodeURIComponent(jobId)}`, { signal, headers: { Authorization: `Bearer ${p.token}` } }),
      );
      if (!r.ok) continue;
      const j = (await r.json()) as { status: string; error?: string };
      onStatus(j.status);
      if (j.status === 'done') return;
      if (j.status === 'failed') throw new Error(j.error || 'printer error');
    } catch (e) {
      if (e instanceof Error && e.message !== 'Aborted' && !e.message.includes('Network')) throw e;
    }
  }
  throw new Error('timeout');
}

/** turantphoto://pair?host=1.2.3.4&port=47821&token=abc */
export function parsePairQr(data: string): Pairing | null {
  const m = data.match(/^turantphoto:\/\/pair\?(.+)$/);
  if (!m) return null;
  const q = Object.fromEntries(m[1].split('&').map((kv) => kv.split('=').map(decodeURIComponent)));
  if (!q.host || !q.token) return null;
  return { host: q.host, port: Number(q.port) || HELPER_PORT, token: q.token };
}
