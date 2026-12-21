// LAN client for the Windows Helper — contract v2 (apps/helper/README.md, printer-architecture.md §2A/§6/§7).
// Photos never leave the LAN; only the final sheet PDF is sent.
import type { Pairing } from './store';

export const HELPER_PORT = 47821;
const base = (p: Pairing) => `http://${p.host}:${p.port}`;
const auth = (p: Pairing) => ({ Authorization: `Bearer ${p.token}` });

/** Transport problem (safe to retry: jobs are idempotent by job_id). */
export class TransportError extends Error {}
/** Printer-side problem reported by the Helper (never auto-retried: would double-print). */
export class PrinterError extends Error {
  constructor(public code: HelperErrorCode, msg?: string) { super(msg || code); }
}

export type HelperErrorCode =
  | 'PAPER_OUT' | 'JAM' | 'OFFLINE' | 'DOOR_OPEN' | 'PAUSED' | 'NO_INK'
  | 'PRINTER_NOT_FOUND' | 'DRIVER_FAIL' | 'INTERRUPTED' | 'BAD_PDF' | 'UNKNOWN';

export interface HelperPrinter { name: string; is_default?: boolean; status?: string }
export interface HelperStatus { ok: boolean; helper_id?: string; version?: string; printer?: string; printers?: HelperPrinter[] }
export interface HelperJob {
  job_id: string;
  status: 'queued' | 'printing' | 'held' | 'done' | 'failed';
  error_code?: HelperErrorCode;
  message?: string;
  warnings?: ('INK_LOW' | 'PAPER_LOW')[];
}

async function call<T>(ms: number, url: string, init: RequestInit = {}): Promise<{ status: number; body: T }> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { ...init, signal: ac.signal });
    const text = await r.text();
    return { status: r.status, body: (text ? JSON.parse(text) : {}) as T };
  } catch (e) {
    // TIMEOUT = nothing answered (wrong IP / other network / blocked); NETWORK = refused or no route.
    throw new TransportError(ac.signal.aborted ? 'TIMEOUT' : `NETWORK: ${String((e as Error).message || e)}`);
  } finally { clearTimeout(t); }
}

export async function helperStatus(p: Pairing, ms = 2500): Promise<HelperStatus | null> {
  try {
    const r = await call<HelperStatus>(ms, `${base(p)}/status`, { headers: auth(p) });
    return r.status === 200 && r.body.ok ? r.body : null;
  } catch { return null; }
}

export async function helperPrinters(p: Pairing): Promise<HelperPrinter[]> {
  const r = await call<{ printers: HelperPrinter[] }>(4000, `${base(p)}/printers`, { headers: auth(p) });
  if (r.status !== 200) throw new TransportError(`printers ${r.status}`);
  return r.body.printers ?? [];
}

/** Manual pairing: IP + the 6-digit code shown on the PC → long-lived token. */
export async function helperPairCode(host: string, code: string, port = HELPER_PORT): Promise<Pairing> {
  const r = await call<{ token?: string; helper_id?: string }>(4000, `http://${host}:${port}/pair`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }),
  });
  if (r.status === 403) throw new PrinterError('UNKNOWN', 'BAD_CODE');
  if (r.status !== 200 || !r.body.token) throw new TransportError(`HTTP ${r.status}`);
  return { host, port, token: r.body.token, helper_id: r.body.helper_id };
}

export interface SubmitJob {
  job_id: string; // idempotency key: same id → Helper returns the existing job, never prints twice
  pdf_base64: string;
  paper: string;
  copies: number;
  printer_name?: string;
  profile?: { media: string; quality: string; borderless: boolean };
}

/** Submit; Helper must ack within 5 s (spec §6). Duplicate job_id → existing job (200). */
export async function helperSubmit(p: Pairing, job: SubmitJob): Promise<HelperJob> {
  const r = await call<HelperJob & { error_code?: HelperErrorCode }>(5000 + Math.ceil(job.pdf_base64.length / 400000) * 1000, `${base(p)}/jobs`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...auth(p) }, body: JSON.stringify(job),
  });
  if (r.status === 401) throw new TransportError('UNAUTHORIZED');
  if (r.status >= 500 || r.status === 0) throw new TransportError(`helper ${r.status}`);
  if (r.status >= 400) throw new PrinterError(r.body.error_code ?? 'UNKNOWN', r.body.message);
  return r.body;
}

export async function helperJob(p: Pairing, id: string): Promise<HelperJob> {
  const r = await call<HelperJob>(3000, `${base(p)}/jobs/${encodeURIComponent(id)}`, { headers: auth(p) });
  if (r.status !== 200) throw new TransportError(`job ${r.status}`);
  return r.body;
}

/** Operator fixed the printer (paper loaded / jam cleared): continue a held job. */
export async function helperResume(p: Pairing, id: string) {
  await call(4000, `${base(p)}/jobs/${encodeURIComponent(id)}/resume`, { method: 'POST', headers: auth(p) });
}
export async function helperCancel(p: Pairing, id: string) {
  await call(4000, `${base(p)}/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST', headers: auth(p) });
}

/**
 * Poll until done / failed / held (max ~3 min). Short network blips are tolerated;
 * printer errors become PrinterError, a long silence becomes TransportError (job state unknown → Helper keeps it).
 */
export async function helperWait(p: Pairing, id: string, onUpdate: (j: HelperJob) => void): Promise<HelperJob> {
  let misses = 0;
  for (let i = 0; i < 180; i++) {
    await new Promise((r) => setTimeout(r, i < 5 ? 600 : 1000));
    let j: HelperJob;
    try { j = await helperJob(p, id); misses = 0; } catch (e) {
      if (++misses >= 8) throw e;
      continue;
    }
    onUpdate(j);
    if (j.status === 'done' || j.status === 'held') return j;
    if (j.status === 'failed') throw new PrinterError(j.error_code ?? 'UNKNOWN', j.message);
  }
  throw new TransportError('timeout');
}

/** turantphoto://pair?host=1.2.3.4&port=47821&token=abc&id=helper-uuid */
export function parsePairQr(data: string): Pairing | null {
  const m = data.match(/^turantphoto:\/\/pair\?(.+)$/);
  if (!m) return null;
  const q = Object.fromEntries(m[1].split('&').map((kv) => kv.split('=').map(decodeURIComponent)));
  if (!q.host || !q.token) return null;
  return { host: q.host, port: Number(q.port) || HELPER_PORT, token: q.token, helper_id: q.id };
}

/**
 * DHCP gave the PC a new IP: scan the same /24 for a Helper that accepts our token (and has our helper_id).
 * ~254 probes, 32 in flight, 700 ms each → a few seconds. No mDNS native module needed.
 */
export async function rediscover(p: Pairing, onProgress?: (done: number) => void): Promise<Pairing | null> {
  const m = p.host.match(/^(\d+\.\d+\.\d+)\.(\d+)$/);
  if (!m) return null;
  const hosts = Array.from({ length: 254 }, (_, i) => `${m[1]}.${i + 1}`).filter((h) => h !== p.host);
  let found: Pairing | null = null;
  let next = 0, done = 0;
  const worker = async () => {
    while (!found && next < hosts.length) {
      const cand = { ...p, host: hosts[next++] };
      const st = await helperStatus(cand, 700);
      if (st && (!p.helper_id || st.helper_id === p.helper_id)) found = { ...cand, helper_id: st.helper_id };
      onProgress?.(++done);
    }
  };
  await Promise.all(Array.from({ length: 32 }, worker));
  return found;
}
