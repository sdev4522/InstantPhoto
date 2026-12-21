// Mock Windows Helper implementing protocol v1 (printer-helper-final-architecture.md §5, apps/helper/README.md)
// for testing the app without a PC/printer.
// Run: npx tsx scripts/mock-helper.ts [port]
// env: MOCK_FAIL=PAPER_OUT|JAM (first job only)  MOCK_OUT=/dir (saves PDFs)  MOCK_PROTO=2 (simulate a newer Helper)
// Pairing: QR JSON is printed at start; manual code 246810 also works (one-time, 10 min).
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';

const PORT = Number(process.argv[2] || 47821);
const HELPER_ID = 'helper-mock-1';
const PROTO = Number(process.env.MOCK_PROTO || 1);
const OUT = process.env.MOCK_OUT || '/tmp/mock-helper';
mkdirSync(OUT, { recursive: true });

// one-time pairing tokens (QR token + 6-digit code), 10 min expiry
const pairing = new Map<string, number>([[randomBytes(12).toString('hex'), Date.now() + 600_000], ['246810', Date.now() + 600_000]]);
// device tokens are stored hashed (spec §5.1)
const devices = new Map<string, { device_id: string; name: string }>();
const hash = (s: string) => createHash('sha256').update(s).digest('hex');

type Job = { job_id: string; key: string; status: 'queued' | 'printing' | 'held' | 'done' | 'failed'; error_code?: string; warnings?: string[]; copies: number };
const jobs = new Map<string, Job>(); // by idempotency_key
let failOnce = process.env.MOCK_FAIL || '';
let prints = 0;

const send = (res: ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};
const read = (req: IncomingMessage) => new Promise<Buffer>((r) => { const c: Buffer[] = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });

function advance(j: Job) {
  setTimeout(() => {
    j.status = 'printing';
    setTimeout(() => {
      if (failOnce === 'PAPER_OUT') { failOnce = ''; j.status = 'held'; j.error_code = 'PAPER_OUT'; return; }
      if (failOnce === 'JAM') { failOnce = ''; j.status = 'failed'; j.error_code = 'JAM'; return; }
      j.status = 'done'; prints++;
      j.warnings = ['INK_LOW'];
      console.log(`[mock] PRINTED ${j.job_id} copies=${j.copies} (physical prints: ${prints}) — PDF deleted after print`);
    }, 400);
  }, 200);
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const path = url.pathname;
  console.log(`[mock] ${req.method} ${path}`);
  const authed = () => {
    const tok = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    return devices.has(hash(tok));
  };

  if (path === '/v1/health') return send(res, 200, { helper_id: HELPER_ID, version: '0.1.0-mock', protocol_version: PROTO, uptime: Math.round(process.uptime()), queue: [...jobs.values()].filter((j) => j.status === 'queued' || j.status === 'printing').length });

  if (path === '/v1/pair' && req.method === 'POST') {
    const b = JSON.parse((await read(req)).toString() || '{}');
    const exp = pairing.get(b.pairing_token);
    if (!exp || exp < Date.now()) return send(res, 403, { error_code: 'BAD_CODE' });
    pairing.delete(b.pairing_token); // one-time
    const device_token = randomBytes(24).toString('hex');
    devices.set(hash(device_token), { device_id: b.device_id, name: b.device_name });
    console.log(`[mock] paired device ${b.device_name} (${b.device_id}) shop=${b.shop_id}`);
    return send(res, 200, { device_token, helper_id: HELPER_ID });
  }

  if (!authed()) return send(res, 401, { error_code: 'UNAUTHORIZED' });

  if (path === '/v1/printers') return send(res, 200, { printers: [
    { name: 'EPSON L805 Series', is_default: true, status: 'ready', papers: ['4x6', 'a4'] },
    { name: 'Microsoft Print to PDF', status: 'ready', papers: ['a4'] },
  ] });
  if (path === '/v1/status') return send(res, 200, { printer: 'EPSON L805 Series', ready: true, warnings: ['INK_LOW'] });

  if (path === '/v1/jobs' && req.method === 'POST') {
    const body = await read(req);
    const form = await new Request('http://x', { method: 'POST', headers: { 'content-type': String(req.headers['content-type']) }, body }).formData();
    const meta = JSON.parse(String(form.get('meta') ?? '{}'));
    const sheet = form.get('sheet');
    if (meta.protocol_version && meta.protocol_version > PROTO) return send(res, 426, { error_code: 'HELPER_OUTDATED' });
    const prev = jobs.get(meta.idempotency_key);
    if (prev) { console.log(`[mock] duplicate ${meta.idempotency_key} → existing job, NOT printed again`); return send(res, 200, prev); }
    if (!(sheet instanceof Blob)) return send(res, 400, { error_code: 'BAD_PDF', message: 'no sheet' });
    const bytes = Buffer.from(await sheet.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== meta.sheet_sha256) return send(res, 400, { error_code: 'BAD_PDF', message: 'sha256 mismatch' });
    if (bytes.subarray(0, 5).toString() !== '%PDF-') return send(res, 400, { error_code: 'BAD_PDF' });
    if (!['4x6', 'a4'].includes(meta.paper)) return send(res, 400, { error_code: 'WRONG_PAPER' }); // unknown paper → reject, never guess a size
    writeFileSync(`${OUT}/${meta.job_id}.pdf`, bytes);
    const j: Job = { job_id: meta.job_id, key: meta.idempotency_key, status: 'queued', copies: meta.copies ?? 1 };
    jobs.set(meta.idempotency_key, j);
    console.log(`[mock] job ${meta.job_id} paper=${meta.paper} media=${meta.media} quality=${meta.quality} printer="${meta.printer_name}" ${bytes.length}B`);
    advance(j);
    return send(res, 202, j);
  }

  const m = path.match(/^\/v1\/jobs\/([^/]+)(\/(resume|reprint))?$/);
  const j = m && [...jobs.values()].find((x) => x.job_id === decodeURIComponent(m[1]));
  if (m && !j) return send(res, 404, { error_code: 'NOT_FOUND' });
  if (j && req.method === 'GET' && !m![2]) return send(res, 200, j);
  if (j && req.method === 'DELETE') {
    if (j.status !== 'queued') return send(res, 409, { error_code: 'ALREADY_PRINTING' });
    j.status = 'failed'; j.error_code = 'CANCELLED';
    return send(res, 200, j);
  }
  if (j && m![3] === 'resume') { j.status = 'queued'; j.error_code = undefined; advance(j); return send(res, 200, j); }
  send(res, 404, { error_code: 'NOT_FOUND' });
}).listen(PORT, '0.0.0.0', () => {
  const ip = Object.values(networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal)?.address ?? '127.0.0.1';
  const qr = [...pairing.keys()][0];
  console.log(`[mock] Helper v1 on http://${ip}:${PORT}/v1  (protocol ${PROTO})`);
  console.log(`[mock] QR payload: ${JSON.stringify({ v: 1, helper_id: HELPER_ID, host: ip, port: PORT, pairing_token: qr, fp: null })}`);
  console.log('[mock] manual code: 246810');
});
