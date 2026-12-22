// PC Helper client — protocol v1 (pc-helper-build-spec.md §5, apps/helper/README.md).
// Route H: USB / non-Wi-Fi printers. Photos never leave the LAN; only the final sheet PDF is sent.
import type { Pairing } from './store';

export const HELPER_PORT = 47821;
/** Helper binds the first free port of this range (sticky across restarts). */
export const HELPER_PORTS = Array.from({ length: 10 }, (_, i) => HELPER_PORT + i);
export const PROTOCOL_VERSION = 1;
const base = (p: Pick<Pairing, 'host' | 'port'>) => `http://${p.host}:${p.port}/v1`;
const auth = (p: Pairing) => ({ Authorization: `Bearer ${p.token}` });

/** Transport problem (safe to retry: jobs are idempotent by idempotency_key). */
export class TransportError extends Error {}
/** Printer-side problem (never auto-retried: would double-print). `hi` = Helper's own Hindi message. */
export class PrinterError extends Error {
  constructor(public code: string, public hi?: string) { super(code); }
}

/** Helper reason codes (kebab, spec §8.3) → app codes used by the shared error table (i18n perr). */
const REASON: Record<string, string> = {
  'printer-offline': 'OFFLINE', 'printer-not-found': 'PRINTER_NOT_FOUND', 'helper-unreachable': 'HELPER_OFFLINE',
  'media-empty': 'PAPER_OUT', 'media-jam': 'JAM', 'door-open': 'DOOR_OPEN', 'ink-low': 'INK_LOW', 'driver-fail': 'DRIVER_FAIL',
  'wrong-paper': 'WRONG_PAPER', 'sheet-corrupt': 'BAD_PDF', 'queue-full': 'QUEUE_FULL', 'print-timeout': 'LOST_CONTACT',
  'helper-update-needed': 'HELPER_OUTDATED', unauthorized: 'UNAUTHORIZED', 'print-failed': 'UNKNOWN', paused: 'PAUSED',
  interrupted: 'INTERRUPTED', 'bad-pairing-token': 'BAD_CODE', 'pairing-locked': 'PAIR_LOCKED', 'too-many-phones': 'TOO_MANY_PHONES',
  'not-found': 'NOT_FOUND', 'already-printing': 'ALREADY_PRINTING', 'too-large': 'BAD_PDF', 'bad-request': 'BAD_PDF',
};
export const reasonCode = (r?: string | null) => (r ? REASON[r] ?? r.toUpperCase().replace(/-/g, '_') : undefined);
type ErrBody = { error?: string; error_code?: string; message_hi?: string; message?: string };
const errOf = (b: ErrBody) => new PrinterError(reasonCode(b.error ?? b.error_code) ?? 'UNKNOWN', b.message_hi);

export interface HelperHealth { helper_id: string; version: string; protocol_version: number; uptime?: number; queue?: number }
export interface HelperPrinter { name: string; is_default?: boolean; status?: string; status_reason?: string; papers?: string[]; laser?: boolean }
export interface HelperPrinterStatus { printer?: string; ready: boolean; code?: string; hi?: string; warnings?: string[] }
export interface HelperJob {
  job_id: string;
  status: 'queued' | 'printing' | 'held' | 'done' | 'failed' | 'unknown' | 'cancelled';
  error_code?: string;
  /** Helper's Hindi message for error_code. */
  hi?: string;
  warnings?: string[];
}
type RawJob = { job_id: string; state?: string; status?: string; reason?: string | null; error_code?: string; message_hi?: string | null; warnings?: string[] };
const toJob = (r: RawJob): HelperJob => ({
  job_id: r.job_id,
  status: (r.state ?? r.status ?? 'queued') as HelperJob['status'],
  error_code: reasonCode(r.reason ?? r.error_code),
  hi: r.message_hi ?? undefined,
  warnings: (r.warnings ?? []).map((w) => reasonCode(w) ?? w),
});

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
    const r = await call<HelperHealth & { helper_version?: string; uptime_s?: number; queue_length?: number }>(ms, `${base(p)}/health`);
    const b = r.body;
    return r.status === 200 && b.helper_id
      ? { helper_id: b.helper_id, version: b.helper_version ?? b.version, protocol_version: b.protocol_version, uptime: b.uptime_s ?? b.uptime, queue: b.queue_length ?? b.queue }
      : null;
  } catch { return null; }
}

/** Throws when app and Helper speak different protocol majors (spec §5.4: "Helper update karo"). */
export function checkVersion(h: HelperHealth) {
  if (h.protocol_version !== PROTOCOL_VERSION) throw new PrinterError('HELPER_OUTDATED');
}

/** Live status of the chosen printer (auth). null = Helper unreachable. */
export async function helperStatus(p: Pairing, ms = 2500): Promise<HelperPrinterStatus | null> {
  try {
    const r = await call<{ printer_name?: string; printer?: string; ready: boolean; reason?: string | null; message_hi?: string | null; warnings?: string[] }>(ms, `${base(p)}/status`, { headers: auth(p) });
    if (r.status !== 200) return null;
    const b = r.body;
    return { printer: b.printer_name ?? b.printer, ready: b.ready, code: reasonCode(b.reason), hi: b.message_hi ?? undefined, warnings: (b.warnings ?? []).map((w) => reasonCode(w) ?? w) };
  } catch { return null; }
}

export async function helperPrinters(p: Pairing): Promise<HelperPrinter[]> {
  const r = await call<HelperPrinter[] | { printers: HelperPrinter[] }>(20000, `${base(p)}/printers`, { headers: auth(p) });
  if (r.status !== 200) throw new TransportError(`printers ${r.status}`);
  const list = Array.isArray(r.body) ? r.body : r.body.printers ?? [];
  return list.map((x) => ({ ...x, papers: x.papers ?? (x as { paper_sizes?: string[] }).paper_sizes }));
}

/** Save the chosen printer/paper on the PC (spec §7.2) so a new phone keeps the same setup. */
export async function helperSetProfile(p: Pairing, prof: { profile_id: string; printer_name: string; paper: string; media: string; quality: string; borderless: boolean; scale_correction: number; offset_x_mm: number; offset_y_mm: number }) {
  const r = await call<ErrBody>(20000, `${base(p)}/profile`, {
    method: 'POST', headers: { ...auth(p), 'Content-Type': 'application/json' }, body: JSON.stringify(prof),
  });
  if (r.status !== 200) throw errOf(r.body);
}

/**
 * Pairing (spec §5.1): one-time pairing_token from the QR (or the 6-digit code shown on the PC)
 * → long-lived per-device token (revocable on the PC).
 */
export async function helperPair(
  target: { host: string; port?: number; pairing_token: string; hosts?: string[] },
  device: { device_id: string; shop_id: string; device_name: string },
): Promise<Pairing> {
  const port = target.port ?? HELPER_PORT;
  // PC with several adapters (Wi-Fi + LAN + VM): the QR lists every IP, best first — use the first one that answers.
  const candidates = [target.host, ...(target.hosts ?? []).filter((x) => x !== target.host)];
  let h: HelperHealth | null = null;
  for (const host of candidates) {
    h = await helperHealth({ host, port }, candidates.length > 1 ? 2500 : 4000);
    if (h) { target = { ...target, host }; break; }
  }
  if (!h) throw new TransportError('TIMEOUT');
  checkVersion(h);
  const r = await call<{ device_token?: string; helper_id?: string } & ErrBody>(4000, `${base({ host: target.host, port })}/pair`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pairing_token: target.pairing_token, ...device }),
  });
  if (r.status === 403 || r.status === 410) throw new PrinterError('BAD_CODE', r.body.message_hi);
  if (r.status >= 400 && r.status < 500) throw errOf(r.body); // locked / too many phones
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
  borderless?: boolean;
  /** Raw 100 % test sheet: never counted, no scale correction (spec §7.4). */
  calibration?: boolean;
  sheet_sha256: string;
  created_at: string;
}

/**
 * POST /v1/jobs multipart (sheet.pdf + meta JSON). Ack within 5 s (+ upload time).
 * Same idempotency_key → Helper returns the existing job (200), never prints twice.
 */
export async function helperSubmit(p: Pairing, meta: JobMeta, pdf: { uri?: string; bytes?: Uint8Array }): Promise<HelperJob> {
  const form = new FormData();
  form.append('metadata', JSON.stringify(meta));
  if (pdf.uri) form.append('sheet', { uri: pdf.uri, name: 'sheet.pdf', type: 'application/pdf' } as unknown as Blob); // RN file part
  else form.append('sheet', new Blob([pdf.bytes! as unknown as BlobPart], { type: 'application/pdf' }), 'sheet.pdf'); // Node/tests
  const r = await call<RawJob & ErrBody>(5000 + 10000, `${base(p)}/jobs`, { method: 'POST', headers: { ...auth(p), 'X-Turant-Protocol': String(PROTOCOL_VERSION) }, body: form });
  if (r.status === 401) throw new PrinterError('UNAUTHORIZED', r.body.message_hi);
  if (r.status === 429) throw new TransportError('QUEUE_FULL'); // Helper busy → keep it in the phone's offline queue
  if (r.status >= 500 || r.status === 0) throw new TransportError(`helper ${r.status}`);
  if (r.status >= 400) throw errOf(r.body);
  return toJob(r.body);
}

export async function helperJob(p: Pairing, id: string): Promise<HelperJob> {
  const r = await call<RawJob>(3000, `${base(p)}/jobs/${encodeURIComponent(id)}`, { headers: auth(p) });
  if (r.status !== 200) throw new TransportError(`job ${r.status}`);
  return toJob(r.body);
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
  // Poll every 2 s, max ~120 s of silence-free waiting (spec §5.3); held jobs return early.
  for (let i = 0; i < 70; i++) {
    await new Promise((r) => setTimeout(r, i < 3 ? 800 : 2000));
    let j: HelperJob;
    try { j = await helperJob(p, id); misses = 0; } catch (e) {
      if (++misses >= 8) throw e;
      continue;
    }
    onUpdate(j);
    if (j.status === 'done' || j.status === 'held' || j.status === 'unknown') return j;
    if (j.status === 'failed' || j.status === 'cancelled') throw new PrinterError(j.error_code ?? 'UNKNOWN', j.hi);
  }
  throw new TransportError('timeout');
}

/**
 * QR payload (spec §5.1): JSON {v:1, helper_id, host, port, pairing_token, helper_name, cert_fingerprint}
 * (also accepts the older turantphoto://pair?host&port&token URL form).
 */
export function parsePairQr(data: string): { host: string; port: number; pairing_token: string; helper_id?: string; fp?: string; hosts?: string[] } | null {
  try {
    const j = JSON.parse(data);
    const hosts = Array.isArray(j?.hosts) ? j.hosts.filter((x: unknown): x is string => typeof x === 'string' && /^[\d.]+$/.test(x)).slice(0, 6) : undefined;
    if (j && j.host && j.pairing_token) return { host: j.host, port: Number(j.port) || HELPER_PORT, pairing_token: j.pairing_token, helper_id: j.helper_id, fp: j.cert_fingerprint ?? j.fp, hosts };
  } catch { /* not JSON */ }
  const m = data.match(/^turantphoto:\/\/pair\?(.+)$/);
  if (!m) return null;
  const q = Object.fromEntries(m[1].split('&').map((kv) => kv.split('=').map(decodeURIComponent)));
  if (!q.host || !q.token) return null;
  return { host: q.host, port: Number(q.port) || HELPER_PORT, pairing_token: q.token, helper_id: q.id };
}
