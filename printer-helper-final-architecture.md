# TurantPhoto — Final Printer + PC Helper Architecture

**Status:** App 99% built, photo results good. Ye doc sirf printer layer ke liye hai — existing app ko rewrite nahi karna, is module ko jodna hai.
**Dev ka final decision (22 Dec 2026):**
- **Wi-Fi printer → seedha app se connect hoga.**
- **Non-Wi-Fi (USB) printer → PC Helper ke saath connect hoke silent print karega.**
Operator ko technical choice kabhi nahi deni. Setup wizard khud route chune, operator sirf test print confirm kare.

Companion docs: `printer-architecture.md` (compatibility matrix, sheet/calibration logic), `architecture-plan.md`, `photo-enhancement-architecture.md`. Ye file unse conflict kare to ye file jeetegi printer routing par.

---

## 1. Architecture overview

```
┌──────────────────────────── PHONE APP (existing, 99%) ───────────────────────────┐
│  Photo → Edit → Count → Sheet PDF generator (exact size, 300 DPI)               │
│                              │                                                  │
│                    Print Engine (NEW module)                                    │
│        ┌─────────────────────┼──────────────────────────┐                       │
│   Route W: IPP client   Route H: Helper client    Route F: Fallbacks           │
│   (Wi-Fi printer)       (PC Helper, LAN)          (system dialog / share)       │
│        │                       │                                                │
│   Printer Profile store (route, paper, media, scale_correction, offset)         │
│   Job Queue (offline-safe, idempotent)                                          │
└────────┼───────────────────────┼────────────────────────────────────────────────┘
         │ IPP/IPPS              │ HTTPS/HTTP LAN, token auth
         ▼                       ▼
  Wi-Fi printer            PC Helper (Windows tray app)
  (Epson/Canon/HP/         ├─ Pairing + discovery (mDNS)
   Brother)                ├─ Printer list (Windows spooler)
                           ├─ Silent print (SumatraPDF / PDFium)
                           ├─ Spooler status → Hindi errors
                           └─ Job store (SQLite), PDF delete after print
                                    │ USB / LAN driver
                                    ▼
                              Non-Wi-Fi printer
```

**Core principle:** Compatibility = har brand ka driver likhna nahi. Teen layers:
1. **Sheet** — exact physical-size PDF phone par banti hai (4×6in = 288×432pt, A4 = 595.28×841.89pt, 300 DPI embedded). Image-only print kabhi nahi (viewer fit-to-page kar dega).
2. **Transport** — Route W (IPP) ya Route H (Helper). Dono ka input ek hi sheet PDF + job metadata hai.
3. **Profile + calibration** — size driver scaling se bigadta hai, sheet se nahi. Saved profile (paper, media, quality, scale_correction, offset) dono route me common hai.

Golden rules (dono route):
- Scale hamesha 100% / Actual Size. Fit / Shrink / Fit-picture-to-frame kabhi nahi.
- Borderless default OFF (driver ~2% expansion → size bada/cut). Sirf calibrated profile me, expansion = Min.
- Ek job = ek sheet PDF + UUID idempotency key. Duplicate print = zero tolerance.
- Final photo size acceptance: **35 ± 0.5mm × 45 ± 0.5mm**, ruler se naapa hua.

---

## 2. Setup wizard — auto route selection

Pehli baar Print dabane par ya Settings → "Printer jodo" par wizard chale. Hindi-first, bade buttons, max 3 screens:

```
Screen 1: "Printer dhundh rahe hain…" (10 sec scan, saath me dono khoj parallel)
  ├─ mDNS _ipp._tcp / _ipps._tcp scan (Wi-Fi printers)
  └─ mDNS _turantphoto._tcp scan (PC Helper already installed ho to)

Screen 2: Jo mila, uske hisaab se:
  Case A: Wi-Fi printer mila
    → Get-Printer-Attributes se check: IPP version, document-format-supported
      (application/pdf hai? image/pwg-raster?), media-supported (4×6/A4),
      print-quality, sides, color.
    → Test print bhejo (calibration sheet). Operator confirm kare: "Print aaya?"
      ├─ Haan → Route W profile save → calibration step (section 6)
      └─ Nahi / attributes kamzor → chupchaap Case B par jao.
         Operator ko technical wajah mat batao; sirf bolo:
         "Is printer ke liye computer wala tareeka best rahega."
  Case B: Wi-Fi printer nahi mila / IPP fail / iOS device
    → Helper pairing screen: "Computer par TurantPhoto Helper kholo,
      wahan dikh raha QR code yahan scan karo."
    → QR scan → pairing (section 5) → Helper se printer list →
      operator photo printer choose kare → test print → profile save → calibration.
  Case C: Dono fail (PC nahi hai, Wi-Fi printer bhi nahi)
    → Fallback samjhao Hindi me + share-sheet PDF option.
      Job kabhi atke nahi — customer khada hai.

Screen 3: Calibration (section 6) → "Printer ready hai ✓" + status dot Home par.
```

**iOS caveat (route selection me hard-coded):** iOS par AirPrint dialog system se mandatory hai — app silent print nahi kar sakti. Isliye iPhone par **Helper hi one-tap route hai**, chahe printer Wi-Fi wala ho. Wizard iOS par seedha Case B le jaye, AirPrint sirf fallback list me rakhe. (CSC operator zyadatar Android par hai, iOS secondary hai.)

**Android caveat:** Android Default Print Service / Mopria dialog deta hai — one-tap silent nahi. Isliye Route W ke liye **apna IPP client** likhna hai (section 3), system print service sirf fallback hai.

Re-setup triggers: printer badla, route fail lagatar 3 jobs, operator Settings se "Printer phir se jodo". Purana profile delete mat karo — naya profile banta hai, purana list me rehta hai (shop me 2 printer aam hai: photo + document; default photo printer star-marked).

---

## 3. Route W — Wi-Fi printer direct from app (IPP)

### 3.1 Discovery
- mDNS/DNS-SD browse `_ipp._tcp` aur `_ipps._tcp` (Android: NSD API ya react-native-zeroconf; native module lage to EAS dev build — Expo Go nahi chalega).
- TXT records se: `rp` (resource path, aam taur par `ipp/print`), `ty` (model), `pdl` (formats), `UUID`.
- Printer URI: `ipp://<host>:631/<rp>` (IPPS ho to `ipps://…:443` ya 631 TLS).
- IP badle (DHCP) to mDNS naam + UUID se dobara dhundho; operator ko kuch na karna pade. Setup guide me router static-IP / DHCP reservation ki salah Hindi me.

### 3.2 Capability check (setup par, phir cache)
`Get-Printer-Attributes` (IPP 2.0) se ye confirm karo, profile me cache karo:
- `document-format-supported`: `application/pdf` best hai. Na ho to `image/pwg-raster` (PWG 5102.4) ya `image/urf` (AirPrint raster) generate karna padega — rasterizer phone par (sheet bitmap 300 DPI → PWG raster, sRGB, 8-bit). Saste inkjet aksar PDF nahi lete, ye spike me asli Canon/Brother/Epson par prove karna hai.
- `media-supported` / `media-ready`: 4×6 (`oe_photo-l_3.5x5in` nahi — sahi: `na_index-4x6_4x6in`), A4 (`iso_a4_210x297mm`). Jo paper ready hai wahi default suggest karo.
- `print-quality-supported`, `print-color-mode-supported`, `printer-resolution-supported` (300/600 dpi).
- `printer-state` + `printer-state-reasons` (media-empty, media-jam, marker-supply-low) — error mapping ke liye.

Agar PDF bhi nahi aur raster quality/size test fail → Route W reject, wizard Case B (Helper) par jaye. Ye decision setup par hota hai, har job par nahi.

### 3.3 Print job
`Print-Job` operation, attributes:
- `document-format`: application/pdf (ya pwg-raster)
- `media`: profile paper; `media-type`: photographic-glossy / photographic-matte (printer support kare to)
- `print-quality`: high (5) photo ke liye
- `print-scaling`: **none** (IPP Everywhere `print-scaling-none` — ye sabse important attribute hai, fit/fill kabhi nahi)
- `copies`: job copies; `job-name`: `TurantPhoto-<short-uuid>` (privacy: customer naam kabhi nahi)
- `requesting-user-name`: shop id / operator id, customer naam nahi

Job ke baad `Get-Job-Attributes` poll (2s interval, max 120s): `job-state` pending → processing → completed / aborted / canceled. `job-state-reasons` se Hindi error map karo (section 7). Poll fail ho (network gaya) to job "unknown" state — dobara print auto mat karo, operator se puche "Print aaya tha?" (double print rokna hai).

### 3.4 IPP client implementation notes (Claude ke liye)
- IPP binary encoding (RFC 8010) khud likho ya proven JS lib evaluate karo; payload chhota hai (sheet PDF 300–800KB), LAN par <1s.
- HTTP POST `Content-Type: application/ipp`, chunked ya content-length dono support rakho; kuch printer chunked par atakte hain — content-length default.
- Timeout: connect 5s, job submit 15s, poll total 120s.
- IPPS: self-signed cert aam hai printer par — cert pinning setup par (TOFU: pehli baar fingerprint save, badle to warning). Plain IPP LAN par acceptable hai MVP me, photo sheet LAN se bahar nahi jaati.
- Mopria-certified printer = IPP Everywhere subset guarantee; non-certified par capability check hi bharosa hai.

---

## 4. Route H — PC Helper (non-Wi-Fi / USB printer)

### 4.1 Helper app
- **Tech:** Tauri tray app (Rust + webview) — chhota installer, auto-start on boot, tray icon green/red status, Hindi UI (bade font, ek screen: status, printer naam, QR code, "Test print" button).
- **Build:** GitHub Actions `windows-latest` runner (Dev Linux par hai). Code-signing baad me; tab tak SmartScreen warning ke liye Hindi guide ("More info → Run anyway" screenshot ke saath).
- **Installer:** ek-click, admin rights bina (per-user install), desktop shortcut + auto-start. CSC PC par purana Windows 10 aam hai — Win10 1809+ support rakho.
- **Update:** Helper khud update check kare (signed manifest), update print ke beech me kabhi nahi; app-helper protocol version negotiate kare (section 5.4).

### 4.2 Silent print engine
- Bundled portable **SumatraPDF** (GPL — license obligations check karke bundle karo; alternative: PDFium se khud render + Windows GDI print, zyada kaam lekin license saaf).
  ```
  SumatraPDF.exe -print-to "<printer_name>" -print-settings "paper=4x6,bin=auto" -silent sheet.pdf
  ```
  Exit codes: 0 success, 4 printer not exist, 5 driver fail → Hindi error map.
- Printer list Windows spooler se (`EnumPrinters`), default + status ke saath phone ko bhejo; operator ek baar photo printer choose kare.
- Driver preferences (media glossy, quality high, actual size) ek baar operator ko guide karke set karwao aur profile save karo. Helper har job se pehle DEVMODE check kare jahan possible; badla ho to print se pehle warning phone par: "Printer setting badli lagti hai, size galat aa sakta hai."
- Print ke baad PDF turant delete (customer photo PC par padi na rahe — DPDP/privacy). Logs me sirf metadata, photo kabhi nahi.

### 4.3 Helper robustness
- Watchdog: crash par auto-restart; job queue disk par persist (SQLite). Restart par aadha job "failed — reprint?" puche, chupchaap dobara na chhape.
- PC sleep: setup guide me "sleep band karo" Hindi step; Helper wake par mDNS re-announce kare.
- Ek time ek job usi printer par (FIFO). Dusra printer ho to parallel chal sakta hai.

---

## 5. Phone ↔ Helper protocol

### 5.1 Pairing
1. Helper pehli baar khule to QR dikhaye: `{v:1, helper_id, host, port, pairing_token (one-time, 10 min expiry), helper_pubkey_fingerprint}`.
2. Phone QR scan → `POST /v1/pair {pairing_token, device_id, shop_id, device_name}` → Helper long-lived **device token** de (per-device, revocable Helper UI se: "Phone hatao").
3. Token phone secure storage me (Keychain/Keystore). Helper token ka hash store kare, plain nahi.
4. Discovery fallback: mDNS `_turantphoto._tcp` (TXT: helper_id, version); manual IP entry Hindi me ("Computer par dikh raha number yahan likho").
5. IP badle to mDNS se helper_id match karke reconnect; token wahi rahe, re-pairing nahi.

### 5.2 API (LAN only, sab token-authenticated)
Base: `http://<helper-host>:<port>/v1` — MVP me HTTP LAN + token; TLS self-signed + fingerprint pinning phase-2 (pairing QR me fingerprint already hai, upgrade path ready rakho).

| Endpoint | Kaam |
|---|---|
| `GET /health` | Helper version, protocol version, uptime, queue length |
| `GET /printers` | Spooler printer list: naam, default, status flags, paper sizes |
| `POST /jobs` | Naya print job (multipart: sheet.pdf + JSON metadata) |
| `GET /jobs/:id` | Job status: queued/printing/done/failed + reason code |
| `POST /jobs/:id/reprint` | Wahi sheet dobara (10-min free reprint window, section 7) |
| `DELETE /jobs/:id` | Queue se hatao (printing shuru na hua ho to) |
| `GET /status` | Chune hue printer ka live status (offline/paper/jam/ink) |

Job metadata JSON:
```json
{
  "job_id": "uuid-v4",
  "idempotency_key": "uuid-v4",
  "profile_id": "uuid",
  "printer_name": "EPSON L805 Series",
  "paper": "4x6", "media": "glossy", "quality": "high",
  "copies": 1,
  "sheet_sha256": "…",
  "created_at": "2026-12-22T10:15:00+05:30"
}
```
- **Idempotency:** same `idempotency_key` dobara aaye to Helper purana job status de, dobara print na kare. Network retry se double print kabhi nahi.
- Sheet integrity: `sheet_sha256` match na ho to job reject (aadha upload print na ho).
- Ack 5s ke andar; ack na mile to phone queue me rakhe, backoff retry (5s, 15s, 45s), operator ko Hindi status dikhaye.

### 5.3 Heartbeat / status dot
App khulte hi `GET /health` + `GET /status` (Route H) ya `Get-Printer-Attributes` (Route W). Home screen par status dot: green = printer ready, red = dikkat (tap par Hindi wajah + fix steps). Print dabane par surprise fail nahi hona chahiye.

### 5.4 Versioning
`protocol_version` dono taraf; mismatch par Hindi message "Computer wala Helper update karo" + update link/QR. Purana Helper naye app ke job ko kabhi galat size me na chhape — unknown fields ignore, lekin paper/scale fields samajh na aaye to job reject kare.

---

## 6. Printer profile + calibration (dono route common)

```json
{
  "profile_id": "uuid",
  "route": "ipp | helper | system",
  "printer_label": "Canon G3010 (Wi-Fi)",
  "ipp_uri": "ipp://192.168.1.40:631/ipp/print",
  "helper_id": "…", "printer_name_windows": "EPSON L805 Series",
  "paper": "4x6 | a4", "media": "glossy | matte | plain",
  "quality": "high | standard", "borderless": false,
  "scale_correction": 1.031,
  "offset_x_mm": 0.5, "offset_y_mm": -0.3,
  "outer_margin_mm": 4,
  "document_format": "pdf | pwg-raster",
  "calibrated_at": "…", "last_ok_job_at": "…"
}
```

Calibration wizard (setup ke baad, 2 minute, Hindi):
1. Test sheet print — 35×45mm box + 10mm calibration square + ruler marks + cross marks.
2. Operator scale se naape, app me slider se daale: "Box kitna mm aaya?" (32–38mm range).
3. `scale_correction = 35 / measured` profile me save. Aage har sheet PDF usi factor se bane — driver 97% shrink kare to bhi final size sahi.
4. Offset X/Y: cross marks se left/top margin ka farak daale, profile me save.
5. Confirm test print ek aur baar; 35±0.5mm aaye to "Printer ready ✓".
Re-calibrate Settings me hamesha available. Paper badle (4×6 ↔ A4) to us paper ka alag calibration value profile me rakho.

Sheet generation yaad rakho: canvas 300 DPI (4×6 = 1200×1800px, A4 = 2480×3508px; photo 35×45mm = 413×531px), layouts 4×6 par 6/8 photos, A4 par 16/24/32, cut guides photo ke bahar halki dashed, outer margin default 4mm (4×6) / 8mm (A4), JPEG q92–95 sirf final encode ek baar.

---

## 7. Job queue, errors, retry

States: `queued → sending → printing → done | failed(reason) | unknown`.
Phone par Hindi status: "Print ho raha hai…", "Ho gaya ✓", "Printer band hai, on karke phir dabao".

- **Offline queue:** job phone me persist (SQLite/AsyncStorage); app band ho jaye to bhi job na khoye. Connection aate hi auto-send (idempotency key ke saath, double print nahi).
- **Retry policy:** transport fail (network/ack timeout) auto-retry 3 baar backoff se. Printer-side fail (jam, paper out) auto-retry **nahi** — operator confirm kare, warna double sheet.
- **Unknown state:** job bheja, status confirm nahi hua → operator se puche "Print aaya tha?" Haan → done mark. Nahi → reprint button.
- **Reprint:** har done job par button; same job 10 minute ke andar reprint quota-free (operator galti par paisa kate to app chhod dega). Uske baad normal quota rule.
- **Error mapping (reason code → Hindi message + action):**

| Reason | Hindi message | Action |
|---|---|---|
| printer-offline / unreachable | "Printer band hai ya Wi-Fi se hata hai" | On/Wi-Fi check checklist, retry button |
| helper-unreachable | "Computer se connect nahi ho raha" | PC on? Same Wi-Fi? Helper green hai? |
| media-empty | "Paper khatam hai, 4×6 paper dalo" | Job held; paper aane par operator "Phir print karo" dabaye |
| media-jam | "Paper atka hai, printer se aaram se nikalo" | Job cancel + poora reprint option |
| marker-supply-low | "Syaahi kam hai" | Sirf warning, print roko mat |
| door-open / cover-open | "Printer ka dhakkan band karo" | Confirm ke baad retry |
| driver-fail (Helper exit 5) | "Printer setting me dikkat hai" | Driver preferences guide kholo |
| wrong-paper | "Galat paper laga hai" | Sahi paper ka photo dikhao, confirm |

Route W me reason `printer-state-reasons` / `job-state-reasons` se, Route H me spooler `PRINTER_INFO_2` flags + SumatraPDF exit code se aayega — phone par mapping table ek hi rakho.

---

## 8. Fallbacks (print kabhi atke nahi)

1. **Route W fail lagatar** → wizard Helper route suggest kare (profile switch, calibration dobara).
2. **Android system print dialog** (`PrintManager`, exact `PrintAttributes` paper size ke saath) — operator dialog me printer/paper choose kare; screen par Hindi hint "Size wala option mat badlo".
3. **iOS AirPrint dialog** — wahi hint.
4. **Share sheet / WhatsApp PDF** — sheet PDF PC par bhej do, operator manually print kare. Emergency exit hamesha dikhe jab job fail ho.
USB-OTG phone→printer route MVP se bahar hai (har brand ka vendor protocol, scope explosion) — explicitly out.

---

## 9. Security & privacy

- Photo/sheet **LAN se bahar kabhi nahi** — na cloud, na analytics. Server par sirf job metadata (count, paper, status) quota ke liye; photo kabhi upload nahi.
- Helper API: per-device token, pairing token one-time + expiry, Helper UI se device revoke. LAN ke bahar se Helper reachable nahi hona chahiye (bind LAN interface, firewall rule installer me).
- Helper print ke baad PDF delete; queue DB me sheet path nahi, sirf metadata + hash. Crash recovery ke liye sheet rakhi ho to encrypted temp + 1 ghante me auto-delete.
- Job name / logs me customer naam/photo kabhi nahi. DPDP: customer photo operator ke device/PC par hi rehti hai, ye baat privacy policy me saaf likho.
- IPP: IPPS ho to prefer karo; plain IPP LAN-only acceptable MVP me. Helper TLS phase-2 (fingerprint pairing QR me ready hai).

---

## 10. Compatibility test matrix (launch se pehle, real hardware)

Kam se kam ye CSC shops me asli printer par:
Epson L805 (USB→Helper), Epson L3210/L3250, Canon G3010/G3020 (Wi-Fi IPP + USB Helper dono), Canon G570, HP Smart Tank 515, Brother DCP-T520W (Wi-Fi IPP).

Har ek par: wizard auto-route sahi chuna? calibration ke baad ruler size 35±0.5mm, 20 lagatar jobs (queue), paper-out beech me, USB nikal kar (Helper), Wi-Fi band karke (IPP), PC sleep se jagakar, IP badal kar, borderless on/off, app band karke job queue recovery.
**Pass criteria:** one-tap se print start <10s, koi dialog nahi (Route W/H), double print zero, error Hindi me bina training samajh aaye, size har baar sahi.

Laser printer par glossy paper kabhi nahi (melt risk) — wizard laser detect kare to warning: "Ye printer photo paper ke liye nahi hai." PVC card sheet phase-2, alag profile.

---

## 11. Build steps for Claude (existing app me jodna hai, rewrite nahi)

App 99% ready hai, photo pipeline chal rahi hai. Sirf ye module banao, isi order me, har step ke baad Dev ko report:

1. **Print Engine interface** — existing sheet/count screen se ek interface: `printSheet(pdfBytes, paper, copies) → Job`. Route/profile/queue iske peeche chhupein; UI ko route nahi pata.
2. **Sheet PDF generator verify** — exact points/DPI/calibration square bina printer ke unit-test se confirm (section 6 numbers).
3. **Helper spike** — Tauri tray app + QR pairing + SumatraPDF silent print ek asli Epson/Canon USB printer par; exit code + spooler status Hindi mapping prove karo. Windows build GitHub Actions se.
4. **IPP spike** — ek asli Wi-Fi Canon/Brother par mDNS discovery + Get-Printer-Attributes + Print-Job (PDF; na chale to PWG-raster) + `print-scaling-none` ke saath size ruler se confirm. **Ye sabse bada unknown hai — pehle prove karo, phir aage badho.**
5. **Setup wizard** — auto route selection (section 2), iOS par Helper-first hard rule.
6. **Profile + calibration wizard** — dono route common (section 6).
7. **Queue / idempotency / offline / Hindi errors / reprint** (section 7).
8. **Fallbacks** — system dialog, AirPrint, share PDF (section 8).
9. **Test matrix** asli CSC shops me (section 10); pass criteria meet ho tabhi "printer ready" claim karo.

Har spike ke baad chhoti report Dev ko: kya pass, kya fail, kis asli printer par test baki hai. IPP spike fail ho (printer PDF/raster size sahi na de) to Route W ko us model ke liye band karke Helper fallback default karo — decision data se, guess se nahi.
