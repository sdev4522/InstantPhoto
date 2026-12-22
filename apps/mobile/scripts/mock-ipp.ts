// Mock IPP Everywhere printer (Route W) for testing without hardware.
// Run: npx tsx scripts/mock-ipp.ts [port=631]
// env: MOCK_FAIL=PAPER_OUT|JAM (first job)  MOCK_NOPDF=1 (raster-only cheap inkjet)  MOCK_OUT=/dir (saves PDFs)
// Speaks binary IPP (RFC 8010) on POST /ipp/print: Get-Printer-Attributes, Print-Job, Get-Job-Attributes, Cancel-Job.
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';

import { decodeResponse } from '../src/lib/ipp';

const PORT = Number(process.argv[2] || 631);
const OUT = process.env.MOCK_OUT || '/tmp/mock-ipp';
mkdirSync(OUT, { recursive: true });
let failOnce = process.env.MOCK_FAIL || '';
let nextId = 100;
let prints = 0;
const jobs = new Map<number, { state: number; reasons: string[] }>();
const printerReasons: string[] = ['marker-supply-low-warning'];

// ---- tiny response encoder ----
type V = { tag: number; v: string | number | Buffer };
const kw = (v: string): V => ({ tag: 0x44, v }), en = (v: number): V => ({ tag: 0x23, v }), int = (v: number): V => ({ tag: 0x21, v });
const txt = (v: string): V => ({ tag: 0x41, v }), mime = (v: string): V => ({ tag: 0x49, v }), uri = (v: string): V => ({ tag: 0x45, v });
const bool = (v: boolean): V => ({ tag: 0x22, v: v ? 1 : 0 });
function attr(name: string, vals: V | V[]) {
  const out: Buffer[] = [];
  (Array.isArray(vals) ? vals : [vals]).forEach((x, i) => {
    const n = Buffer.from(i === 0 ? name : '');
    let val: Buffer;
    if (x.tag === 0x21 || x.tag === 0x23) { val = Buffer.alloc(4); val.writeInt32BE(x.v as number); }
    else if (x.tag === 0x22) val = Buffer.from([x.v as number]);
    else val = Buffer.from(String(x.v));
    const h = Buffer.alloc(3); h[0] = x.tag; h.writeUInt16BE(n.length, 1);
    const l = Buffer.alloc(2); l.writeUInt16BE(val.length);
    out.push(h, n, l, val);
  });
  return Buffer.concat(out);
}
function response(status: number, reqId: number, groups: [number, Record<string, V | V[]>][]) {
  const head = Buffer.alloc(8); head[0] = 2; head[1] = 0; head.writeUInt16BE(status, 2); head.writeUInt32BE(reqId, 4);
  const parts = [head, Buffer.from([0x01]), attr('attributes-charset', { tag: 0x47, v: 'utf-8' }), attr('attributes-natural-language', { tag: 0x48, v: 'en' })];
  for (const [tag, attrs] of groups) { parts.push(Buffer.from([tag])); for (const [k, v] of Object.entries(attrs)) parts.push(attr(k, v)); }
  parts.push(Buffer.from([0x03]));
  return Buffer.concat(parts);
}

/** Split the request body into IPP header+attributes and the trailing document. */
function split(buf: Buffer) {
  let o = 8;
  while (o < buf.length) {
    const tag = buf[o++];
    if (tag === 0x03) break;
    if (tag < 0x10) continue;
    const nl = buf.readUInt16BE(o); o += 2 + nl;
    const vl = buf.readUInt16BE(o); o += 2 + vl;
  }
  return { head: buf.subarray(0, o), doc: buf.subarray(o) };
}

createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    if (req.method !== 'POST') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<h1>Mock IPP printer</h1>'); }
    const body = Buffer.concat(chunks);
    const op = body.readUInt16BE(2), reqId = body.readUInt32BE(4);
    const { head, doc } = split(body);
    const r = decodeResponse(new Uint8Array(head)); // same TLV layout for requests
    const g = r.groups;
    const opAttrs = g[0]?.attrs ?? {}, jobAttrs = g.find((x) => x.tag === 0x02)?.attrs ?? {};
    const reply = (status: number, groups: [number, Record<string, V | V[]>][] = []) => { res.writeHead(200, { 'Content-Type': 'application/ipp' }); res.end(response(status, reqId, groups)); };
    console.log(`[ipp] op=0x${op.toString(16)} ${JSON.stringify({ ...opAttrs, 'attributes-charset': undefined, 'attributes-natural-language': undefined })}${Object.keys(jobAttrs).length ? ' job=' + JSON.stringify(jobAttrs) : ''}`);

    if (op === 0x000b) return reply(0, [[0x04, {
      'printer-make-and-model': txt('Canon G3010 series (mock)'),
      'printer-uuid': uri('urn:uuid:7a1b0000-mock-4000-8000-000000000631'),
      'document-format-supported': (process.env.MOCK_NOPDF ? ['image/pwg-raster', 'image/urf'] : ['application/pdf', 'image/pwg-raster', 'image/jpeg']).map(mime),
      'media-supported': ['iso_a4_210x297mm', 'na_index-4x6_4x6in', 'na_5x7_5x7in'].map(kw),
      'media-ready': [kw('na_index-4x6_4x6in')],
      'media-type-supported': ['stationery', 'photographic-glossy', 'photographic-matte'].map(kw),
      'media-col-supported': ['media-size', 'media-type', 'media-top-margin', 'media-bottom-margin', 'media-left-margin', 'media-right-margin'].map(kw),
      'print-scaling-supported': ['auto', 'fit', 'fill', 'none'].map(kw),
      'print-quality-supported': [3, 4, 5].map(en),
      'print-color-mode-supported': ['monochrome', 'color'].map(kw),
      'printer-state': en(3),
      'printer-state-reasons': (printerReasons.length ? printerReasons : ['none']).map(kw),
      'ipp-versions-supported': ['1.1', '2.0'].map(kw),
      'color-supported': bool(true),
    }]]);

    if (op === 0x0002) {
      const fmt = opAttrs['document-format'];
      if (fmt !== 'application/pdf' || process.env.MOCK_NOPDF) return reply(0x040a); // client-error-document-format-not-supported
      if (doc.subarray(0, 5).toString() !== '%PDF-') return reply(0x040b);
      const col = jobAttrs['media-col'] as Record<string, unknown> | undefined;
      const size = col?.['media-size'] as { 'x-dimension': number; 'y-dimension': number } | undefined;
      if (jobAttrs['print-scaling'] !== 'none') console.log('[ipp] ⚠️ print-scaling is not none!');
      const id = nextId++;
      writeFileSync(`${OUT}/job-${id}.pdf`, doc);
      console.log(`[ipp] job ${id}: ${doc.length}B media=${size ? `${size['x-dimension'] / 100}×${size['y-dimension'] / 100}mm` : jobAttrs.media} type=${col?.['media-type']} scaling=${jobAttrs['print-scaling']} quality=${jobAttrs['print-quality']} copies=${jobAttrs.copies}`);
      const j = { state: 3, reasons: ['none'] };
      jobs.set(id, j);
      setTimeout(() => { j.state = 5; j.reasons = ['job-printing']; }, 300);
      setTimeout(() => {
        if (failOnce === 'PAPER_OUT') { failOnce = ''; j.state = 6; j.reasons = ['media-empty-error']; printerReasons.push('media-empty-error'); setTimeout(paperLoaded, 4000); return; }
        if (failOnce === 'JAM') { failOnce = ''; j.state = 8; j.reasons = ['media-jam-error', 'aborted-by-system']; return; }
        j.state = 9; j.reasons = ['job-completed-successfully']; prints++;
        console.log(`[ipp] PRINTED job ${id} (physical prints: ${prints})`);
      }, 1500);
      return reply(0, [[0x02, { 'job-id': int(id), 'job-uri': uri(`ipp://localhost:${PORT}/jobs/${id}`), 'job-state': en(3) }]]);
    }

    if (op === 0x0009 || op === 0x0008) {
      const j = jobs.get(Number(opAttrs['job-id']));
      if (!j) return reply(0x0406); // client-error-not-found
      if (op === 0x0008) { j.state = 7; j.reasons = ['job-canceled-by-user']; return reply(0); }
      return reply(0, [[0x02, { 'job-state': en(j.state), 'job-state-reasons': j.reasons.map(kw) }]]);
    }
    reply(0x0501); // server-error-operation-not-supported
  });
}).listen(PORT, '0.0.0.0', () => console.log(`[ipp] mock printer on ipp://0.0.0.0:${PORT}/ipp/print`));

// "paper loaded" 4 s after the fault: the printer clears media-empty and finishes the held job by itself (like a real one)
function paperLoaded() {
  const i = printerReasons.indexOf('media-empty-error');
  if (i >= 0) printerReasons.splice(i, 1);
  for (const j of jobs.values()) if (j.state === 6) { j.state = 9; j.reasons = ['job-completed-successfully']; prints++; console.log('[ipp] paper loaded → held job PRINTED'); }
}
