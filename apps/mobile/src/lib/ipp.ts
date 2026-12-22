// Minimal IPP/1.1–2.0 client (RFC 8010 encoding, RFC 8011 operations, PWG 5100.14 IPP Everywhere attributes).
// Pure TS + fetch: runs in RN (Expo Go too) and Node (tests). Route W of printer-helper-final-architecture.md §3.
// MVP: plain ipp:// over LAN (photo never leaves the LAN). ipps / PWG-raster are listed as next steps.

export type IppValue = string | number | boolean | { x: number; y: number; units: number } | { lo: number; hi: number } | IppCollection | null;
export interface IppCollection { [member: string]: IppValue | IppValue[] }
export type IppAttrs = Record<string, IppValue | IppValue[]>;

const TAG = {
  operation: 0x01, job: 0x02, end: 0x03, printer: 0x04, unsupported: 0x05,
  unsupportedValue: 0x10, unknown: 0x12, noValue: 0x13,
  integer: 0x21, boolean: 0x22, enum: 0x23,
  octetString: 0x30, dateTime: 0x31, resolution: 0x32, rangeOfInteger: 0x33, begCollection: 0x34, textWithLanguage: 0x35, nameWithLanguage: 0x36, endCollection: 0x37,
  text: 0x41, name: 0x42, keyword: 0x44, uri: 0x45, uriScheme: 0x46, charset: 0x47, naturalLanguage: 0x48, mimeMediaType: 0x49, memberAttrName: 0x4a,
} as const;

export const OP = { printJob: 0x0002, validateJob: 0x0004, cancelJob: 0x0008, getJobAttributes: 0x0009, getPrinterAttributes: 0x000b } as const;

/** A value with an explicit IPP syntax (needed to encode). */
export interface Typed { tag: number; value: string | number | boolean | Typed[] | Record<string, Typed | Typed[]> }
export const kw = (v: string): Typed => ({ tag: TAG.keyword, value: v });
export const int = (v: number): Typed => ({ tag: TAG.integer, value: v });
export const en = (v: number): Typed => ({ tag: TAG.enum, value: v });
export const name = (v: string): Typed => ({ tag: TAG.name, value: v });
export const uri = (v: string): Typed => ({ tag: TAG.uri, value: v });
export const mime = (v: string): Typed => ({ tag: TAG.mimeMediaType, value: v });
export const bool = (v: boolean): Typed => ({ tag: TAG.boolean, value: v });
export const coll = (v: Record<string, Typed | Typed[]>): Typed => ({ tag: TAG.begCollection, value: v });

// ---------- encoding ----------
const te = (s: string) => {
  // UTF-8 without TextEncoder (Hermes has it, but keep Node/RN parity)
  const out: number[] = [];
  for (const ch of s) {
    let c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else { out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); c = 0; }
  }
  return out;
};
const td = (b: Uint8Array) => {
  let s = '', i = 0;
  while (i < b.length) {
    const c = b[i++];
    if (c < 0x80) s += String.fromCharCode(c);
    else if (c < 0xe0) s += String.fromCharCode(((c & 31) << 6) | (b[i++] & 63));
    else if (c < 0xf0) s += String.fromCharCode(((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63));
    else { const cp = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63); s += String.fromCodePoint(cp); }
  }
  return s;
};

class W {
  b: number[] = [];
  u8(v: number) { this.b.push(v & 0xff); }
  u16(v: number) { this.b.push((v >> 8) & 0xff, v & 0xff); }
  u32(v: number) { this.b.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff); }
  bytes(a: number[]) { for (const x of a) this.b.push(x); }
}

function writeValue(w: W, attrName: string, t: Typed) {
  const n = te(attrName);
  if (t.tag === TAG.begCollection) {
    w.u8(TAG.begCollection); w.u16(n.length); w.bytes(n); w.u16(0);
    for (const [member, mv] of Object.entries(t.value as Record<string, Typed | Typed[]>)) {
      const m = te(member);
      w.u8(TAG.memberAttrName); w.u16(0); w.u16(m.length); w.bytes(m);
      (Array.isArray(mv) ? mv : [mv]).forEach((v) => writeValue(w, '', v));
    }
    w.u8(TAG.endCollection); w.u16(0); w.u16(0);
    return;
  }
  w.u8(t.tag); w.u16(n.length); w.bytes(n);
  switch (t.tag) {
    case TAG.integer: case TAG.enum: w.u16(4); w.u32(t.value as number); break;
    case TAG.boolean: w.u16(1); w.u8(t.value ? 1 : 0); break;
    case TAG.noValue: w.u16(0); break;
    default: { const v = te(String(t.value)); w.u16(v.length); w.bytes(v); }
  }
}

export interface IppRequest {
  op: number;
  requestId?: number;
  version?: [number, number];
  operation: Record<string, Typed | Typed[]>;
  job?: Record<string, Typed | Typed[]>;
}

export function encodeRequest(r: IppRequest): Uint8Array {
  const w = new W();
  const [maj, min] = r.version ?? [2, 0];
  w.u8(maj); w.u8(min); w.u16(r.op); w.u32(r.requestId ?? 1);
  const group = (tag: number, attrs?: Record<string, Typed | Typed[]>) => {
    if (!attrs) return;
    w.u8(tag);
    for (const [k, v] of Object.entries(attrs)) {
      const vals = Array.isArray(v) ? v : [v];
      vals.forEach((x, i) => writeValue(w, i === 0 ? k : '', x)); // additional values: empty name
    }
  };
  // charset + natural-language MUST be first (RFC 8011 §4.1.4)
  group(TAG.operation, { 'attributes-charset': { tag: TAG.charset, value: 'utf-8' }, 'attributes-natural-language': { tag: TAG.naturalLanguage, value: 'en' }, ...r.operation });
  group(TAG.job, r.job);
  w.u8(TAG.end);
  return Uint8Array.from(w.b);
}

// ---------- decoding ----------
export interface IppResponse {
  version: [number, number];
  status: number;
  requestId: number;
  groups: { tag: number; attrs: IppAttrs }[];
  /** First group of each kind, merged. */
  operation: IppAttrs; printer: IppAttrs; job: IppAttrs; unsupported: IppAttrs;
}

export function decodeResponse(buf: Uint8Array): IppResponse {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let o = 8;
  const res: IppResponse = { version: [buf[0], buf[1]], status: dv.getUint16(2), requestId: dv.getUint32(4), groups: [], operation: {}, printer: {}, job: {}, unsupported: {} };
  let cur: IppAttrs | null = null;
  let last = '';
  // collection parsing stack
  const stack: { obj: IppCollection; member: string; parentName: string }[] = [];

  const put = (target: IppAttrs | IppCollection, key: string, v: IppValue) => {
    const prev = target[key];
    if (prev === undefined) target[key] = v;
    else if (Array.isArray(prev)) (prev as IppValue[]).push(v);
    else target[key] = [prev as IppValue, v];
  };

  while (o < buf.length) {
    const tag = buf[o++];
    if (tag === TAG.end) break;
    if (tag < 0x10) { // delimiter → new group
      cur = {};
      res.groups.push({ tag, attrs: cur });
      continue;
    }
    const nl = dv.getUint16(o); o += 2;
    const nm = td(buf.subarray(o, o + nl)); o += nl;
    const vl = dv.getUint16(o); o += 2;
    const vb = buf.subarray(o, o + vl); o += vl;
    if (!cur) continue;
    const target: IppAttrs | IppCollection = stack.length ? stack[stack.length - 1].obj : cur;

    if (tag === TAG.memberAttrName) { stack[stack.length - 1].member = td(vb); continue; }
    if (tag === TAG.endCollection) {
      const done = stack.pop()!;
      const into: IppAttrs | IppCollection = stack.length ? stack[stack.length - 1].obj : cur;
      put(into, done.parentName, done.obj);
      continue;
    }
    const key = stack.length ? stack[stack.length - 1].member : nm || last;
    if (!stack.length && nm) last = nm;
    if (tag === TAG.begCollection) {
      stack.push({ obj: {}, member: '', parentName: key });
      continue;
    }
    let v: IppValue;
    switch (tag) {
      case TAG.integer: case TAG.enum: v = new DataView(vb.buffer, vb.byteOffset, 4).getInt32(0); break;
      case TAG.boolean: v = vb[0] === 1; break;
      case TAG.rangeOfInteger: { const d = new DataView(vb.buffer, vb.byteOffset, 8); v = { lo: d.getInt32(0), hi: d.getInt32(4) }; break; }
      case TAG.resolution: { const d = new DataView(vb.buffer, vb.byteOffset, 9); v = { x: d.getInt32(0), y: d.getInt32(4), units: d.getInt8(8) }; break; }
      case TAG.noValue: case TAG.unknown: case TAG.unsupportedValue: v = null; break;
      case TAG.octetString: case TAG.dateTime: v = Array.from(vb).map((x) => x.toString(16).padStart(2, '0')).join(''); break;
      default: v = td(vb);
    }
    put(target, key, v);
  }
  for (const g of res.groups) {
    const k = g.tag === TAG.operation ? 'operation' : g.tag === TAG.printer ? 'printer' : g.tag === TAG.job ? 'job' : g.tag === TAG.unsupported ? 'unsupported' : null;
    if (k && !Object.keys(res[k]).length) res[k] = g.attrs;
  }
  return res;
}
const list = (v: IppValue | IppValue[] | undefined): IppValue[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const strs = (v: IppValue | IppValue[] | undefined) => list(v).filter((x): x is string => typeof x === 'string');

// ---------- transport ----------
export class IppError extends Error {
  constructor(public kind: 'NETWORK' | 'TIMEOUT' | 'STATUS', public status = 0, msg = '') { super(msg || `${kind}${status ? ' 0x' + status.toString(16) : ''}`); }
}

/** ipp://host:631/ipp/print → http://host:631/ipp/print (ipps → https). */
export const httpUrl = (u: string) => u.replace(/^ipp:/, 'http:').replace(/^ipps:/, 'https:').replace(/^(https?:\/\/[^/:]+)(\/)/, (_, h, s) => `${h}:631${s}`);

export async function ippCall(printerUri: string, req: IppRequest, doc?: Uint8Array, ms = 5000): Promise<IppResponse> {
  const head = encodeRequest(req);
  const body = doc ? concat(head, doc) : head;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  let r: Response;
  try {
    // Content-Length (not chunked): some printers stall on chunked uploads (spec §3.4).
    r = await fetch(httpUrl(printerUri), { method: 'POST', headers: { 'Content-Type': 'application/ipp', Accept: 'application/ipp' }, body: body as unknown as BodyInit, signal: ac.signal });
  } catch (e) {
    throw new IppError(ac.signal.aborted ? 'TIMEOUT' : 'NETWORK', 0, String((e as Error).message));
  } finally { clearTimeout(t); }
  if (!r.ok) throw new IppError('NETWORK', r.status, `HTTP ${r.status}`);
  const res = decodeResponse(new Uint8Array(await r.arrayBuffer()));
  if (res.status > 0x00ff) throw new IppError('STATUS', res.status);
  return res;
}

const concat = (a: Uint8Array, b: Uint8Array) => { const o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };

// ---------- operations ----------
export interface PrinterCaps {
  uri: string;
  makeModel: string;
  uuid?: string;
  formats: string[];
  pdf: boolean;
  pwgRaster: boolean;
  media: string[];
  mediaReady: string[];
  mediaTypes: string[];
  mediaCol: boolean;
  scalingNone: boolean;
  qualities: number[];
  color: boolean;
  state: number; // 3 idle, 4 processing, 5 stopped
  reasons: string[];
  laser: boolean;
}

const REQ_ATTRS = ['printer-make-and-model', 'printer-uuid', 'document-format-supported', 'media-supported', 'media-ready', 'media-type-supported', 'media-col-supported',
  'print-scaling-supported', 'print-quality-supported', 'print-color-mode-supported', 'printer-state', 'printer-state-reasons', 'ipp-versions-supported'];

export async function getPrinterAttributes(printerUri: string, ms = 4000): Promise<PrinterCaps> {
  const ask = (version: [number, number]) => ippCall(printerUri, {
    op: OP.getPrinterAttributes, version,
    operation: { 'printer-uri': uri(printerUri), 'requested-attributes': REQ_ATTRS.map(kw) },
  }, undefined, ms);
  let r: IppResponse;
  try { r = await ask([2, 0]); } catch (e) {
    if (e instanceof IppError && e.status === 0x0503) r = await ask([1, 1]); // server-error-version-not-supported
    else throw e;
  }
  const p = r.printer;
  const formats = strs(p['document-format-supported']);
  const makeModel = String(p['printer-make-and-model'] ?? '');
  return {
    uri: printerUri,
    makeModel,
    uuid: typeof p['printer-uuid'] === 'string' ? p['printer-uuid'] : undefined,
    formats,
    pdf: formats.includes('application/pdf'),
    pwgRaster: formats.includes('image/pwg-raster'),
    media: strs(p['media-supported']),
    mediaReady: strs(p['media-ready']),
    mediaTypes: strs(p['media-type-supported']),
    mediaCol: strs(p['media-col-supported']).includes('media-type'),
    scalingNone: strs(p['print-scaling-supported']).includes('none'),
    qualities: list(p['print-quality-supported']).filter((x): x is number => typeof x === 'number'),
    color: strs(p['print-color-mode-supported']).includes('color'),
    state: Number(p['printer-state'] ?? 0),
    reasons: strs(p['printer-state-reasons']).filter((x) => x !== 'none'),
    laser: /laser|\bHL-|LBP|M\d{3,4}\b/i.test(makeModel),
  };
}

export const MEDIA: Record<'4x6' | 'a4', { kw: string; x: number; y: number }> = {
  '4x6': { kw: 'na_index-4x6_4x6in', x: 10160, y: 15240 }, // hundredths of mm
  a4: { kw: 'iso_a4_210x297mm', x: 21000, y: 29700 },
};

export interface IppJobOpts { paper: '4x6' | 'a4'; media: 'glossy' | 'matte' | 'plain'; quality: 'high' | 'standard'; copies: number; borderless: boolean; jobName: string; user: string }

/** Job attributes for an exact-size photo sheet (only what the printer says it supports, so it never rejects the job). */
export function jobAttributes(caps: PrinterCaps, o: IppJobOpts): Record<string, Typed> {
  const m = MEDIA[o.paper];
  const mediaType = o.media === 'glossy' ? 'photographic-glossy' : o.media === 'matte' ? 'photographic-matte' : 'stationery';
  const job: Record<string, Typed> = { copies: int(Math.max(1, o.copies)) };
  if (caps.mediaCol && caps.mediaTypes.includes(mediaType)) {
    const col: Record<string, Typed> = { 'media-size': coll({ 'x-dimension': int(m.x), 'y-dimension': int(m.y) }), 'media-type': kw(mediaType) };
    if (o.borderless) for (const s of ['media-top-margin', 'media-bottom-margin', 'media-left-margin', 'media-right-margin']) col[s] = int(0);
    job['media-col'] = coll(col);
  } else if (!caps.media.length || caps.media.includes(m.kw)) job.media = kw(m.kw);
  if (caps.scalingNone) job['print-scaling'] = kw('none'); // the most important attribute: never fit/fill
  const q = o.quality === 'high' ? 5 : 4;
  if (!caps.qualities.length || caps.qualities.includes(q)) job['print-quality'] = en(q);
  if (caps.color) job['print-color-mode'] = kw('color');
  return job;
}

export async function printJob(caps: PrinterCaps, pdf: Uint8Array, o: IppJobOpts): Promise<number> {
  const r = await ippCall(caps.uri, {
    op: OP.printJob,
    operation: {
      'printer-uri': uri(caps.uri),
      'requesting-user-name': name(o.user), // shop/operator id, never the customer
      'job-name': name(o.jobName),
      'document-format': mime('application/pdf'),
    },
    job: jobAttributes(caps, o),
  }, pdf, 15000);
  const id = Number(r.job['job-id']);
  if (!id) throw new IppError('STATUS', r.status, 'no job-id');
  return id;
}

export interface IppJobState { state: number; reasons: string[]; printerReasons?: string[] }
/** job-state: 3 pending, 4 held, 5 processing, 6 stopped, 7 canceled, 8 aborted, 9 completed */
export async function getJob(printerUri: string, jobId: number): Promise<IppJobState> {
  const r = await ippCall(printerUri, {
    op: OP.getJobAttributes,
    operation: { 'printer-uri': uri(printerUri), 'job-id': int(jobId), 'requested-attributes': [kw('job-state'), kw('job-state-reasons')] },
  }, undefined, 4000);
  return { state: Number(r.job['job-state'] ?? 0), reasons: strs(r.job['job-state-reasons']) };
}

export async function cancelJob(printerUri: string, jobId: number) {
  await ippCall(printerUri, { op: OP.cancelJob, operation: { 'printer-uri': uri(printerUri), 'job-id': int(jobId) } }, undefined, 4000);
}

/** printer-state-reasons / job-state-reasons → our common error codes (one mapping table for both routes, spec §7). */
export function reasonToCode(reasons: string[]): string | null {
  const r = reasons.map((x) => x.replace(/-(report|warning|error)$/, ''));
  if (r.some((x) => x === 'media-empty' || x === 'media-needed')) return 'PAPER_OUT';
  if (r.some((x) => x === 'media-jam')) return 'JAM';
  if (r.some((x) => x === 'door-open' || x === 'cover-open')) return 'DOOR_OPEN';
  if (r.some((x) => x === 'marker-supply-empty' || x === 'toner-empty')) return 'NO_INK';
  if (r.some((x) => x === 'offline' || x === 'shutdown' || x === 'connecting-to-device')) return 'OFFLINE';
  if (r.some((x) => x === 'paused' || x === 'printer-stopped')) return 'PAUSED';
  if (r.some((x) => x === 'media-type-mismatch' || x === 'media-size-mismatch' || x === 'media-mismatch')) return 'WRONG_PAPER';
  return null;
}
export const isWarningOnly = (reasons: string[]) => reasons.some((x) => /marker-supply-low|toner-low|media-low/.test(x));
