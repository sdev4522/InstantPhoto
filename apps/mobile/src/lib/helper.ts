// PC Helper client — protocol v1 (printer-helper-final-architecture.md §5, apps/helper/README.md).
// Route H: USB / non-Wi-Fi printers. Photos never leave the LAN; only the final sheet PDF is sent.
import type { Pairing } from './store';

export const HELPER_PORT = 47821;
export const PROTOCOL_VERSION = 1;
const base = (p: Pick<Pairing, 'host' | 'port'>) => `http://${p.host}:${p.port}/v1`;
const auth = (p: Pairing) => ({ Authorization: `Bearer ${p.token}` });

/** Transport problem (safe to retry: jobs are idempotent by idempotency_key). */
export class TransportError extends Error {}
/** Printer-side problem (never auto-retried: would double-print). */
export class PrinterError extends Error {
  constructor(public code: string, msg?: string) { super(msg || code); }
}

export interface HelperHealth { helper_id: string; version: string; protocol_version: number; uptime?: number; queue?: number }
export interface HelperPrinter { name: string; is_default?: boolean; status?: string; papers?: string[] }
export interface HelperPrinterStatus { printer?: string; ready: boolean; code?: string; warnings?: string[] }
export interface HelperJob {
  job_id: string;
  status: 'queued' | 'printing' | 'held' | 'done' | 'failed';
  error_code?: string;
  message?: string;
  warnings?: string[];
}

async function call<T>(ms: number, url: string, init: RequestInit = {}): Promise<{ status: number; body: T }> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { ...init, signal: ac.signal });
    const text = await r.text();
    let body = {} as T;
    try { body = (text ? JSON.parse(text) : {}) as T; } catch { /* non-JSON error page */ }
    return { status: r.status, body };
  } catch (e) {
    // TIMEOUT = nothing answered (wrong IP / other network / blocked); NETWORK = refused or no route.
    throw new TransportError(ac.signal.aborted ? 'TIMEOUT' : `NETWORK: ${String((e as Error).message || e)}`);
  } finally { clearTimeout(t); }
}

/** Unauthenticated, non-sensitive: used by discovery and the version check. */
export async function helperHealth(p: Pick<Pairing, 'host' | 'port'>, ms = 2500): Promise<HelperHealth | null> {
  try {
    const r = await call<HelperHealth>(ms, `${base(p)}/health`);
    return r.status === 200 && r.body.helper_id ? r.body : null;
  } catch { return null; }
}

/** Throws when app and Helper speak different protocol majors (spec §5.4: "Helper update karo"). */
export function checkVersion(h: HelperHealth) {
  if (h.protocol_version !== PROTOCOL_VERSION) throw new PrinterError('HELPER_OUTDATED');
}

/** Live status of the chosen printer (auth). null = Helper unreachable. */
export async function helperStatus(p: Pairing, ms = 2500): Promise<HelperPrinterStatus | null> {
  try {
    const r = await call<HelperPrinterStatus>(ms, `${base(p)}/status`, { headers: auth(p) });
    return r.status === 200 ? r.body : null;
  } catch { return null; }
}

export async function helperPrinters(p: Pairing): Promise<HelperPrinter[]> {
  const r = await call<{ printers: HelperPrinter[] }>(4000, `${base(p)}/printers`, { headers: auth(p) });
  if (r.status !== 200) throw new TransportError(`printers ${r.status}`);
  return r.body.printers ?? [];
}

/**
 * Pairing (spec §5.1): one-time pairing_token from the QR (or the 6-digit code shown on the PC)
 * → long-lived per-device token (revocable on the PC).
 */
export async function helperPair(
  target: { host: string; port?: number; pairing_token: string },
  device: { device_id: string; shop_id: string; device_name: string },
): Promise<Pairing> {
  const port = target.port ?? HELPER_PORT;
  const h = await helperHealth({ host: target.host, port }, 4000);
  if (!h) throw new TransportError('TIMEOUT');
  checkVersion(h);
  const r = await call<{ device_token?: string; helper_id?: string; error_code?: string }>(4000, `${base({ host: target.host, port })}/pair`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pairing_token: target.pairing_token, ...device }),
  });
  if (r.status === 403 || r.status === 410) throw new PrinterError('BAD_CODE');
  if (r.status !== 200 || !r.body.device_token) throw new TransportError(`HTTP ${r.status}`);
  return { host: target.host, port, token: r.body.device_token, helper_id: r.body.helper_id ?? h.helper_id };
}

export interface JobMeta {
  job_id: string;
  idempotency_key: string;
  profile_id: string;
  printer_name?: string;
  paper: string;
  media: string;
  quality: string;
  copies: number;
  sheet_sha256: string;
  created_at: string;
}

/**
 * POST /v1/jobs multipart (sheet.pdf + meta JSON). Ack within 5 s (+ upload time).
 * Same idempotency_key → Helper returns the existing job (200), never prints twice.
 */
export async function helperSubmit(p: Pairing, meta: JobMeta, pdf: { uri?: string; bytes?: Uint8Array }): Promise<HelperJob> {
  const form = new FormData();
  form.append('meta', JSON.stringify(meta));
  if (pdf.uri) form.append('sheet', { uri: pdf.uri, name: 'sheet.pdf', type: 'application/pdf' } as unknown as Blob); // RN file part
  else form.append('sheet', new Blob([pdf.bytes! as unknown as BlobPart], { type: 'application/pdf' }), 'sheet.pdf'); // Node/tests
  const r = await call<HelperJob & { error_code?: string }>(5000 + 10000, `${base(p)}/jobs`, { method: 'POST', headers: auth(p), body: form });
  if (r.status === 401) throw new TransportError('UNAUTHORIZED');
  if (r.status === 426) throw new PrinterError('HELPER_OUTDATED');
  if (r.status >= 500 || r.status === 0) throw new TransportError(`helper ${r.status}`);
  if (r.status >= 400) throw new PrinterError(r.body.error_code ?? 'UNKNOWN', r.body.message);
  return r.body;
}

export async function helperJob(p: Pairing, id: string): Promise<HelperJob> {
  const r = await call<HelperJob>(3000, `${base(p)}/jobs/${encodeURIComponent(id)}`, { headers: auth(p) });
  if (r.status !== 200) throw new TransportError(`job ${r.status}`);
  return r.body;
}

/** Held job (paper out, door open, paused): operator fixed it → continue the same job. */
export async function helperResume(p: Pairing, id: string) {
  await call(4000, `${base(p)}/jobs/${encodeURIComponent(id)}/resume`, { method: 'POST', headers: auth(p) });
}
export async function helperDelete(p: Pairing, id: string) {
  await call(4000, `${base(p)}/jobs/${encodeURIComponent(id)}`, { method: 'DELETE', headers: auth(p) });
}

/** Poll until done / failed / held. Long silence → TransportError: state UNKNOWN, never auto-reprint. */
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

/**
 * QR payload (spec §5.1): JSON {v:1, helper_id, host, port, pairing_token, fp}
 * (also accepts the older turantphoto://pair?host&port&token URL form).
 */
export function parsePairQr(data: string): { host: string; port: number; pairing_token: string; helper_id?: string; fp?: string } | null {
  try {
    const j = JSON.parse(data);
    if (j && j.host && j.pairing_token) return { host: j.host, port: Number(j.port) || HELPER_PORT, pairing_token: j.pairing_token, helper_id: j.helper_id, fp: j.fp };
  } catch { /* not JSON */ }
  const m = data.match(/^turantphoto:\/\/pair\?(.+)$/);
  if (!m) return null;
  const q = Object.fromEntries(m[1].split('&').map((kv) => kv.split('=').map(decodeURIComponent)));
  if (!q.host || !q.token) return null;
  return { host: q.host, port: Number(q.port) || HELPER_PORT, pairing_token: q.token, helper_id: q.id };
}
