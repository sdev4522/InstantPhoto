// Print engine (printer-helper-final-architecture.md §1/§7, printer-architecture.md §6): render once → exact-size PDF → job queue → route.
//  - One job = one PDF, UUID = idempotency key. Transport retries reuse the same id (Helper dedupes) → never double-prints.
//  - Printer-side failures (jam, paper out…) are NEVER auto-retried; the operator decides (resume / new reprint job).
//  - Jobs + PDF are persisted, so an app crash / Wi-Fi drop never loses the customer's job (offline queue).
import { File } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as Crypto from 'expo-crypto';

import { debitLocal, syncPrints } from './api';
import { findHelper, findPrinter } from './discovery';
import { checkVersion, helperHealth, helperResume, helperSubmit, helperWait, PrinterError, TransportError, type HelperJob, type JobMeta } from './helper';
import { getJob as ippJobState, getPrinterAttributes, IppError, isWarningOnly, printJob as ippPrint, reasonToCode, type PrinterCaps } from './ipp';
import { sha256Hex } from './sha256';
import { buildPdf, fromBase64, toBase64, type PdfPage } from './pdf';
import { writeB64 } from './photo';
import { buildSheets, rasterise, type Photo } from './render';
import { DEFAULT_MARGIN, PAPERS, type PaperId } from './sheet';
import { activeProfile, calibFor, getState, saveProfile, setState, upsertJob, type Pairing, type PrinterProfile, type PrintJob } from './store';

export const FREE_REPRINT_MS = 10 * 60 * 1000;
const QUEUE_MAX_AGE = 30 * 60 * 1000; // a queued job older than this is not printed silently (customer has left)

export interface Rendered { files: string[]; pdf: string; pages: number; paper: PaperId; count: number; landscape: boolean; kind?: PrintJob['kind'] }

/** Render every sheet once at 300 DPI with the profile's correction, then wrap them in one exact-size PDF. */
export async function renderToFiles(photo: Photo | null, paper: PaperId, count: number, profile: PrinterProfile = activeProfile()): Promise<Rendered> {
  const { layout, pages } = buildSheets(photo, paper, count, calibFor(profile, paper), paper === profile.paper ? profile.outer_margin_mm : DEFAULT_MARGIN[paper]);
  const stamp = Date.now();
  const files: string[] = [];
  const pdfPages: PdfPage[] = [];
  for (let i = 0; i < pages.length; i++) {
    await new Promise((r) => setTimeout(r, 16)); // let the progress UI paint on slow phones
    const b64 = rasterise(pages[i].picture, pages[i].W, pages[i].H);
    files.push(await writeB64(b64, `sheet_${stamp}_${i}.jpg`));
    pdfPages.push({ jpeg: fromBase64(b64), wPx: pages[i].W, hPx: pages[i].H, wMm: pages[i].pageW, hMm: pages[i].pageH });
  }
  const pdf = await writeB64(toBase64(buildPdf(pdfPages)), `sheet_${stamp}.pdf`);
  return { files, pdf, pages: pages.length, paper, count, landscape: layout.landscape };
}

/** Reprint of a done job within 10 min is free (operator mistake shouldn't cost money). */
function shouldDebit(kind: PrintJob['kind'], parentId?: string) {
  if (kind === 'test') return false;
  if (kind === 'reprint' && parentId) {
    const parent = getState().jobs.find((j) => j.id === parentId);
    if (parent && Date.now() - parent.at < FREE_REPRINT_MS) return false;
  }
  return true;
}

export function createJob(r: Rendered, opts: { kind?: PrintJob['kind']; parentId?: string; copies?: number; route?: PrintJob['route']; profile?: PrinterProfile } = {}): PrintJob {
  const profile = opts.profile ?? activeProfile();
  const kind = opts.kind ?? r.kind ?? 'new';
  const copies = Math.max(1, opts.copies ?? 1);
  const job: PrintJob = {
    id: Crypto.randomUUID(), count: r.count * copies, paper: r.paper, sheets: r.pages * copies, status: 'queued',
    route: opts.route ?? profile.route, at: Date.now(), kind, pdf: r.pdf, copies, profileId: profile.id,
    parentId: opts.parentId, attempts: 0, debit: shouldDebit(kind, opts.parentId),
  };
  upsertJob(job);
  return job;
}

const getJob = (id: string) => getState().jobs.find((j) => j.id === id);
const patch = (id: string, p: Partial<PrintJob>) => {
  const j = getJob(id);
  if (j) upsertJob({ ...j, ...p });
};

function finish(job: PrintJob) {
  upsertJob({ ...job, status: 'done', error: undefined, at: Date.now() });
  if (job.debit) debitLocal(job.sheets);
  const prof = getState().profiles.find((p) => p.id === job.profileId);
  if (prof) saveProfile({ ...prof, last_ok_job_at: Date.now(), fail_streak: 0 });
  syncPrints().catch(() => {});
}

const running = new Set<string>();
export type JobUpdate = { status: PrintJob['status']; code?: string; warnings?: string[] };

function failed(id: string, code: string, hint?: string) {
  const j = getJob(id);
  patch(id, { status: 'failed', error: code, hint });
  const prof = j && getState().profiles.find((p) => p.id === j.profileId);
  if (prof) saveProfile({ ...prof, fail_streak: (prof.fail_streak ?? 0) + 1 });
}

/**
 * Print Engine (spec §11.1): the screen only says "print this job"; route, profile, retries and queue are hidden here.
 * Resolves with the job in 'done' | 'held' | 'unknown'. Throws TransportError('OFFLINE') → job stays queued
 * (offline queue), or PrinterError → job failed with a reason code (one Hindi mapping table for every route).
 */
export async function runJob(id: string, onUpdate: (u: JobUpdate) => void = () => {}): Promise<PrintJob> {
  const job = getJob(id);
  if (!job) throw new Error('job missing');
  if (job.route === 'system') { await printViaSystem(job); return getJob(id)!; }
  if (running.has(id)) throw new Error('BUSY');
  running.add(id);
  try {
    return job.route === 'ipp' ? await runIpp(job, onUpdate) : await runHelper(job, onUpdate);
  } catch (e) {
    if (e instanceof PrinterError) failed(id, e.code, e.hi);
    throw e;
  } finally { running.delete(id); }
}

/** Convenience for callers that only have a rendered sheet: one call = one idempotent job. */
export async function printSheet(r: Rendered, copies = 1, onUpdate?: (u: JobUpdate) => void) {
  return runJob(createJob(r, { copies }).id, onUpdate);
}

const readPdf = async (uri: string) => fromBase64(await new File(uri).base64());

// ---------------- Route H: PC Helper ----------------
async function helperPairing(): Promise<Pairing> {
  let p = getState().pairing;
  if (!p) throw new TransportError('OFFLINE');
  const h = await helperHealth(p, 1500);
  if (h) { checkVersion(h); return p; }
  // PC got a new IP (DHCP): find the same helper_id, token stays valid — operator does nothing.
  const moved = await findHelper(p.helper_id, p.host, p.port);
  if (!moved) throw new TransportError('OFFLINE');
  checkVersion(moved.health);
  p = { ...p, host: moved.host, port: moved.port };
  setState({ pairing: p });
  return p;
}

async function runHelper(job: PrintJob, onUpdate: (u: JobUpdate) => void): Promise<PrintJob> {
  const id = job.id;
  const prof = getState().profiles.find((p) => p.id === job.profileId) ?? activeProfile();
  let pairing: Pairing;
  try { pairing = await helperPairing(); } catch (e) {
    if (e instanceof TransportError) { patch(id, { status: 'queued', error: 'HELPER_OFFLINE' }); throw new TransportError('OFFLINE'); }
    throw e;
  }
  const bytes = await readPdf(job.pdf!);
  const meta: JobMeta = {
    job_id: id, idempotency_key: id, profile_id: prof.id, printer_name: prof.printer_name_windows,
    paper: job.paper, media: prof.media, quality: prof.quality, copies: job.copies ?? 1, borderless: prof.borderless,
    calibration: job.kind === 'test', sheet_sha256: sha256Hex(bytes), created_at: new Date(job.at).toISOString(),
  };
  patch(id, { status: 'sending', attempts: (job.attempts ?? 0) + 1 });
  onUpdate({ status: 'sending' });
  let ack: HelperJob | null = null;
  // Transport retry with backoff 5 s / 15 s (spec §5.2). Same idempotency_key → a retry after a lost ack can't print twice.
  const backoff = [0, 5000, 15000];
  for (let attempt = 0; attempt < backoff.length && !ack; attempt++) {
    if (backoff[attempt]) await new Promise((r) => setTimeout(r, backoff[attempt]));
    try { ack = await helperSubmit(pairing, meta, { uri: job.pdf! }); } catch (e) {
      if (!(e instanceof TransportError)) throw e;
    }
  }
  if (!ack) {
    patch(id, { status: 'queued', error: 'HELPER_OFFLINE' });
    throw new TransportError('OFFLINE');
  }
  return followHelper(id, pairing, onUpdate);
}

async function followHelper(id: string, pairing: Pairing, onUpdate: (u: JobUpdate) => void) {
  patch(id, { status: 'printing' });
  onUpdate({ status: 'printing' });
  let final: HelperJob;
  try {
    final = await helperWait(pairing, id, (j) => onUpdate({ status: j.status === 'queued' ? 'printing' : j.status === 'cancelled' ? 'failed' : j.status, code: j.error_code, warnings: j.warnings }));
  } catch (e) {
    if (e instanceof TransportError) { patch(id, { status: 'unknown', error: 'LOST_CONTACT' }); return getJob(id)!; }
    throw e;
  }
  if (final.status === 'held') { patch(id, { status: 'held', error: final.error_code ?? 'PAUSED', hint: final.hi }); return getJob(id)!; }
  if (final.status === 'unknown') { patch(id, { status: 'unknown', error: final.error_code ?? 'LOST_CONTACT', hint: final.hi }); return getJob(id)!; }
  finish(getJob(id)!);
  return getJob(id)!;
}

// ---------------- Route W: Wi-Fi printer over IPP ----------------
async function ippTarget(prof: PrinterProfile): Promise<PrinterCaps> {
  if (!prof.ipp) throw new PrinterError('NO_PRINTER');
  try {
    return await getPrinterAttributes(prof.ipp.uri, 4000);
  } catch (e) {
    if (!(e instanceof IppError) || e.kind === 'STATUS') throw e;
    // Printer got a new IP: same printer-uuid elsewhere on the LAN.
    const host = prof.ipp.uri.match(/^ipps?:\/\/([^:/]+)/)?.[1] ?? '';
    const moved = await findPrinter(prof.ipp.uuid, prof.ipp.model, host);
    if (!moved) throw new TransportError('OFFLINE');
    saveProfile({ ...prof, ipp: { ...prof.ipp, uri: moved.caps.uri } });
    return moved.caps;
  }
}

async function runIpp(job: PrintJob, onUpdate: (u: JobUpdate) => void): Promise<PrintJob> {
  const id = job.id;
  const prof = getState().profiles.find((p) => p.id === job.profileId) ?? activeProfile();
  let caps: PrinterCaps;
  try { caps = await ippTarget(prof); } catch (e) {
    if (e instanceof TransportError) { patch(id, { status: 'queued', error: 'OFFLINE' }); throw e; }
    throw e;
  }
  // Printer says it can't print right now (no paper, jam, cover open): don't send — nothing to double-print later.
  const blocking = reasonToCode(caps.reasons);
  if (blocking && blocking !== 'PAUSED') throw new PrinterError(blocking);
  const pdf = await readPdf(job.pdf!);
  patch(id, { status: 'sending', attempts: (job.attempts ?? 0) + 1 });
  onUpdate({ status: 'sending', warnings: isWarningOnly(caps.reasons) ? ['INK_LOW'] : undefined });
  let ippId: number;
  try {
    ippId = await ippPrint(caps, pdf, {
      paper: job.paper, media: prof.media, quality: prof.quality, copies: job.copies ?? 1, borderless: prof.borderless,
      jobName: `TurantPhoto-${id.slice(0, 8)}`, user: getState().mobile ? `shop-${getState().mobile!.slice(-4)}` : 'turantphoto',
    });
  } catch (e) {
    if (e instanceof IppError && e.kind === 'STATUS') throw new PrinterError(e.status === 0x040a || e.status === 0x040b ? 'BAD_PDF' : 'IPP_REJECTED');
    // IPP has no idempotency key: if the upload may have reached the printer we must NOT resend → ask the operator.
    if (e instanceof IppError && e.kind === 'TIMEOUT') { patch(id, { status: 'unknown', error: 'LOST_CONTACT' }); return getJob(id)!; }
    patch(id, { status: 'queued', error: 'OFFLINE' });
    throw new TransportError('OFFLINE');
  }
  patch(id, { status: 'printing', ippJobId: ippId });
  onUpdate({ status: 'printing' });
  return followIpp(id, caps.uri, ippId, onUpdate);
}

async function followIpp(id: string, uri: string, ippId: number, onUpdate: (u: JobUpdate) => void): Promise<PrintJob> {
  const t0 = Date.now();
  let misses = 0;
  while (Date.now() - t0 < 120000) {
    await new Promise((r) => setTimeout(r, 2000));
    let st;
    try { st = await ippJobState(uri, ippId); misses = 0; } catch {
      if (++misses >= 5) break;
      continue;
    }
    const code = reasonToCode(st.reasons);
    if (st.state === 9) { finish(getJob(id)!); return getJob(id)!; }
    if (st.state === 7 || st.state === 8) throw new PrinterError(code ?? 'ABORTED');
    if ((st.state === 4 || st.state === 6) || (code && code !== 'PAUSED')) {
      // Printer waits (paper out / jam / door): job stays on the printer; operator fixes it, the printer continues.
      patch(id, { status: 'held', error: code ?? 'PAUSED' });
      onUpdate({ status: 'held', code: code ?? 'PAUSED' });
      return getJob(id)!;
    }
    onUpdate({ status: 'printing', warnings: isWarningOnly(st.reasons) ? ['INK_LOW'] : undefined });
  }
  patch(id, { status: 'unknown', error: 'LOST_CONTACT' });
  return getJob(id)!;
}

/** Operator fixed the printer (paper in, jam cleared) → continue the same job (no new sheet, no double charge). */
export async function resumeJob(id: string, onUpdate: (u: JobUpdate) => void = () => {}) {
  const job = getJob(id)!;
  if (job.route === 'ipp' && job.ippJobId) {
    const prof = getState().profiles.find((p) => p.id === job.profileId) ?? activeProfile();
    patch(id, { status: 'printing' });
    return followIpp(id, prof.ipp!.uri, job.ippJobId, onUpdate); // IPP printers resume by themselves once fixed
  }
  const pairing = await helperPairing();
  await helperResume(pairing, id);
  return followHelper(id, pairing, onUpdate);
}

/** "Print aaya tha?" — the operator settles an unknown job. Yes → done (charged once). No → caller offers reprint. */
export function confirmUnknown(id: string, printed: boolean) {
  const j = getJob(id);
  if (!j) return;
  if (printed) finish(j);
  else failed(id, 'NOT_PRINTED');
}

/** New job for the same PDF (after a jam/failure, or "print again"). Free within 10 min of the original. */
export function reprintJob(parent: PrintJob, copies = 1): PrintJob | null {
  if (!parent.pdf || !new File(parent.pdf).exists) return null;
  const r: Rendered = { files: [], pdf: parent.pdf, pages: parent.sheets / (parent.copies ?? 1), paper: parent.paper, count: parent.count / (parent.copies ?? 1), landscape: false };
  return createJob(r, { kind: 'reprint', parentId: parent.parentId ?? parent.id, copies });
}

/** Offline queue flush: called by the Home heartbeat when the Helper is reachable. */
export async function flushQueue() {
  const now = Date.now();
  const pending = getState().jobs.filter((j) => (j.route === 'helper' || j.route === 'ipp') && (j.status === 'queued' || (j.route === 'helper' && (j.status === 'sending' || j.status === 'printing'))) && j.pdf);
  for (const j of pending.reverse()) {
    if (running.has(j.id)) continue;
    if (now - j.at > QUEUE_MAX_AGE && j.status === 'queued') { patch(j.id, { status: 'failed', error: 'EXPIRED' }); continue; }
    // Helper 'sending'/'printing' = app died mid-job: resubmitting the same idempotency key just returns the Helper's state.
    // (IPP has no idempotency → an IPP job interrupted mid-send is never resent silently; it shows as unknown.)
    try { await runJob(j.id); } catch { break; }
  }
}

/** Route C: system print dialog with the exact-size PDF (iOS AirPrint / Android print service). */
export async function printViaSystem(job: PrintJob) {
  const { w, h } = PAPERS[job.paper];
  await Print.printAsync({ uri: job.pdf!, width: (w / 25.4) * 72, height: (h / 25.4) * 72 });
  finish({ ...job, route: 'system' });
}

/** Route E: share the PDF (WhatsApp/Drive → PC) — the customer is never left waiting. */
export async function sharePdf(pdf: string) {
  await Sharing.shareAsync(pdf, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'TurantPhoto' });
}

export async function saveToGallery(r: Rendered) {
  // Write-only access (no READ_MEDIA_* — Play photo policy). If a device still refuses, fall back to the share sheet.
  const perm = await MediaLibrary.requestPermissionsAsync(true).catch(() => ({ granted: false }));
  if (!perm.granted) return sharePdf(r.pdf);
  try {
    for (const f of r.files) await MediaLibrary.Asset.create(f);
  } catch {
    await sharePdf(r.pdf);
  }
}

export function rememberLast(r: Rendered) {
  const keep = new Set([...r.files, r.pdf]);
  const queued = new Set(getState().jobs.filter((j) => j.status !== 'done' && j.status !== 'failed').map((j) => j.pdf));
  for (const f of getState().lastSheetFiles) if (!keep.has(f) && !queued.has(f)) try { new File(f).delete(); } catch {}
  setState({ lastSheetFiles: [...r.files, r.pdf], lastMeta: { paper: r.paper, count: r.count, landscape: r.landscape } });
}
