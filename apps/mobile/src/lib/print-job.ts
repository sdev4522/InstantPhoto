// Print engine (printer-architecture.md §2/§3/§6): render once → exact-size PDF → job queue → route.
//  - One job = one PDF, UUID = idempotency key. Transport retries reuse the same id (Helper dedupes) → never double-prints.
//  - Printer-side failures (jam, paper out…) are NEVER auto-retried; the operator decides (resume / new reprint job).
//  - Jobs + PDF are persisted, so an app crash / Wi-Fi drop never loses the customer's job (offline queue).
import { File } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as Crypto from 'expo-crypto';

import { debitLocal, syncPrints } from './api';
import { helperResume, helperStatus, helperSubmit, helperWait, PrinterError, rediscover, TransportError, type HelperJob } from './helper';
import { buildPdf, fromBase64, toBase64, type PdfPage } from './pdf';
import { writeB64 } from './photo';
import { buildSheets, rasterise, type Photo } from './render';
import { PAPERS, type PaperId } from './sheet';
import { activeProfile, getState, saveProfile, setState, upsertJob, type PrinterProfile, type PrintJob } from './store';

export const FREE_REPRINT_MS = 10 * 60 * 1000;
const QUEUE_MAX_AGE = 30 * 60 * 1000; // a queued job older than this is not printed silently (customer has left)

export interface Rendered { files: string[]; pdf: string; pages: number; paper: PaperId; count: number; landscape: boolean; kind?: PrintJob['kind'] }

/** Render every sheet once at 300 DPI with the profile's correction, then wrap them in one exact-size PDF. */
export async function renderToFiles(photo: Photo | null, paper: PaperId, count: number, profile: PrinterProfile = activeProfile()): Promise<Rendered> {
  const { layout, pages } = buildSheets(photo, paper, count, profile, profile.outer_margin_mm);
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

export function createJob(r: Rendered, opts: { kind?: PrintJob['kind']; parentId?: string; copies?: number; route?: PrintJob['route'] } = {}): PrintJob {
  const profile = activeProfile();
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
  if (prof) saveProfile({ ...prof, last_ok_job_at: Date.now() });
  syncPrints().catch(() => {});
}

const running = new Set<string>();
export type JobUpdate = { status: PrintJob['status']; code?: string; warnings?: string[] };

/**
 * Send a job through the Helper. Resolves with the final job ('done' or 'held').
 * Throws TransportError('HELPER_OFFLINE') → job stays queued (offline queue), or PrinterError → job failed.
 */
export async function runJob(id: string, onUpdate: (u: JobUpdate) => void = () => {}): Promise<PrintJob> {
  const job = getJob(id);
  if (!job) throw new Error('job missing');
  if (job.route === 'system') { await printViaSystem(job); return getJob(id)!; }
  if (running.has(id)) throw new Error('BUSY');
  running.add(id);
  try {
    const st = getState();
    let pairing = st.pairing;
    if (!pairing) throw new TransportError('HELPER_OFFLINE');
    const prof = st.profiles.find((p) => p.id === job.profileId) ?? activeProfile();
    const pdf_base64 = await new File(job.pdf!).base64();

    patch(id, { status: 'sending', attempts: (job.attempts ?? 0) + 1 });
    onUpdate({ status: 'sending' });
    let ack: HelperJob | null = null;
    // Transport retry: 3 tries with backoff; same job_id, so a retry after a lost ack can't print twice.
    for (let attempt = 0; attempt < 3 && !ack; attempt++) {
      try {
        ack = await helperSubmit(pairing, {
          job_id: id, pdf_base64, paper: job.paper, copies: job.copies ?? 1, printer_name: prof.printer_name_windows,
          profile: { media: prof.media, quality: prof.quality, borderless: prof.borderless },
        });
      } catch (e) {
        if (!(e instanceof TransportError)) throw e;
        if (attempt === 0 && !(await helperStatus(pairing, 1500))) {
          // PC may have a new IP (DHCP): find it by token, operator does nothing.
          const moved = await rediscover(pairing);
          if (moved) { pairing = moved; setState({ pairing: moved }); continue; }
          break;
        }
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      }
    }
    if (!ack) {
      patch(id, { status: 'queued', error: 'HELPER_OFFLINE' });
      throw new TransportError('HELPER_OFFLINE');
    }
    return await follow(id, pairing, onUpdate);
  } catch (e) {
    if (e instanceof PrinterError) patch(id, { status: 'failed', error: e.code });
    throw e;
  } finally { running.delete(id); }
}

async function follow(id: string, pairing: NonNullable<ReturnType<typeof getState>['pairing']>, onUpdate: (u: JobUpdate) => void) {
  patch(id, { status: 'printing' });
  onUpdate({ status: 'printing' });
  let final: HelperJob;
  try {
    final = await helperWait(pairing, id, (j) => onUpdate({ status: j.status === 'queued' ? 'printing' : j.status, code: j.error_code, warnings: j.warnings }));
  } catch (e) {
    // Lost contact mid-print: the Helper still owns the job; keep it "printing" and let the operator check.
    if (e instanceof TransportError) patch(id, { error: 'LOST_CONTACT' });
    throw e;
  }
  if (final.status === 'held') {
    patch(id, { status: 'held', error: final.error_code ?? 'PAUSED' });
    return getJob(id)!;
  }
  finish(getJob(id)!);
  return getJob(id)!;
}

/** Operator loaded paper / cleared the jam → continue the same job (no new sheet, no double charge). */
export async function resumeJob(id: string, onUpdate: (u: JobUpdate) => void = () => {}) {
  const pairing = getState().pairing;
  if (!pairing) throw new TransportError('HELPER_OFFLINE');
  await helperResume(pairing, id);
  return follow(id, pairing, onUpdate);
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
  const pending = getState().jobs.filter((j) => j.route === 'helper' && ['queued', 'sending', 'printing'].includes(j.status) && j.pdf);
  for (const j of pending.reverse()) {
    if (running.has(j.id)) continue;
    if (now - j.at > QUEUE_MAX_AGE && j.status === 'queued') { patch(j.id, { status: 'failed', error: 'EXPIRED' }); continue; }
    // 'sending'/'printing' = app died mid-job: resubmitting the same id just returns the Helper's state.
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
  const perm = await MediaLibrary.requestPermissionsAsync(true);
  if (!perm.granted) throw new Error('permission');
  for (const f of r.files) await MediaLibrary.Asset.create(f);
}

export function rememberLast(r: Rendered) {
  const keep = new Set([...r.files, r.pdf]);
  const queued = new Set(getState().jobs.filter((j) => j.status !== 'done' && j.status !== 'failed').map((j) => j.pdf));
  for (const f of getState().lastSheetFiles) if (!keep.has(f) && !queued.has(f)) try { new File(f).delete(); } catch {}
  setState({ lastSheetFiles: [...r.files, r.pdf], lastMeta: { paper: r.paper, count: r.count, landscape: r.landscape } });
}
