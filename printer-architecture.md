# TurantPhoto — Printer Connection Architecture
For Claude. Companion to architecture-plan.md, photo-enhancement-architecture.md, CLAUDE-HANDOFF.md.
Goal: operator phone → photo → count → ONE tap → print bahar, exact 35×45mm, har CSC printer par, bina dialog, bina size bigde.

## 0. Core principle (sabse important logic)
Printer compatibility ka matlab har brand ka driver likhna NAHI hai. Teen layers:
1. **Sheet generation phone par** — exact physical size PDF (points me), 300 DPI image embedded.
2. **Transport** — job printer tak kaise pahunche (Helper / IPP / Android print service).
3. **Printer profile** — ek baar setup, saved: paper, media type, quality, scale correction, margin offset.
Size bigadta hai transport/driver scaling se, sheet se nahi. Isliye calibration + profile hi product hai.

Golden rules:
- PDF page size = physical paper size exactly (4×6in = 288×432pt, A4 = 595.28×841.89pt). Kabhi image-only print mat bhejo (viewer fit-to-page kar dega).
- Scale hamesha 100% / Actual Size. "Fit", "Shrink to printable area", Windows Photo Viewer "Fit picture to frame" = size killer, kabhi use nahi.
- Borderless = driver ~2% expansion karta hai → photo bada/cut. Default borderless OFF, safe margin sheet ke andar design karo. Borderless sirf calibrated profile me, expansion=Min.
- Ek job = ek sheet PDF, idempotency key ke saath. Duplicate print = paisa/paper waste, customer naraz.

## 1. India CSC printer landscape (compatibility matrix)
CSC/cyber cafe/photo shop me aam models — inhi par test karna hai, baaki "should work" category:

| Brand / series | Aam models | Connection | Photo quality | Notes |
|---|---|---|---|---|
| Epson EcoTank photo | L805/L8050 (6-ink, studio standard), L18050/L8180 (A3) | USB (L805), WiFi naye | Best passport | 4×6 glossy, Premium Glossy media, High quality, High-Speed OFF |
| Epson EcoTank MFP | L3110/L3210/L3250/L3260 | USB, kuch WiFi | Achhi | CSC workhorse; borderless 4×6 supported kai models me |
| Canon PIXMA MegaTank | G2010/G2020 (USB), G3010/G3020/G3060 (WiFi), G570/G670 (6-ink photo) | USB/WiFi | Achhi–best | Photo Paper Plus Glossy II media, High quality |
| HP Smart Tank / Ink Tank | 415/515/516/580, DeskJet Ink Advantage | USB/WiFi | Theek | HP driver defaults fit-to-page ki taraf; profile lock zaroori |
| Brother InkBenefit | DCP-T420W/T520W/T720W/T820DW | WiFi/USB | Theek | Mopria/IPP support aam taur par achha |
| Laser (B&W/color) | HP LaserJet, Brother HL/DCP laser | USB/LAN | Passport ke liye NAHI (glossy nahi) | Sirf A4 document/PVC sheet fallback; photo glossy laser me melt risk — glossy paper laser me kabhi nahi |
| Dye-sub / PVC card printer | Evolis, Magicard, local PVC printers | USB | Card ke liye | Phase-2; CR80 alag pipeline |
| Thermal receipt | 58/80mm ESC/POS | BT/USB | Photo ke liye NAHI | Scope se bahar |

Reality check: zyadatar CSC printers **USB se Windows PC se jude hain**, WiFi hote hue bhi setup nahi hota. Isliye Windows Helper main route hai, direct WiFi bonus.

## 2. Print routes (priority order)
### Route A — Windows Helper (MAIN, MVP)
Tauri tray app shop PC par. Phone aur PC same WiFi/hotspot.
- Pairing: Helper QR dikhata hai (local IP + port + one-time token) → phone scan → saved. Token rotate, LAN-only, koi cloud nahi photo ke liye.
- Discovery fallback: mDNS/Bonjour (`_turantphoto._tcp`), manual IP entry Hindi me ("Computer par dikh raha number yahan likho").
- Phone PDF + job metadata (paper, copies, profile id, idempotency key) HTTP POST Helper ko.
- Helper silent print: bundled portable SumatraPDF (GPL — license note check karo; alternative pdfprint by same author, ya Windows print API se PDF render khud karo PDFium se).
  `SumatraPDF.exe -print-to "<printer>" -print-settings "paper=4x6,bin=auto" -silent sheet.pdf`
  Exit codes: 0 success, 4 printer not exist, 5 driver fail — inhe Hindi error me map karo.
- Helper printer list Windows spooler se leta hai (EnumPrinters), operator ek baar photo printer choose karta hai, profile save.
- Helper auto-start on boot, tray icon green/red status, update channel alag.
- Build: GitHub Actions windows-latest runner (Dev Linux par hai, .exe wahi banega), code-signing baad me (SmartScreen warning ke liye Hindi guide).

### Route B — Direct WiFi IPP / Mopria / AirPrint (BONUS)
Printer WiFi par hai aur IPP Everywhere/Mopria certified hai to phone seedha bhej sakta hai.
- Android: apna IPP client likho (discovery mDNS `_ipp._tcp`, Get-Printer-Attributes, Print-Job PDF/PWG-raster). Android Default Print Service dialog deta hai — one-tap silent nahi hota, isliye apna IPP client hi one-tap dega.
- iOS: AirPrint dialog mandatory hai system se; silent print app se nahi hota. iOS par Helper route hi one-tap hai, AirPrint fallback.
- Risk: saste inkjet IPP par PDF accept nahi karte, PWG raster chahiye; media type/quality control kamzor. Isliye bonus, main nahi.
- WiFi Direct: printer hotspot mode — phone internet chhodta hai, CSC ke liye pain. Sirf fallback list me rakho, promote mat karo.

### Route C — Android system print dialog (FALLBACK)
`PrintManager` se sheet PDF print — operator ko dialog me printer/paper choose karna padega. Helper nahi hai aur IPP fail hai tab ye. Paper size PrintAttributes me exact set karo, phir bhi dialog me fit option operator galti se badal sakta hai — Hindi hint screen par.

### Route D — USB OTG phone→printer (NAHI MVP me)
Android USB host + vendor protocols (ESC/P2, Canon BJ, HP PCL) har brand alag, driver likhna padega. Scope explosion. Explicitly out.

### Route E — Share sheet / WhatsApp PDF (EMERGENCY)
Print fail ho to sheet PDF WhatsApp/share se PC par bhej do, operator manually print kare. Job kabhi atke nahi — customer khada hai.

## 3. Sheet generation logic (exact size)
- Canvas 300 DPI: 4×6 = 1200×1800px, A4 = 2480×3508px. Photo 35×45mm = 413×531px @300dpi.
- Layouts: 4×6 portrait 6 photos (2×3), landscape 8 (4×2) tight margins ke saath; A4 16/24/32. Cut guides halki dashed line, photo ke bahar.
- Safe margin: printer grip margin har model alag (3–5mm). Sheet design me outer margin default 4mm (4×6) / 8mm (A4), profile se adjust.
- PDF embed: image XObject full-res JPEG q92–95 ek baar encode, page size points me exact, koi viewer scaling metadata nahi (`/ViewerPreferences` print scaling None jahan supported).
- Copies: PDF ek page, copies parameter job me — sheet dobara generate nahi.

## 4. Calibration logic (size kabhi na bigde)
Pehli baar printer setup par 2-minute wizard, Hindi me:
1. Test sheet print karo — uspar 35×45mm box + 10mm calibration square + ruler marks.
2. Operator scale se naap kar app me dalta hai: "Box kitna mm aaya?" (slider 32–38mm).
3. App correction factor = 35/measured, profile me save. Aage har sheet usi factor se scale hokar PDF banti hai (photo physical size sahi niklega chahe driver 97% shrink kare).
4. Offset X/Y bhi: test sheet par cross marks, operator batata hai left/top margin kitna zyada/kam — profile offset save.
5. Re-calibrate button settings me; printer/profile badle to wizard phir.
Acceptance: final photo 35±0.5mm × 45±0.5mm ruler se.

## 5. Printer profile (saved per printer)
```json
{
  "profile_id": "uuid", "route": "helper|ipp|system",
  "helper_id": "...", "printer_name_windows": "EPSON L805 Series",
  "paper": "4x6|a4", "media": "glossy|matte|plain",
  "quality": "high|standard", "borderless": false,
  "scale_correction": 1.031, "offset_x_mm": 0.5, "offset_y_mm": -0.3,
  "outer_margin_mm": 4, "copies_default": 1,
  "calibrated_at": "...", "last_ok_job_at": "..."
}
```
- Media/quality Helper route me driver preferences se set hoti hai — ek baar operator ko guide karo driver me "Photo Paper Glossy + High + Actual Size" set karke profile save karne ko; Helper har job se pehle DEVMODE check kare jahan possible, badla ho to warning.
- Multiple printers: shop me 2 printer aam hai (photo + document). Profile list, default photo printer star mark.
- Profile phone + Helper dono par sync (Helper source of truth Windows printer name ke liye).

## 6. Job queue, retry, error handling
States: queued → sending → printing → done | failed(reason). Phone par Hindi status: "Print ho raha hai…", "Ho gaya ✓", "Printer band hai, on karke phir dabao".
- Idempotency: har job UUID; Helper duplicate UUID par dobara print nahi karega, purana status dega. Network retry se double print kabhi nahi.
- Queue: Helper FIFO, ek time ek job usi printer par. Phone offline queue — job phone me save, connection aate hi bhejo (customer ke saamne app band ho jaye to bhi job na khoye).
- Timeout: Helper ack 5s me nahi → "Computer se connect nahi ho raha" + checklist (PC on? same WiFi? Helper green hai?).
- Spooler status polling (Helper): offline, paper out, jam, ink low, door open, paused — Windows `PRINTER_INFO_2` status flags + job status. Har status ka Hindi message + kya karna hai:
  - Paper khatam → "4×6 paper dalo, phir 'Phir print karo' dabao" (job held, auto-resume paper aane par jahan spooler support kare)
  - Jam → "Paper atka hai, printer se nikalo" — job cancel karke reprint option, aadha print hua sheet dobara poora
  - Offline/USB nikla → cable check hint
  - Ink low → warning sirf, print roko mat
- Retry policy: transport fail auto-retry 3 baar backoff se; printer-side fail (jam/paper) auto-retry NAHI — operator confirm kare, warna double sheet.
- Reprint button har done job par (galat cut/quality ke liye), quota rule: reprint free same job 10 min ke andar (operator galti par paisa na kate, warna app chhod dega).

## 7. Connection strength / optimization
- Helper heartbeat: phone app khulte hi ping, status dot Home screen par (green = ready). Print dabane par surprise fail nahi hona chahiye.
- Keep-alive + chhota payload: PDF 4×6 sheet ~300–800KB; LAN par <1s. Photo original kabhi network par nahi, sirf final sheet.
- IP badal jaye (DHCP): mDNS naam se dobara dhundho, pairing token se pehchano, operator ko kuch na karna pade. Router me static IP ki salah setup guide me.
- Hotspot mode: PC internet nahi hai to phone hotspot + PC connect — guide me ye case bhi, CSC me aam hai.
- Helper crash recovery: watchdog auto-restart, queue disk par persist (SQLite), aadha job restart par "failed — reprint?" puche, chupchaap dobara na chhape.
- Security: LAN token auth, job PDF Helper par print ke baad delete (customer photo PC par padi na rahe — DPDP/privacy), logs me photo nahi sirf metadata.

## 8. Paper & media logic
- Default pack: 4×6 glossy 6/8 photos (CSC ka ₹30–50 wala pack). A4 glossy/matte 16+ jab customer zyada mange.
- Paper type app me bade button: "Chhota paper (4×6)" / "Bada paper (A4)" — inch/mm operator ko mat samjhao, photo dikhao.
- Glossy vs matte: media setting galat = ink phailta hai ya dull. Profile me media lock, paper badle to app puche.
- PVC card sheet: phase-2, alag profile (CR80 layout A4 par), laser/inkjet PVC sheet alag hoti hai — galat printer warning.

## 9. Testing matrix (launch se pehle)
Kam se kam ye real hardware par, CSC shops me:
Epson L805 (USB), Epson L3210/L3250, Canon G3010/G3020 (WiFi+USB), Canon G570, HP Smart Tank 515, Brother DCP-T520W.
Har ek par: calibration ke baad ruler size, 20 lagatar jobs (queue), paper-out beech me, USB nikal kar, PC sleep se jagakar, WiFi badal kar, borderless on/off.
Pass criteria: size ±0.5mm, one-tap se print start <10s, koi dialog nahi, double print zero, error message Hindi me samajh aaye bina training ke.

## 10. Build order for Claude
1. Sheet PDF generator exact-size + calibration test sheet (phone par, bina printer ke verify points/DPI).
2. Helper spike: tray app + QR pairing + SumatraPDF silent print ek real Epson/Canon par, exit code + spooler status.
3. Queue/idempotency/retry + Hindi errors.
4. Calibration wizard + profile save.
5. IPP direct route (bonus) — sirf Helper stable hone ke baad.
6. System dialog + share fallback.
Full app/backend/admin tabhi jab spike report Dev approve kare (CLAUDE-HANDOFF.md order same rahega).

## Sources checked
Kagazo CSC printer calibration matrix, QuickPhotoGrid 300DPI scaling guide, SizeSnap/Scan&Prints CSC sheet specs, Mopria/Android print service limits, SumatraPDF command-line printing docs (exit codes, -print-to, -print-settings).
