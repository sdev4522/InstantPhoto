// Mock Windows Helper implementing protocol v1 (pc-helper-build-spec.md §5, apps/helper/README.md)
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

type Job = { job_id: string; key: string; state: 'queued' | 'printing' | 'held' | 'done' | 'failed' | 'unknown' | 'cancelled'; reason?: string | null; message_hi?: string | null; warnings?: string[]; copies: number };
const jobs = new Map<string, Job>(); // by idempotency_key
let failOnce = process.env.MOCK_FAIL || '';
let prints = 0;

const HI: Record<string, string> = {
  unauthorized: 'फ़ोन फिर से जोड़ो, QR स्कैन करो', 'bad-pairing-token': 'QR पुराना है, कंप्यूटर पर नया QR दिखाओ',
  'sheet-corrupt': 'फोटो फ़ाइल में दिक्कत आई, फिर भेजो', 'wrong-paper': 'गलत पेपर लगा है', 'media-empty': 'पेपर खत्म है, 4×6 पेपर डालो',
  'media-jam': 'पेपर अटका है, प्रिंटर से आराम से निकालो', 'helper-update-needed': 'कंप्यूटर वाला Helper अपडेट करो',
  'not-found': 'यह प्रिंट नहीं मिला', 'already-printing': 'प्रिंट शुरू हो चुका है, अब रद्द नहीं होगा', 'printer-not-found': 'चुना हुआ प्रिंटर नहीं मिल रहा',
};
const err = (res: ServerResponse, code: number, error: string) => send(res, code, { error, message_hi: HI[error] ?? error });
const send = (res: ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};
const read = (req: IncomingMessage) => new Promise<Buffer>((r) => { const c: Buffer[] = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });

function advance(j: Job) {
  setTimeout(() => {
    j.state = 'printing';
    setTimeout(() => {
      if (failOnce === 'PAPER_OUT') { failOnce = ''; j.state = 'held'; j.reason = 'media-empty'; j.message_hi = HI['media-empty']; return; }
      if (failOnce === 'JAM') { failOnce = ''; j.state = 'failed'; j.reason = 'media-jam'; j.message_hi = HI['media-jam']; return; }
      j.state = 'done'; prints++; j.reason = null; j.message_hi = null;
      j.warnings = ['ink-low'];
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

  if (path === '/v1/health') return send(res, 200, { helper_id: HELPER_ID, helper_version: '0.1.0-mock', protocol_version: PROTO, uptime_s: Math.round(process.uptime()), queue_length: [...jobs.values()].filter((j) => j.state === 'queued' || j.state === 'printing').length });

  if (path === '/v1/pair' && req.method === 'POST') {
    const b = JSON.parse((await read(req)).toString() || '{}');
    const exp = pairing.get(b.pairing_token);
    if (!exp || exp < Date.now()) return err(res, 403, 'bad-pairing-token');
    pairing.delete(b.pairing_token); // one-time
    const device_token = randomBytes(24).toString('hex');
    devices.set(hash(device_token), { device_id: b.device_id, name: b.device_name });
    console.log(`[mock] paired device ${b.device_name} (${b.device_id}) shop=${b.shop_id}`);
    return send(res, 200, { device_token, helper_id: HELPER_ID, protocol_version: PROTO, helper_version: '0.1.0-mock' });
  }

  if (!authed()) return err(res, 401, 'unauthorized');

  // Virtual printers (PDF/XPS/OneNote/Fax) are hidden by the real Helper.
  if (path === '/v1/printers') return send(res, 200, [
    { name: 'EPSON L805 Series', is_default: true, status: 'ready', status_reason: null, paper_sizes: ['A4', '4 x 6 in (Borderless)', '4 x 6 in'], laser: false },
    { name: 'Canon G3010 series', is_default: false, status: 'offline', status_reason: 'printer-offline', paper_sizes: ['A4', '10x15cm(4x6)'], laser: false },
  ]);
  if (path === '/v1/profile' && req.method === 'POST') {
    const b = JSON.parse((await read(req)).toString() || '{}');
    console.log(`[mock] profile saved: ${b.printer_name} ${b.paper} scale=${b.scale_correction}`);
    return send(res, 200, { profile_id: b.profile_id || 'p-mock', saved: true });
  }
  if (path === '/v1/status') return send(res, 200, { printer_name: 'EPSON L805 Series', ready: true, reason: null, message_hi: null, warnings: ['ink-low'], queue_length: 0 });

  if (path === '/v1/jobs' && req.method === 'POST') {
    const body = await read(req);
    const form = await new Request('http://x', { method: 'POST', headers: { 'content-type': String(req.headers['content-type']) }, body }).formData();
    const meta = JSON.parse(String(form.get('metadata') ?? form.get('meta') ?? '{}'));
    const sheet = form.get('sheet');
    if (Number(req.headers['x-turant-protocol'] ?? 1) > PROTO) return err(res, 426, 'helper-update-needed');
    const prev = jobs.get(meta.idempotency_key);
    if (prev) { console.log(`[mock] duplicate ${meta.idempotency_key} → existing job, NOT printed again`); return send(res, 200, prev); }
    if (!(sheet instanceof Blob)) return err(res, 422, 'sheet-corrupt');
    const bytes = Buffer.from(await sheet.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== meta.sheet_sha256) return err(res, 422, 'sheet-corrupt');
    if (bytes.subarray(0, 5).toString() !== '%PDF-') return err(res, 422, 'sheet-corrupt');
    if (!['4x6', 'a4'].includes(meta.paper)) return err(res, 422, 'wrong-paper'); // unknown paper → reject, never guess a size
    writeFileSync(`${OUT}/${meta.job_id}.pdf`, bytes);
    const j: Job = { job_id: meta.job_id, key: meta.idempotency_key, state: 'queued', reason: null, message_hi: null, warnings: [], copies: meta.copies ?? 1 };
    jobs.set(meta.idempotency_key, j);
    console.log(`[mock] job ${meta.job_id} paper=${meta.paper} media=${meta.media} quality=${meta.quality} printer="${meta.printer_name}" calibration=${!!meta.calibration} ${bytes.length}B`);
    advance(j);
    return send(res, 202, j);
  }

  const m = path.match(/^\/v1\/jobs\/([^/]+)(\/(resume|reprint))?$/);
  const j = m && [...jobs.values()].find((x) => x.job_id === decodeURIComponent(m[1]));
  if (m && !j) return err(res, 404, 'not-found');
  if (j && req.method === 'GET' && !m![2]) return send(res, 200, j);
  if (j && req.method === 'DELETE') {
    if (j.state !== 'queued') return err(res, 409, 'already-printing');
    j.state = 'cancelled';
    return send(res, 200, { cancelled: true });
  }
  if (j && m![3] === 'resume') { j.state = 'queued'; j.reason = null; j.message_hi = null; advance(j); return send(res, 200, j); }
  err(res, 404, 'not-found');
}).listen(PORT, '0.0.0.0', () => {
  const ip = Object.values(networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal)?.address ?? '127.0.0.1';
  const qr = [...pairing.keys()][0];
  console.log(`[mock] Helper v1 on http://${ip}:${PORT}/v1  (protocol ${PROTO})`);
  console.log(`[mock] QR payload: ${JSON.stringify({ v: 1, helper_id: HELPER_ID, host: ip, port: PORT, pairing_token: qr, helper_name: 'MOCK-PC', cert_fingerprint: null })}`);
  console.log('[mock] manual code: 246810');
});
