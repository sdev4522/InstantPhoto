// Print orchestration: render → (helper | system print | gallery) → status → quota.
import { File } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';
import * as Print from 'expo-print';
import * as Crypto from 'expo-crypto';

import { debitLocal, syncPrints } from './api';
import { helperPrint, helperStatus, helperWait } from './helper';
import { writePng } from './photo';
import { buildSheets, rasterise, type Photo } from './render';
import { PAPERS, type PaperId } from './sheet';
import { getState, setState, upsertJob, type PrintJob } from './store';

export interface Rendered { files: string[]; paper: PaperId; count: number; landscape: boolean; kind?: PrintJob['kind']; startedAt?: number }

export async function renderToFiles(photo: Photo | null, paper: PaperId, count: number): Promise<Rendered> {
  const { layout, pages } = buildSheets(photo, paper, count, getState().calib);
  const files: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    // Yield between pages so the progress UI can paint on slow phones.
    await new Promise((r) => setTimeout(r, 16));
    files.push(await writePng(rasterise(pages[i].picture, pages[i].W, pages[i].H), `sheet_${Date.now()}_${i}.png`));
  }
  return { files, paper, count, landscape: layout.landscape };
}

export function newJob(r: Rendered, route: PrintJob['route']): PrintJob {
  return { id: Crypto.randomUUID(), count: r.count, paper: r.paper, sheets: r.files.length, status: 'queued', route, at: Date.now(), kind: r.kind ?? 'new', startedAt: r.startedAt } as PrintJob & { startedAt?: number };
}

function finish(job: PrintJob, debit: boolean) {
  const { startedAt, ...rest } = job as PrintJob & { startedAt?: number };
  const now = Date.now();
  upsertJob({ ...rest, status: 'done', at: now, ms: rest.kind === 'new' && startedAt ? now - startedAt : undefined });
  if (debit) debitLocal(job.sheets);
  syncPrints().catch(() => {});
}

export async function printViaHelper(r: Rendered, onStatus: (s: string) => void, debit = true) {
  const p = getState().pairing;
  if (!p || !(await helperStatus(p))) throw new Error('HELPER_OFFLINE');
  const job = newJob(r, 'helper');
  upsertJob(job);
  try {
    for (let i = 0; i < r.files.length; i++) {
      const id = `${job.id}_${i}`;
      const png = await new File(r.files[i]).base64();
      await helperPrint(p, { job_id: id, png_base64: png, paper: r.paper });
      upsertJob({ ...job, status: 'printing' });
      onStatus('printing');
      await helperWait(p, id, onStatus);
    }
    finish(job, debit);
  } catch (e) {
    upsertJob({ ...job, status: 'failed', error: String((e as Error).message) });
    throw e;
  }
}

/** Android print service (Wi-Fi printers). Exact mm via @page; user still sees the system dialog. */
export async function printViaSystem(r: Rendered, debit = true) {
  const { w, h } = PAPERS[r.paper];
  const [pw, ph] = r.landscape ? [h, w] : [w, h];
  const imgs = await Promise.all(r.files.map(async (f) => `data:image/png;base64,${await new File(f).base64()}`));
  const html = `<html><head><style>@page{size:${pw}mm ${ph}mm;margin:0}body{margin:0}img{width:${pw}mm;height:${ph}mm;display:block;page-break-after:always}</style></head><body>${imgs.map((s) => `<img src="${s}"/>`).join('')}</body></html>`;
  await Print.printAsync({ html, width: (pw / 25.4) * 72, height: (ph / 25.4) * 72 });
  finish(newJob(r, 'system'), debit);
}

export async function saveToGallery(r: Rendered) {
  const perm = await MediaLibrary.requestPermissionsAsync(true);
  if (!perm.granted) throw new Error('permission');
  for (const f of r.files) await MediaLibrary.Asset.create(f);
}

export function rememberLast(r: Rendered) {
  const old = getState().lastSheetFiles;
  for (const f of old) if (!r.files.includes(f)) try { new File(f).delete(); } catch {}
  setState({ lastSheetFiles: r.files, lastMeta: { paper: r.paper, count: r.count, landscape: r.landscape } });
}
