# TurantPhoto Windows Helper — LAN contract v2

Source of truth for the phone ↔ PC protocol (spec: `printer-architecture.md` §2A, §5–§7).
The phone side is `apps/mobile/src/lib/helper.ts` + `print-job.ts`. A runnable reference
implementation for testing is `apps/mobile/scripts/mock-helper.ts` (`npx tsx scripts/mock-helper.ts`).
**Status:** contract + mock only. The real Tauri tray app is not built yet (needs a Windows/Rust toolchain,
via a `windows-latest` CI runner).

## Transport
- HTTP on the LAN, port **47821** (fallback: any port, put it in the QR code). Optional mDNS `_turantphoto._tcp`.
- Auth: `Authorization: Bearer <token>` on every call except `POST /pair`.
- Photos never leave the phone; only the final sheet **PDF** is sent. Delete it after printing (DPDP/privacy).
  Logs contain metadata only.
- If the PC's IP changes, the phone scans its /24 for `/status` that accepts its token and returns the same
  `helper_id`. So `helper_id` must be stable per install.

## Pairing
- QR code: `turantphoto://pair?host=<lan-ip>&port=47821&token=<random 32+ chars>&id=<helper_id>`
- Manual: the tray window shows the IP and a **6-digit code** (rotates every 10 min, single use).
  `POST /pair {"code":"123456"}` → `200 {"token","helper_id"}` | `403`.

## Endpoints
| Method | Path | Response |
|---|---|---|
| GET | `/status` | `{ ok: true, helper_id, version, printer: "<default photo printer>" }` |
| GET | `/printers` | `{ printers: [{ name, is_default, status }] }` from `EnumPrinters`; `status` ∈ ready, offline, paper_out, jam, door_open, paused, error |
| POST | `/jobs` | body `{ job_id, pdf_base64, paper: "4x6"|"a4", copies, printer_name, profile: { media, quality, borderless } }` → **ack within 5 s**: `202 {job_id,status:"queued"}`. **Same `job_id` again → `200` with the existing job, never print twice.** `400 {error_code:"BAD_PDF"}` if it is not a PDF. |
| GET | `/jobs/:id` | `{ job_id, status, error_code?, message?, warnings? }` |
| POST | `/jobs/:id/resume` | held job: the operator fixed the printer → continue (same job, no new sheet) |
| POST | `/jobs/:id/cancel` | cancel the spooler job, mark it `failed` |

`status`: `queued → printing → done | failed | held`. Use `held` when the spooler can continue after an
operator action (paper out, door open, paused); use `failed` when the sheet must be reprinted (jam).
The phone never auto-retries a printer-side failure.

`error_code`: `PAPER_OUT, JAM, OFFLINE, DOOR_OPEN, PAUSED, NO_INK, PRINTER_NOT_FOUND, DRIVER_FAIL, INTERRUPTED, BAD_PDF, UNKNOWN`.
`warnings`: `INK_LOW, PAPER_LOW` (informational only; never stop the print).

## Printing (silent, exact size)
- The PDF page is already the physical paper size, always **portrait** (the phone rotates landscape layouts
  itself), with calibration applied. It has `/PrintScaling /None`.
- Bundled portable SumatraPDF (check the GPL obligations, or use PDFium + the Win32 print API):
  `SumatraPDF.exe -print-to "<printer_name>" -print-settings "noscale,<copies>x,paper=<4x6|A4>" -silent sheet.pdf`
  **Never** use `fit` or `shrink`.
- Exit codes: `0` → watch the spooler job, `4` → `PRINTER_NOT_FOUND`, `5` → `DRIVER_FAIL`, any other → `UNKNOWN`.
- Spooler status from `PRINTER_INFO_2.Status` and the job status, mapped to error codes:

  | Spooler flag | Error code |
  |---|---|
  | `PAPER_OUT` / `PAPER_PROBLEM` | `PAPER_OUT` (held) |
  | `PAPER_JAM` | `JAM` (failed) |
  | `OFFLINE` / `NOT_AVAILABLE` | `OFFLINE` |
  | `DOOR_OPEN` | `DOOR_OPEN` (held) |
  | `PAUSED` | `PAUSED` (held) |
  | `NO_TONER` | `NO_INK` |
  | `TONER_LOW` | `INK_LOW` warning |
- Before each job, read the printer's DEVMODE. If media, quality or scaling differ from the profile, add a
  warning (the operator sets them once in the driver: Photo Paper Glossy, High, Actual size).

## Queue and reliability
- FIFO per printer, one job at a time. Persist jobs on disk (SQLite) with their status.
- Keep `job_id` → status for at least 24 h, for idempotency across phone retries and app restarts.
- Crash or restart while a job was `printing` → mark it `failed` with `INTERRUPTED`. Never reprint silently.
- Auto-start on boot. The tray icon is green when it is ready and red on a printer error. Use a watchdog to restart.
