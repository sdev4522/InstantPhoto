# TurantPhoto PC Helper — protocol v1

Source of truth: `printer-helper-final-architecture.md` §4–§5, §7, §9 (repo root).
Route H = USB / non-Wi-Fi printers. Wi-Fi printers are printed straight from the phone over IPP (Route W)
and never touch the Helper. The phone client is `apps/mobile/src/lib/helper.ts`. A mock is in
`apps/mobile/scripts/mock-helper.ts`.

**App:** Tauri tray app (Rust + webview), built on GitHub Actions `windows-latest`.
- Per-user installer (no admin), auto-start, Windows 10 1809+.
- Hindi UI with one screen: status, chosen printer, QR, "Test print", and "Phone hatao" (revoke a device).

## Transport
- `http://<lan-ip>:47821/v1`. Bind to LAN interfaces only; the installer adds a private-network firewall rule.
- Announce mDNS `_turantphoto._tcp` with TXT `helper_id`, `version`. Re-announce after waking from sleep.
- MVP is HTTP + token. Phase 2 adds TLS with a self-signed cert, pinned by the fingerprint in the QR (`fp`).
- Every endpoint except `/health` and `/pair` needs `Authorization: Bearer <device_token>`. Without it → `401`.

## Pairing (§5.1)
1. The QR code shows `{"v":1,"helper_id","host","port","pairing_token","fp"}`.
   - The pairing token is one-time and expires after 10 minutes.
   - The same screen shows a 6-digit code for manual entry; it is also one-time.
2. `POST /v1/pair {pairing_token, device_id, shop_id, device_name}` → `{device_token, helper_id}`.
   Bad or expired token → `403 {error_code:"BAD_CODE"}`.
3. Store only `sha256(device_token)` per device. Revoking a device on the PC deletes it, and that phone then gets `401`.
4. On an IP change the phone finds the same `helper_id` on the LAN and keeps its token. No re-pairing.

## Endpoints (§5.2)
| Method | Path | Response |
|---|---|---|
| GET | `/health` (no auth) | `{helper_id, version, protocol_version: 1, uptime, queue}` |
| POST | `/pair` (no auth) | see Pairing |
| GET | `/printers` | `{printers:[{name, is_default, status, papers}]}` from `EnumPrinters` |
| GET | `/status` | `{printer, ready, code?, warnings?}` for the chosen printer |
| POST | `/jobs` | multipart: `meta` (JSON) + `sheet` (application/pdf) → `202` job |
| GET | `/jobs/:id` | `{job_id, status: queued\|printing\|held\|done\|failed, error_code?, message?, warnings?}` |
| POST | `/jobs/:id/resume` | held job continues after the operator fixed the printer |
| POST | `/jobs/:id/reprint` | same sheet again (phone decides free/paid) |
| DELETE | `/jobs/:id` | cancel if not printing yet, else `409` |

`meta`:
```json
{ "job_id": "uuid", "idempotency_key": "uuid", "profile_id": "uuid", "printer_name": "EPSON L805 Series",
  "paper": "4x6", "media": "glossy", "quality": "high", "copies": 1,
  "sheet_sha256": "hex", "created_at": "2026-12-22T10:15:00+05:30" }
```
- **Idempotency:** a repeated `idempotency_key` returns the existing job (`200`) and never prints again.
  Keep keys for ≥24 h.
- `sha256(sheet)` ≠ `sheet_sha256`, or the sheet is not `%PDF-` → `400 BAD_PDF` (never print half an upload).
- `paper` the Helper does not know → `400 WRONG_PAPER`. Unknown extra fields are ignored. Never guess a size.
- Ack within 5 s. The phone retries with the same key after 5 s and 15 s, then queues the job offline.
- `protocol_version` mismatch → the phone shows "Helper update karo". A newer phone job the Helper can't
  satisfy → `426 HELPER_OUTDATED`.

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

## Queue, reliability, privacy (§4.3, §9)
- FIFO per printer, one job at a time. Persist jobs on disk (SQLite) with their status.
- Keep `job_id` → status for at least 24 h, for idempotency across phone retries and app restarts.
- Crash or restart while a job was `printing` → mark it `failed` with `INTERRUPTED`. Never reprint silently.
- Auto-start on boot. The tray icon is green when it is ready and red on a printer error. Use a watchdog to restart.
- Delete the sheet PDF right after it prints. The DB keeps metadata + hash only. Logs never contain the photo or the customer's name.
- Lost contact while printing → the phone marks the job `unknown` and asks the operator "Print aaya?". It never resends on its own.
