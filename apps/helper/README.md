# TurantPhoto PC Helper (Windows) — protocol v1

Windows tray app for **USB / non-Wi-Fi printers**. The phone sends the exact-size sheet PDF; the Helper prints it
silently at 100 % on the chosen printer, reports Hindi status, deletes the PDF. Wi-Fi printers print straight from the
phone over IPP and never touch the Helper.
Specs: `pc-helper-build-spec.md` (Helper internals win) + `printer-helper-final-architecture.md` (routing).
Phone client: `apps/mobile/src/lib/helper.ts` · mock for phone testing without a PC: `npx tsx apps/mobile/scripts/mock-helper.ts`.

## Build (Dev is on Linux → GitHub Actions, `.github/workflows/build-helper.yml`, `windows-latest`)
Fetch SumatraPDF 3.5.2 portable (pinned SHA256) → app icons → `cargo test` → per-user NSIS installer → artifact
(+ release asset on `helper-v*` tags).
```bash
git tag helper-v0.1.0 && git push origin helper-v0.1.0
```

## Layout
- `ui/` — one Hindi screen (index.html, app.js, style.css)
- `src-tauri/tauri.conf.json` — NSIS currentUser, WebView2 bootstrapper, SumatraPDF as a resource; `windows/hooks.nsh` firewall rule (Private profile, Helper exe only)
- `src-tauri/src/`: `lib.rs` tray green/yellow/red + window + autostart + single instance · `server.rs` LAN API (+tests) ·
  `queue.rs` FIFO worker, state machine, spooler confirmation, privacy sweeper · `printers.rs` spooler via PowerShell
  PrintManagement + SumatraPDF · `pairing.rs` one-time token/code, SHA-256 device tokens, 5-try lock · `db.rs` SQLite ·
  `errors.rs` reason → Hindi · `discovery.rs` mDNS · `testpdf.rs` calibration sheet · `hub.rs` shared state
- Data: `%LOCALAPPDATA%\TurantPhotoHelper\data` (helper.db, logs/ 14 days, tmp/ sheets while printing)

## LAN API v1 — `http://<lan-ip>:47821/v1` (first free port 47821–47830; QR + mDNS carry it)
Auth everywhere except `/health`, `/pair`: `Authorization: Bearer <device_token>`. Errors: `{error, message_hi}`.

| Endpoint | Response |
|---|---|
| `GET /health` (no auth) | `{helper_id, helper_version, protocol_version: 1, uptime_s, queue_length}` |
| `POST /pair {pairing_token, device_id, shop_id, device_name}` | `{device_token, helper_id, protocol_version, helper_version}` |
| `GET /printers` | `[{name, is_default, status, status_reason, paper_sizes[], laser}]` (virtual printers hidden) |
| `GET/POST /profile` | profile JSON (spec §7.2) → `{profile_id, saved}` |
| `GET /status` | `{printer_name, ready, reason, message_hi, warnings, queue_length}` |
| `POST /jobs` multipart `metadata` + `sheet` (≤5 MB), header `X-Turant-Protocol: 1` | `202 {job_id, state, position, …}` |
| `GET /jobs/{id}` | `{job_id, state, reason, message_hi, warnings, position, created_at, finished_at}` |
| `POST /jobs/{id}/resume` | held → printing (same spooler job watched) |
| `POST /jobs/{id}/reprint` | new job, same sheet while still kept; else 404 → phone re-sends |
| `DELETE /jobs/{id}` | `{cancelled:true}` while queued, else `409 already-printing` |

`metadata`: `{job_id, idempotency_key (UUIDs), profile_id, printer_name, paper: 4x6|a4, media, quality, borderless,
copies 1–10, calibration, sheet_sha256, created_at}`.
- Same key → existing job (200), never printed twice. SHA/`%PDF-` mismatch → `422 sheet-corrupt`; unknown paper →
  `422 wrong-paper`; printer missing → `404 printer-not-found`; >20 waiting → `429 queue-full`; newer protocol → `426 helper-update-needed`.
- Pairing QR `{"v":1,"helper_id","host","port","pairing_token","helper_name","cert_fingerprint":null}`; token 32 B base64url,
  10 min, one-time; 6-digit code same rules; 5 wrong → 5 min lock; max 5 phones; only sha256(device_token) stored; revoke → 401.

States: `queued → printing → done` · `→ held(media-empty|door-open|paused|printer-offline) → printing | failed` ·
`→ failed(media-jam|driver-fail|…)` never auto-retried · `→ unknown(print-timeout|interrupted)` → phone asks "Print aaya tha?" · `queued → cancelled`.

## Printing (silent, exact size)
- The PDF page is already the physical paper size, always **portrait** (the phone rotates landscape layouts
  itself), with calibration applied. It has `/PrintScaling /None`.
- Bundled portable SumatraPDF (check the GPL obligations, or use PDFium + the Win32 print API):
  `SumatraPDF.exe -print-to "<printer>" -print-settings "noscale,paper=<driver paper name>,bin=auto" -silent TurantPhoto-xxxxxxxx.pdf`
  (driver paper name picked from the printer's own list; one spooler job per copy, each confirmed)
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

## Always on, paired once (v0.2)
- **Starts with Windows**: autostart entry (on by default, re-applied every launch unless turned off in the window) + installer
  scheduled task `TurantPhoto Helper Watchdog` that re-launches `--hidden` every 5 min if it is not running (single-instance: no-op otherwise, never opens a window).
- **Never re-pair**: device tokens don't expire; data survives reinstall (`%LOCALAPPDATA%\TurantPhotoHelper\data`).
  Port is **sticky** (last bound port saved in meta, tried first). LAN IP is chosen by ranking adapters (Wi-Fi/Ethernet private
  ranges first; Hyper-V/VirtualBox/VMware/WSL/VPN last). QR carries `hosts` (all IPs, best first). Phone re-finds the PC by
  `helper_id` on IP or port change (same host other ports → /24 sweep), and mDNS is refreshed within 15 s of an IP change.
- **Self-healing**: LAN API restarts on failure (5 s); print queue and sweeper are supervised (panic → job `unknown`, restart in 2 s);
  poisoned locks are recovered.

## Installer and Windows warnings
| Warning | Cause | Fix |
|---|---|---|
| "Windows protected your PC" (SmartScreen) | unsigned exe, no download reputation | **sign** the installer (CI supports Azure Trusted Signing or a .pfx OV certificate — see workflow secrets); reputation then builds with downloads. Also submit the signed exe at https://www.microsoft.com/wdsi/filesubmission as "software developer". |
| UAC "Unknown publisher" | unsigned | same — signing shows "TurantPhoto" |
| Firewall "Allow access?" popup | per-user install can't add a rule | installer is **per-machine** (one UAC prompt) and adds a rule: Helper exe only, local subnet only, all profiles (Wi-Fi marked Public no longer blocks phones) |
| "App is running, close it" on update | old Helper still in tray | pre-install hook closes it |
| Defender flags SumatraPDF | rare heuristic hit on bundled exe | signed installer + file submission; Sumatra is pinned by SHA-256 |

Release: `git tag helper-v0.2.0 && git push origin helper-v0.2.0` → installer attached to the GitHub release (or run the workflow manually and download the artifact).

## Still open (after the spikes)
- Spike A on a real USB printer (ruler 35×45 ± 0.5 mm, exit codes) — then SumatraPDF (GPLv3) vs PDFium decision by Dev.
- Auto-update (signed manifest, idle-only), log-zip support button, code signing.
- DEVMODE check covers paper size only (`Get-PrintConfiguration`); media/quality need `DocumentPropertiesW`.
