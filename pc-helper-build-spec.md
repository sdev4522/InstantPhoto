# TurantPhoto PC Helper — Precise Build Spec (Claude ke liye)

**Status:** App 99% built, photo results good, Wi-Fi route alag doc me hai. Ye spec sirf **PC Helper** ke liye hai — non-Wi-Fi (USB) printer ke liye Windows tray app jo phone se sheet PDF lekar **bina print dialog, exact size, silent print** kare.
**Companion docs:** `printer-helper-final-architecture.md` (final routing + phone↔Helper protocol summary), `printer-architecture.md` (compatibility matrix). Conflict ho to ye spec Helper ke andar ke implementation par jeetegi, routing par final architecture jeetega.
**Dev ka setup:** Linux (Mi Notebook Ultra), iPhone hai, Android/Windows machine nahi. Helper ka Windows build **GitHub Actions `windows-latest`** se hoga, asli test CSC shop ke PC + printer par.

**Ek line me Helper:** Shop PC par ek chhota tray app. Phone QR scan karke pair hota hai. Phone sheet PDF bhejta hai. Helper chune hue USB printer par 100% size silent print karta hai, status Hindi me phone ko wapas deta hai, PDF delete kar deta hai. Bas. Helper photo edit nahi karta, sheet nahi banata, cloud se baat nahi karta (update check chhod kar).

---

## 0. Non-negotiables (pehle ye lock karo)

1. **Print dialog kabhi nahi.** Ek tap phone par → print bahar. Dialog aaya matlab Helper fail.
2. **Size 100% / Actual Size hamesha.** Fit / Shrink / "Fit picture to frame" kabhi nahi. Final photo **35 ± 0.5mm × 45 ± 0.5mm**, ruler se naapa hua.
3. **Double print zero.** Network retry, app restart, PC restart — kisi se bhi same job dobara na chhape. Idempotency key har job par.
4. **Photo PC par padi na rahe.** Print done/fail ke baad sheet PDF turant delete. Logs/DB me photo ya customer naam kabhi nahi, sirf metadata.
5. **LAN only.** Helper internet se reachable nahi hona chahiye. Sirf same Wi-Fi/hotspot wala paired phone baat kare.
6. **Operator ko technical choice nahi.** Hindi UI, bade font, ek screen. "IP", "port", "driver" jaise shabd UI me nahi (manual fallback screen chhod kar, wahan bhi Hindi me samjhaya hua).
7. **Helper crash ho to khud uth jaye.** Auto-start on boot + watchdog restart. CSC wala Helper band karke bhool jayega — tray icon hamesha dikhe, status rang se samjhe.

---

## 1. Tech stack (exact)

| Layer | Choice | Kyun / note |
|---|---|---|
| Shell | **Tauri v2** (Rust + system WebView2) | Installer ~5–10MB, RAM kam, purane CSC PC par chalega. Electron nahi (100MB+, slow). |
| UI | Ek hi HTML page, vanilla JS ya React (jo app team ko easy) | Sirf status + QR + printer naam + 3 button. Framework heavy mat karo. Hindi font: system font + bundled Noto Sans Devanagari subset agar WebView2 me Devanagari toote. |
| HTTP server | Rust `axum` (tokio) | LAN API. Bind `0.0.0.0:<port>` lekin firewall + token auth (section 9). |
| Discovery | `mdns-sd` crate, service `_turantphoto._tcp.local.` | Phone bina IP likhe Helper dhundhe. TXT: `helper_id`, `v` (protocol), `name` (shop PC naam). |
| DB | SQLite (`rusqlite`, bundled) | Queue + paired devices + profile + settings. Ek file, backup easy. |
| Silent print | Bundled portable **SumatraPDF** (section 6) | Proven silent print + exit codes. License note section 6.3 — pehle padho. |
| Windows API | `windows` crate (Microsoft official) | Spooler: `EnumPrintersW`, `GetPrinterW`, `EnumJobsW`, DEVMODE read. |
| QR generation | `qrcode` crate → PNG/SVG data URI UI ko | Pairing QR (section 5). |
| Logging | `tracing` + `tracing-appender` (daily rotation) | Section 11. |
| Auto-update | Tauri updater plugin, signed manifest | Section 10. Update print ke beech kabhi nahi. |
| Installer | Tauri NSIS bundler, **per-user install** | Admin rights bina install (section 3). |

**Windows support:** Windows 10 1809+ aur Windows 11. WebView2 runtime Win11 me inbuilt, Win10 ke naye updates me bhi aam taur par hai; installer me WebView2 bootstrapper rakho taaki na ho to khud install ho jaye (internet chahiye us ek baar — guide me likho). 32-bit Windows support **nahi** (CSC PC lagbhag sab 64-bit; scope rakho saaf).

**Repo structure:**
```
turantphoto-helper/
├─ src-tauri/
│  ├─ src/
│  │  ├─ main.rs          # entry, single-instance, tray, autostart
│  │  ├─ server.rs        # axum LAN API (section 5)
│  │  ├─ pairing.rs       # QR token, device token hash/verify
│  │  ├─ discovery.rs     # mDNS announce
│  │  ├─ printers.rs      # spooler list/status/DEVMODE (windows crate)
│  │  ├─ print_engine.rs  # SumatraPDF invoke + exit code map
│  │  ├─ queue.rs         # job state machine, FIFO per printer
│  │  ├─ db.rs            # SQLite schema + migrations
│  │  ├─ errors.rs        # reason codes → Hindi (section 8)
│  │  └─ updater.rs       # update check, idle-only apply
│  ├─ binaries/           # SumatraPDF.exe (bundled, section 6)
│  ├─ icons/
│  └─ tauri.conf.json
├─ ui/                    # ek page Hindi UI
└─ .github/workflows/build-windows.yml
```

---

## 2. App behaviour (roz ka scene)

### 2.1 Start
- PC boot → Helper auto-start, **window nahi khulegi**, sirf tray icon. Pehli baar (pairing nahi hua) window khule QR ke saath.
- Single instance: dobara launch ho to purani window saamne aaye, dusra process na bane (Tauri single-instance plugin).
- Server port: fixed range me se pehla free — default **47821**, busy ho to 47822…47830 try, jo mila wahi mDNS + QR me jaye. Port hardcode ek hi mat rakho, CSC PC par kuch bhi chal raha hota hai.
- mDNS announce start ke saath, network badle (Wi-Fi reconnect, sleep se wake) par re-announce.

### 2.2 Tray icon
- **Green** = printer ready, phone paired. **Yellow** = printer dikkat (offline/paper/ink) ya phone paired nahi. **Red** = Helper server band/crash-recovery mode.
- Right-click menu (Hindi): "Helper kholo", "Test print", "Phone jodo (QR)", "Band karo". Band karne par confirm: "Helper band karne se phone se print nahi hoga. Pakka band karein?"
- Left-click → main window.

### 2.3 Main window (ek screen, Hindi, bada font ≥16px)
Upar se neeche:
1. Bada status: "✓ Print ke liye ready hai" (green) / "⚠ Printer band hai, on karo" (yellow) — wajah Hindi me.
2. Chuna hua printer naam + "Printer badlo" button (list se choose, section 7.1).
3. Pairing QR (phone paired nahi hai to bada; paired hai to chhota + "Naya phone jodo" button).
4. Paired phone list: naam + "Hatao" (revoke) har ek par.
5. Aaj ke print count + last job status ("Aakhri print: ho gaya ✓ / fail — paper khatam tha").
6. Neeche chhota: version, "Update check karo" button, "Madad" (Hindi guide link/QR).
Window band (X) = tray me chhupa, app band nahi. Ye baat pehli baar tooltip me batao: "Helper neeche chhupa hai, print chalta rahega."

### 2.4 Watchdog / crash recovery
- Main process crash → Tauri sidecar-style watchdog ya Windows Task Scheduler restart policy se auto-restart (installer me scheduled task: logon par start + crash par 1 min me restart, max 3 baar/10 min taaki loop na bane).
- Restart par queue DB padho: `printing` state wala aadha job **chupchaap dobara mat chhaapo** — state `unknown` karo, phone ko batao, operator confirm kare "Print aaya tha?" (final architecture section 7 wala rule yahan bhi).
- PC sleep: setup guide me Hindi step "Computer ko sleep par mat rakho" (power setting screenshot). Wake par mDNS re-announce + printer status refresh.

---

## 3. Installer

- **NSIS per-user installer** (`installMode: currentUser` Tauri config me) — admin password bina install, kyunki CSC PC par operator ke paas admin rights aksar nahi hote. Install path: `%LOCALAPPDATA%\TurantPhotoHelper\`.
- Installer kare: app + SumatraPDF binary copy, desktop shortcut "TurantPhoto Helper", Start Menu entry, auto-start registry (`HKCU\...\Run`) ya scheduled task, **Windows Firewall inbound rule sirf private network profile par, sirf Helper exe ke liye** (firewall prompt aaye to operator confuse hoga — rule installer me pehle se banao; per-user install me firewall rule ke liye admin lag sakta hai, to fallback: pehle launch par Windows ka apna "Allow access" dialog aaye to guide me screenshot ke saath "Allow dabao" step rakho. Dono path test karo asli CSC PC par.)
- **Code-signing:** MVP me unsigned chalega lekin SmartScreen "Windows protected your PC" aayega. Hindi guide me screenshot step: "More info → Run anyway". Signing certificate baad me (revenue aane par EV/OV cert) — tab tak ye friction validation me note karo, chhupao mat.
- Uninstall: app + shortcut + autostart + firewall rule hate; DB/logs `%LOCALAPPDATA%\TurantPhotoHelper\data\` me rakho aur uninstall par puche bina delete mat karo (reinstall par pairing bachi rahe) — ya saaf likho guide me.
- Installer size target < 25MB (SumatraPDF portable ~8MB samet). WhatsApp se bhejne layak rakho — CSC wala download aise hi karega.

---

## 4. Discovery (phone Helper ko kaise dhundhe)

1. **mDNS (main):** Helper `_turantphoto._tcp.local.` announce kare, TXT records: `helper_id=<uuid>`, `v=1` (protocol version), `name=<PC naam>`. Phone browse karke helper_id match kare (pairing ke baad), IP badle (DHCP) to bhi reconnect bina re-pairing.
2. **QR (pairing ke time):** QR me host + port hai, mDNS fail ho (kuch router multicast rokte hain) to bhi pair ho jaye.
3. **Manual IP (fallback):** Helper window par bada bada likha ho: "Phone me ye number likho: 192.168.1.35" — operator phone app me wahi daale. Hindi label, "IP address" shabd chhota saath me bracket me.
4. **Hotspot case:** PC par internet nahi, phone hotspot + PC usse connect — ye CSC me aam hai. Helper us interface par bhi bind/announce kare. Setup guide me ye case alag se.
5. Router me DHCP reservation / static IP ki salah guide me (optional, mandatory nahi — mDNS sambhal lega).

---

## 5. Pairing + LAN API (precise contract)

### 5.1 Pairing flow
1. Helper pehli baar khule (ya "Naya phone jodo" dabaye) → one-time **pairing token** bane: 32 byte random, base64url, **10 minute expiry**, ek baar use hote hi khatam. Naya QR bane to purana token invalid.
2. QR payload (JSON):
```json
{
  "v": 1,
  "helper_id": "uuid-v4",
  "host": "192.168.1.35",
  "port": 47821,
  "pairing_token": "…",
  "helper_name": "SHOP-PC",
  "cert_fingerprint": "sha256:…"
}
```
`cert_fingerprint` abhi se rakho (phase-2 TLS pinning ke liye), MVP me HTTP LAN + token chalega.
3. Phone QR scan → `POST /v1/pair`:
```json
{ "pairing_token": "…", "device_id": "uuid", "shop_id": "…", "device_name": "Operator Phone" }
```
4. Helper token verify (expiry + one-time) → long-lived **device token** issue kare (32 byte random). Response:
```json
{ "device_token": "…", "helper_id": "…", "protocol_version": 1, "helper_version": "0.1.0" }
```
5. Helper DB me device token ka **SHA-256 hash** store kare, plain kabhi nahi. Phone token secure storage (Keystore/Keychain) me rakhe.
6. Revoke: Helper UI se "Phone hatao" → hash delete, us phone ke aage ke request 401. Phone par Hindi: "Computer se phone hataya gaya hai, phir se QR scan karo."
7. Ek Helper par max **5 paired phone** (shop me 2–3 operator aam hai). 6th pair try ho to Hindi error Helper + phone dono par.
8. Pairing rate-limit: galat token 5 baar → 5 minute pairing lock. LAN par brute force rokna hai.

### 5.2 Auth (har API call par)
Header: `Authorization: Bearer <device_token>`. Token hash match na ho → `401 { "error": "unauthorized" }`. Sirf `/v1/pair` aur `/v1/health` (bina token, sirf version/queue length — koi printer naam nahi) auth ke bina.
Request body limit: sheet PDF max **5MB** (4×6 sheet 300–800KB, A4 badi ho sakti hai). Usse bada → 413.

### 5.3 Endpoints

| Endpoint | Request | Response (200) | Notes |
|---|---|---|---|
| `GET /v1/health` | — | `{helper_version, protocol_version, uptime_s, queue_length}` | Bina auth. Phone status dot ke liye. |
| `POST /v1/pair` | section 5.1 | `{device_token, helper_id, protocol_version, helper_version}` | One-time token. |
| `GET /v1/printers` | auth | `[{name, is_default, status, status_reason, paper_sizes[]}]` | Spooler list (section 7.1). Virtual printer (PDF/XPS/OneNote/Fax) list se **hatao** — operator galti se wahi chun lega. |
| `POST /v1/profile` | `{printer_name, paper, media, quality, borderless}` | `{profile_id, saved: true}` | Phone wizard chuna printer Helper par save kare (section 7.2). |
| `GET /v1/status` | auth | `{printer_name, ready, reason, queue_length}` | Chune printer ka live status, phone status dot. |
| `POST /v1/jobs` | multipart: `sheet.pdf` + `metadata` JSON | `202 {job_id, state: "queued", position}` | Section 5.4. Ack **5s ke andar** har haal me. |
| `GET /v1/jobs/:id` | auth | `{job_id, state, reason, created_at, finished_at}` | Phone poll 2s, max 120s. |
| `POST /v1/jobs/:id/reprint` | auth | `202 {job_id: <naya>, state: "queued"}` | 10-min free window phone quota rule hai; Helper sirf wahi sheet dobara chhape — isliye sheet delete rule me exception section 6.4. |
| `DELETE /v1/jobs/:id` | auth | `{cancelled: true}` | Sirf `queued` state me; `printing` ho to `409`. |

Error response hamesha: `{ "error": "<reason_code>", "message_hi": "<Hindi message>" }` — phone wahi Hindi dikhaye, apni mapping dobara na banaye. Reason codes section 8.

### 5.4 Job submit metadata (exact)
```json
{
  "job_id": "uuid-v4",
  "idempotency_key": "uuid-v4",
  "profile_id": "uuid",
  "printer_name": "EPSON L805 Series",
  "paper": "4x6",
  "media": "glossy",
  "quality": "high",
  "borderless": false,
  "copies": 1,
  "sheet_sha256": "hex",
  "created_at": "2026-12-22T10:15:00+05:30"
}
```
- **Idempotency:** same `idempotency_key` dobara aaye (network retry) → purana job ka current status `200` me do, **naya print kabhi nahi**. DB me unique index idempotency_key par.
- **Integrity:** received PDF ka SHA-256 `sheet_sha256` se match na ho → `422 sheet-corrupt`, print mat karo (aadha upload chhapna sabse bura hai).
- **Validation:** paper sirf `4x6|a4`, copies 1–10, printer_name spooler me exist kare warna `404 printer-not-found`. Unknown field ignore karo, lekin paper/scale samajh na aaye to job reject — galat size chhapne se reject behtar hai.
- **Protocol version:** header `X-Turant-Protocol: 1`. Helper se bada version aaye to `426 {error:"helper-update-needed", message_hi:"Computer wala Helper update karo"}` + update guide. Purana Helper naye job ko galat size me kabhi na chhape.

---

## 6. Silent print engine

### 6.1 SumatraPDF invocation (exact)
Sheet PDF temp file me likho (`%LOCALAPPDATA%\TurantPhotoHelper\data\tmp\<job_id>.pdf`), phir:
```
SumatraPDF.exe -print-to "<printer_name>" -print-settings "noscale,paper=<paper>,bin=auto" -silent "<sheet.pdf>"
```
- `noscale` = Actual Size 100%. **Ye sabse important setting hai** — `fit`/`shrink` kabhi nahi, kisi profile me nahi.
- `paper=`: 4×6 ke liye driver ka paper naam/number profile se aaye (section 7.2 — har driver naam alag rakhta hai: "4x6", "4 x 6 in", "Photo 4x6"...). A4 ke liye `paper=A4`. Setup wizard me test print se confirm karo ki chuna paper naam sahi tray/size utha raha hai; galat ho to wizard dusra naam try kare, operator ko naam mat dikhao.
- Copies: SumatraPDF settings me copies bharosa mat karo — Helper loop me utni baar print command chalaye ya spooler copies set kare, jo test me pakka chale. Har copy ek hi job record ke andar, beech me fail ho to reason ke saath ruk jao, aadhi copies par "done" mat bolo.
- Timeout: print command 60s me na laute to kill + job `failed(reason=print-timeout)`, Hindi message. Spooler me job gaya hai ya nahi check karke `unknown` vs `failed` decide karo (section 8).
- Exit codes map: `0` = spooler ko gaya (ab spooler status poll karo, section 7.3), `4` = printer exist nahi → `printer-not-found`, `5` = driver fail → `driver-fail`, baaki non-zero → `print-failed` + exit code log me.

### 6.2 Spooler confirmation ("done" kab bolo)
SumatraPDF exit 0 ka matlab hai job spooler ko gaya, paper bahar aaya ye nahi. Helper spooler job (`EnumJobsW` us printer par) poll kare 1s interval, max 120s:
- Job spooler se gayab + koi error flag nahi → `done`.
- Job error flag (paper out/jam/offline) → job `held` state, reason Hindi me phone ko; paper dalne par spooler khud resume kare to `done`, operator "Phir print karo" dabaye to resume/reprint path.
- 120s me confirm na ho → `unknown`, operator se puche "Print aaya tha?" Auto-reprint kabhi nahi.

### 6.3 License (SumatraPDF) — pehle decide karo
SumatraPDF **GPLv3** hai. Portable binary bundle karke distribute karna GPL obligations laata hai (license text saath do, source offer, modified ho to source). Bina modify kiye bundle karna aam taur par aggregation mana jata hai, lekin **Dev ko ye jaan kar decide karna hai**, chhupana nahi. Alternatives:
- **PDFium render + Windows GDI print khud likho** — license saaf (BSD), lekin kaam zyada: PDF page ko 300 DPI bitmap render, DEVMODE ke saath exact size GDI print, har driver par test. Size control poora tumhare haath me.
- **Spike me SumatraPDF, production se pehle PDFium decision.** Meri salah yahi hai: spike speed ke liye SumatraPDF, launch se pehle Dev license par final call le. Doc me decision pending likha rahe, Claude chupchaap bundle karke ship na kare.

### 6.4 Sheet file lifecycle (privacy)
- Print `done` → PDF turant delete.
- `failed/unknown` → reprint ke liye sheet max **10 minute** rakho (free reprint window), phir auto-delete. DB me sirf metadata + hash bache.
- Crash/restart par tmp folder ki 1 ghante se purani PDF auto-delete.
- Sheet kabhi cloud/analytics par nahi. Helper internet par sirf update check ke liye jaye (section 10), aur kuch nahi.

---

## 7. Printer discovery, profile, calibration (Helper side)

### 7.1 Printer list (spooler se)
`EnumPrintersW` (local + connections) se list, har printer: naam, default hai ya nahi, status flags, supported paper sizes (`DeviceCapabilitiesW` DC_PAPERNAMES/DC_PAPERSIZE).
- Virtual printer hatao: naam me "PDF", "XPS", "OneNote", "Fax", "Microsoft Print" ho to list me mat dikhao.
- Laser detect: driver naam/model me LaserJet/laser hint + media glossy profile ho to wizard warning de: "Ye printer photo paper ke liye nahi hai, glossy paper isme mat dalo." (Glossy laser me melt risk.)
- Printer offline/USB nikla ho to list me dikhe lekin status `offline` Hindi wajah ke saath — gayab mat karo, operator confuse hoga ki printer kahan gaya.

### 7.2 Profile (Helper par saved, phone se sync)
```json
{
  "profile_id": "uuid",
  "printer_name": "EPSON L805 Series",
  "paper": "4x6",
  "driver_paper_name": "4x6",
  "media": "glossy",
  "quality": "high",
  "borderless": false,
  "scale_correction": 1.031,
  "offset_x_mm": 0.5,
  "offset_y_mm": -0.3,
  "calibrated_at": "…",
  "last_ok_job_at": "…"
}
```
- `scale_correction` + offset phone sheet generation me lagta hai (final architecture section 6) — Helper profile copy rakhe taaki test/calibration print Helper se bhi ja sake aur phone badle to profile na khoye.
- **Driver preferences lock:** media glossy + quality high + actual size driver me ek baar operator ko Hindi guide se set karwao (screenshots per brand: Epson/Canon/HP/Brother). Helper har job se pehle DEVMODE (`DocumentPropertiesW`) padh kar check kare jahan possible: paper/media/quality profile se alag ho to print se pehle phone par warning: "Printer setting badli lagti hai, size ya quality galat aa sakti hai." Print roko mat, warn karo — customer khada hai.
- Borderless default **OFF** har profile me. ON sirf calibrated profile me, driver expansion = Min. Wizard borderless ON karne se pehle calibration dobara karwaye.

### 7.3 Live status (spooler flags → reason)
`GetPrinterW` `PRINTER_INFO_2.Status` flags poll karo: status endpoint par aur job ke dauraan 1s.
Flags map (section 8 table): `PRINTER_STATUS_OFFLINE`, `PAPER_OUT`, `PAPER_JAM`, `DOOR_OPEN`, `TONER_LOW`/`ink low` (warning only), `PAUSED`, `ERROR`, `NOT_AVAILABLE`.
Status dot phone par isise bane: green ready, red dikkat + Hindi wajah. Print dabane par surprise fail nahi hona chahiye — app khulte hi status check final architecture me already hai, Helper use sach rakhe.

### 7.4 Calibration (Helper ki zimmedari sirf test print)
Calibration wizard phone par hai (operator scale se naap kar phone me daalta hai). Helper ka kaam: calibration test sheet job ko **bina quota, bina scale_correction** (raw 100%) print karna jab metadata me `"calibration": true` ho, aur profile update phone se aaye to save karna. Acceptance wahi: final 35±0.5mm.

---

## 8. Queue, state machine, Hindi errors

### 8.1 Queue rules
- **FIFO per printer**, ek time ek job usi printer par. Dusra printer ho to parallel chal sakta hai.
- Queue DB me persist (SQLite) — Helper/PC restart par `queued` job bache rahein, restart ke baad apne aap chalein (operator ko dobara bhejna na pade). `printing` wala restart par `unknown` (section 2.4).
- Queue length max 20; usse zyada submit ho to `429 queue-full` Hindi message ke saath (phone offline queue sambhale).
- Job record 30 din rakho (metadata only), phir auto-clean. Aaj ka count UI isise.

### 8.2 State machine
```
queued → printing → done
                 ↘ held(reason) → printing (resume) | failed(reason)
                 ↘ failed(reason)
                 ↘ unknown (confirm nahi hua / crash)
queued → cancelled (DELETE)
```
- Transport fail (phone→Helper network) phone side retry hai, Helper job ek hi rahega idempotency se.
- Printer-side fail (jam/paper) **auto-retry nahi** — operator confirm kare, warna double sheet.
- `held` sirf paper-out/door-open jaise resume-possible reason par; jam par `failed` + poora reprint option (aadha sheet dobara poora chhape).

### 8.3 Reason codes → Hindi (ek hi table, phone + Helper dono yahi use karein)

| Reason code | Hindi message (operator ko) | Action |
|---|---|---|
| `printer-offline` | "Printer band hai ya cable nikla hai, check karo" | On/cable checklist, retry button |
| `printer-not-found` | "Chuna hua printer nahi mil raha" | Wizard se printer phir chuno |
| `helper-unreachable` | "Computer se connect nahi ho raha" | PC on? Same Wi-Fi? Helper green hai? (phone side) |
| `media-empty` | "Paper khatam hai, 4×6 paper dalo" | Job held, paper ke baad "Phir print karo" |
| `media-jam` | "Paper atka hai, printer se aaram se nikalo" | Job fail + poora reprint |
| `door-open` | "Printer ka dhakkan band karo" | Confirm ke baad resume |
| `ink-low` | "Syaahi kam hai" | Sirf warning, print roko mat |
| `driver-fail` | "Printer setting me dikkat hai" | Driver preferences Hindi guide kholo |
| `wrong-paper` | "Galat paper laga hai" | Sahi paper ki photo + confirm |
| `sheet-corrupt` | "Photo file me dikkat aayi, phir bhejo" | Phone dobara submit kare |
| `queue-full` | "Bahut print line me hain, thoda ruko" | Phone queue me rakhe |
| `print-timeout` | "Print me zyada time lag raha hai" | Spooler check → unknown/failed |
| `helper-update-needed` | "Computer wala Helper update karo" | Update guide/QR |
| `unauthorized` | "Phone phir se jodo, QR scan karo" | Re-pairing wizard |

Har error ke saath phone par **ek** action button ho, technical detail nahi. Detail sirf log me (section 11).

---

## 9. Security

- **Token auth har call par** (section 5.2), hash storage, revoke UI se, pairing one-time + expiry + rate-limit.
- **LAN only:** firewall rule private profile only; Helper public network profile par sunai na de. Router port-forward guide me kabhi mat likho.
- **Photo privacy:** sheet LAN se bahar kabhi nahi, print ke baad delete (6.4), logs/DB me photo/customer naam nahi, job naam `TurantPhoto-<short-uuid>` hi rakho spooler me bhi.
- **TLS phase-2:** MVP HTTP LAN + token acceptable hai (photo sheet LAN ke andar rehti hai), lekin QR me cert fingerprint abhi se hai — phase-2 me self-signed TLS + pinning, protocol version badha kar. Claude MVP me TLS ke chakkar me spike na roke.
- **Update integrity:** signed update manifest + signature verify bina update apply nahi (section 10).
- Helper koi remote shell/file access nahi deta — API sirf upar wale endpoints. Path traversal: job_id UUID validate karo, file path kabhi client se mat lo.

---

## 10. Auto-update

- Tauri updater: signed manifest (minisign key Dev ke paas, GitHub release par manifest + installer). Helper din me ek baar + manual button par check kare.
- **Update print ke beech kabhi nahi:** queue khaali + koi job printing na ho tabhi apply; warna "Update ready hai, print khatam hone par lagega" status. CSC rush hour me Helper restart = customer khada.
- Update fail ho to purana version chalta rahe, rollback note log me. Protocol version badle to phone ko `helper-update-needed` path pehle se ready hai (5.4).
- Update check hi Helper ka ekmatra internet call hai. Telemetry/analytics MVP me **nahi** — privacy claim saaf rakho: "Helper internet par kuch nahi bhejta, sirf update check karta hai."

---

## 11. Logging & support

- Log file: `%LOCALAPPDATA%\TurantPhotoHelper\data\logs\helper-YYYY-MM-DD.log`, daily rotation, 14 din rakho, har file max 5MB.
- Log me: timestamp, job_id, printer naam, paper, state transitions, exit codes, spooler flags, error reason. **Photo, customer naam, device token kabhi nahi.**
- UI me "Madad ke liye log bhejo" button: last 3 din ke log zip karke WhatsApp/share se Dev ko bhejne layak banao — CSC support aise hi hoga, remote desktop nahi.
- Crash par log me panic reason + version; watchdog restart count bhi.

---

## 12. Build via GitHub Actions (Dev Linux par hai)

`.github/workflows/build-windows.yml`:
```yaml
name: Build Helper (Windows)
on:
  push:
    tags: ["helper-v*"]
  workflow_dispatch:
jobs:
  build:
    runs-on: windows-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - uses: dtolnay/rust-toolchain@stable
      - uses: swatinem/rust-cache@v2
        with: { workspaces: src-tauri }
      - name: Fetch SumatraPDF portable
        run: |
          # pinned version + SHA256 verify, binaries/ me rakho
          # version badlo to hash bhi badlo, bina verify kabhi nahi
      - run: npm ci && npm run tauri build
        env:
          TAURI_SIGNING_PRIVATE_KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}
          TAURI_SIGNING_PRIVATE_KEY_PASSWORD: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY_PASSWORD }}
      - uses: actions/upload-artifact@v4
        with:
          name: TurantPhotoHelper-installer
          path: src-tauri/target/release/bundle/nsis/*.exe
```
- SumatraPDF version **pin + SHA256 verify** build me; random download kabhi nahi.
- Signing keys GitHub secrets me, repo me kabhi nahi. Updater public key `tauri.conf.json` me.
- Har tag par installer artifact + update manifest release par jaye. Dev Linux se tag push kare, installer WhatsApp se CSC shop ko bheje.
- CI me unit test: idempotency, token hash/verify, reason mapping, queue state transitions, metadata validation. Asli printer test CI me nahi hoga — wo shop par hoga (section 13), CI pass ko "printer ready" mat samjho.

---

## 13. Test checklist (asli printer, CSC shop — launch se pehle)

Kam se kam ye models, asli hardware par (final architecture matrix se): **Epson L805** (USB), **Epson L3210/L3250**, **Canon G3010/G3020** (USB Helper route), **Canon G570**, **HP Smart Tank 515**, **Brother DCP-T520W** (USB mode).

Har model par, tick karke report Dev ko:
- [ ] Installer bina admin password chala? SmartScreen step guide se operator khud kar paya?
- [ ] Firewall "Allow" step aaya to operator samjha? Phone pair hua pehli baar me?
- [ ] QR pairing < 1 minute, galat/expired QR par Hindi error sahi?
- [ ] Printer list me asli printer dikha, virtual (PDF/XPS) nahi dikhe?
- [ ] Calibration ke baad ruler size **35±0.5 × 45±0.5mm**, 4×6 aur A4 dono?
- [ ] One-tap se print start **< 10 second**, koi dialog nahi aaya?
- [ ] 20 lagatar jobs queue me — sab chhape, order sahi, double zero?
- [ ] Beech me paper khatam → Hindi message + held + paper dalne par resume/reprint sahi?
- [ ] Paper jam simulate → fail + poora reprint, aadha sheet dobara nahi?
- [ ] USB cable nikala job se pehle / beech me → offline Hindi message, crash nahi?
- [ ] PC sleep → wake → Helper green, phone reconnect bina re-pairing?
- [ ] PC restart → Helper auto-start, queued job chala, printing wala unknown bana (double nahi)?
- [ ] IP badla (router restart) → mDNS se reconnect, operator ko kuch nahi karna pada?
- [ ] Phone hotspot + PC connect wala case chala?
- [ ] Ink low warning aaya, print ruka nahi?
- [ ] Borderless OFF default raha; ON karke calibration dobara sahi?
- [ ] Print ke baad PDF delete hua (tmp folder check), log me photo/naam nahi?
- [ ] Update check + apply queue khaali hone par hi hua?
- [ ] Helper band karke phone se print → Hindi "computer se connect nahi ho raha" + checklist?
- [ ] Dusra phone pair + ek revoke → revoked phone 401, dusra chalta raha?

**Pass criteria:** upar sab tick, size har model par ±0.5mm, double print zero, error bina training Hindi me samajh aaye. Ek model fail ho to us model ke liye Helper route band karke wajah report karo — guess se "chal jayega" kabhi nahi.

---

## 14. Build order for Claude (spike pehle, phir full)

App 99% ready hai, Helper naya hai. Isi order me banao, har step ke baad chhoti report Dev ko (kya pass, kya fail, kis asli printer par test baki):

1. **Spike A — Silent print prove karo (sabse pehle, sabse bada risk):** Tauri tray skeleton + SumatraPDF bundle + hardcoded printer naam par ek asli Epson/Canon USB printer se `noscale` silent print, ruler se size confirm, exit codes note karo. GitHub Actions se installer banakar shop PC par test. **Ye fail ho to aage kuch mat banao, pehle Dev ko report karo** (PDFium alternative section 6.3 tab discuss hoga).
2. **Spike B — Pairing + ek job end-to-end:** QR pairing, token auth, `POST /v1/jobs`, print, status poll, PDF delete. Phone app ke existing print screen se jodo.
3. **Queue + idempotency + state machine + Hindi errors** (section 8) + SQLite persist + crash recovery.
4. **Printer list/status/profile + DEVMODE warning** (section 7) + calibration test print path.
5. **Discovery polish:** mDNS reconnect, manual IP fallback, hotspot case, status dot sach rakho.
6. **Installer polish:** per-user, autostart, firewall step, SmartScreen Hindi guide, tray/window UI final Hindi.
7. **Auto-update + logging/support zip** (section 10–11).
8. **Test matrix** asli CSC shops me (section 13); pass criteria meet ho tabhi "Helper ready" claim karo.

License decision (6.3) Spike A ke baad, production build se pehle Dev se confirm karo. Payment/backend/admin is spec ke scope me nahi hai — Helper quota nahi ginata, wo phone/server ka kaam hai.
