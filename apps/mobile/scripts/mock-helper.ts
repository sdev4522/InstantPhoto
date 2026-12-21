// Mock Windows Helper implementing contract v2 (apps/helper/README.md) for testing the app without a PC/printer.
// Run: npx tsx scripts/mock-helper.ts [port]   env: MOCK_FAIL=PAPER_OUT|JAM (first job only)  MOCK_OUT=/dir (saves PDFs)
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';

const PORT = Number(process.argv[2] || 47821);
const TOKEN = 'mock-token-123';
const CODE = '246810';
const HELPER_ID = 'helper-mock-1';
const OUT = process.env.MOCK_OUT || '/tmp/mock-helper';
mkdirSync(OUT, { recursive: true });

type Job = { job_id: string; status: 'queued' | 'printing' | 'held' | 'done' | 'failed'; error_code?: string; warnings?: string[]; printed: number; copies: number };
const jobs = new Map<string, Job>();
let failOnce = process.env.MOCK_FAIL || '';
export const stats = { prints: 0 };

const send = (res: import('node:http').ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

function advance(j: Job) {
  // queued → printing → done, unless a simulated printer problem holds/fails it
  setTimeout(() => {
    j.status = 'printing';
    setTimeout(() => {
      if (failOnce === 'PAPER_OUT') { failOnce = ''; j.status = 'held'; j.error_code = 'PAPER_OUT'; return; }
      if (failOnce === 'JAM') { failOnce = ''; j.status = 'failed'; j.error_code = 'JAM'; return; }
      j.status = 'done'; j.printed++; stats.prints++;
      j.warnings = ['INK_LOW'];
      console.log(`[mock] PRINTED ${j.job_id} copies=${j.copies} (total physical prints: ${stats.prints})`);
    }, 400);
  }, 200);
}

createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const url = req.url || '/';
    console.log(`[mock] ${new Date().toLocaleTimeString()} ${req.socket.remoteAddress} ${req.method} ${url}`);
    if (url === '/pair' && req.method === 'POST') {
      const { code } = JSON.parse(body || '{}');
      return code === CODE ? send(res, 200, { token: TOKEN, helper_id: HELPER_ID }) : send(res, 403, { error_code: 'BAD_CODE' });
    }
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(res, 401, { error: 'unauthorized' });
    if (url === '/status') return send(res, 200, { ok: true, helper_id: HELPER_ID, version: 'mock', printer: 'EPSON L805 Series' });
    if (url === '/printers') return send(res, 200, { printers: [{ name: 'EPSON L805 Series', is_default: true, status: 'ready' }, { name: 'HP LaserJet M1005', status: 'ready' }] });
    if (url === '/jobs' && req.method === 'POST') {
      const j = JSON.parse(body);
      const existing = jobs.get(j.job_id);
      if (existing) return send(res, 200, existing); // idempotent: never print twice
      const pdf = Buffer.from(j.pdf_base64, 'base64');
      if (pdf.subarray(0, 5).toString() !== '%PDF-') return send(res, 400, { error_code: 'BAD_PDF' });
      writeFileSync(`${OUT}/${j.job_id}.pdf`, pdf);
      const job: Job = { job_id: j.job_id, status: 'queued', printed: 0, copies: j.copies };
      jobs.set(j.job_id, job);
      console.log(`[mock] accepted ${j.job_id} paper=${j.paper} printer=${j.printer_name} media=${j.profile?.media} ${pdf.length}B`);
      advance(job);
      return send(res, 202, job);
    }
    const m = url.match(/^\/jobs\/([^/]+)(\/(resume|cancel))?$/);
    if (m) {
      const j = jobs.get(decodeURIComponent(m[1]));
      if (!j) return send(res, 404, { error_code: 'UNKNOWN' });
      if (m[3] === 'resume' && j.status === 'held') { j.status = 'queued'; j.error_code = undefined; advance(j); }
      if (m[3] === 'cancel') { j.status = 'failed'; j.error_code = 'UNKNOWN'; }
      return send(res, 200, j);
    }
    send(res, 404, {});
  });
}).listen(PORT, () => console.log(`[mock] helper on :${PORT} token=${TOKEN} code=${CODE}`));
