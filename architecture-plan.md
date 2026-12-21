# TurantPhoto — Complete Architecture & Product Plan
**For:** Dev Shakya → Claude (build) | **Date:** 21 Dec 2026 | **Status:** Planning, validation first
**One line:** CSC operator ke phone se photo → AI bg/lighting fix → count select → 10 second me counter printer se print. No Photoshop, no phone→laptop transfer, no size-bigadne wala print dialog.

---

## 1. Product Positioning (kyun jeetega)
- **User:** CSC VLE / cyber cafe / photo studio operator (Android phone, Windows PC + USB inkjet printer — Epson L805/L8050, Canon G-series, HP Smart Tank).
- **Pain:** Photo kheecho → WhatsApp/cable se laptop → Photoshop grid → print dialog me size galat. 5 minute/customer, queue me bheed.
- **Promise:** 10 second, one-tap silent print, saved printer profile, size kabhi nahi bigdega.
- **Competition:** BharatScanner (free, CSC mode, passport sheet — lekin scanner app, direct-print workflow nahi), PassPhoto/TS Studio (aam user), **Printoraa (direct rival: ₹99/month, Windows Print Agent + counter QR — customer upload model)**.
- **Hamara farak:** Operator-first (customer QR nahi), phone camera face-guide, on-device AI (zero per-photo cost, privacy), Hindi-first UI, offline-tolerant, form-photo presets (SSC/UPSC KB resize) retention ke liye.
- **Market:** ~5.54 lakh CSC India, ~1.28 lakh UP. 1,000 shops × ₹99 = ₹99k/month; 5,000 × ₹199 ≈ ₹10 lakh/month. Ladai distribution ki hai, code ki nahi.

## 2. Feature List

### MVP (Phase 1 — Android)
1. Mobile OTP login (no password jhanjhat)
2. Camera with face-guide overlay (head size/position sahi), low-light warning
3. Gallery se photo select
4. Auto-crop 35×45mm (Indian passport), face detection se center
5. AI background: White / Blue / Normal (original) toggle — on-device
6. Lighting fix: auto-brightness/contrast + manual slider
7. Count select: 4 / 8 / 12 / 16 / 32 photos
8. Paper: 4×6 inch / A4, sheet preview cutting lines ke saath, 300 DPI render
9. One-tap print → Windows Helper (LAN) silent print, 100% actual size
10. Wi-Fi printer direct print (system print service) — bonus route
11. Reprint last sheet (1 tap)
12. Print queue + status (printing / done / failed + retry)
13. Free quota counter visible (kitni sheets bachi)
14. Referral: invite link/code, dono ko free sheets
15. Customer photo auto-delete after print (privacy), history me sirf count/time
16. Hindi + English UI toggle (Hindi default)
17. Offline mode: photo/edit/sheet offline, print LAN par; quota sync baad me

### Phase 2 (retention + paisa)
- Form-photo presets: SSC, UPSC, IBPS, PAN, Aadhaar, voter ID — size + KB limit ek tap me, signature resize bhi
- PVC card layout (Aadhaar/PAN front-back one page, exact size)
- Stamp size, visa size (2×2 inch US), custom size
- Multiple customers queue (per-customer folder, BharatScanner jaisa)
- Shop profile: naam/logo sheet ke neeche optional
- Print history + daily earning estimate (sheets × rate)
- HD enhance (cloud AI, premium only, per-photo cost pass-through)
- iOS app (same codebase)

### Phase 3 (scale)
- Counter QR customer self-upload (Printoraa model) — optional add-on
- Multi-shop / distributor dashboard, reseller commission
- WhatsApp par customer ko digital copy bhejna
- API for other CSC tools

### Explicitly NOT in MVP
- Photo editing suite, filters, stickers (generic editor nahi banna)
- Online payment from customer, e-commerce
- Cloud photo storage (privacy + cost)

## 3. Tech Stack / Framework

| Layer | Choice | Kyun |
|---|---|---|
| Mobile app | **React Native + Expo (TypeScript)** | Dev ko TS/Next.js aata hai, ek codebase Android+iOS, Linux laptop (Mi Notebook Ultra) par dev, iPhone par Expo Go test, EAS cloud build (Mac nahi chahiye) |
| Camera | expo-camera + face detection (ML Kit) | Face-guide overlay, auto-crop |
| AI bg remove | **On-device:** Android ML Kit Subject/Selfie Segmentation; iOS Vision framework (native module) | Per-photo cost zero, offline, privacy. remove.bg API band ho chuki (1 Dec 2026) — us par mat bano. Cloud (Photoroom ~$0.02) sirf Phase-2 HD enhance |
| Image processing | react-native-skia / expo-image-manipulator | 300 DPI sheet render, crop, brightness |
| Local storage | SQLite (expo-sqlite) + MMKV | Offline quota, queue, history |
| Windows Helper | **Tauri (Rust) ya Electron tray app** — Tauri preferred (chhota size ~5MB, CSC PC slow hote hain) | Silent print, printer profile, LAN server |
| Backend API | **Laravel ya Node (NestJS/Fastify)** — Dev Laravel expert hai, speed ke liye Laravel | OTP, subscription, quota, referral, admin |
| Database | **MySQL / MariaDB** (Laravel ke saath) ya PostgreSQL | Simple relational data hai |
| Cache/Queue | Redis (optional MVP me database queue chalegi) | OTP rate-limit, jobs |
| Auth | Mobile OTP (MSG91 / Fast2SMS / Twilio) + JWT (Sanctum) | CSC user password bhool jata hai |
| Payments | **Razorpay** (UPI/card, subscription) + Play Store Billing (Android in-app ke liye policy) | ₹99/₹199 monthly |
| Admin panel | Laravel Filament ya Next.js admin (Dev ka stack) | Neeche detail |
| Hosting | AWS EC2 (Dev ko aata hai) / Hetzner sasta; Nginx + PHP-FPM | Cost kam rakho |
| Analytics | PostHog / Firebase Analytics + Crashlytics | Funnel: install → first print → pay |
| Push | FCM | Quota khatam, offer, referral reward |

## 4. System Architecture

```
[Operator Phone - RN App]
   │  photo/edit/sheet sab on-device (offline OK)
   ├── LAN (Wi-Fi same network) ──► [Windows Helper - Tauri tray app]
   │                                   └── USB/Wi-Fi printer, silent print 100% size
   ├── System print ──► [Wi-Fi Printer direct]
   └── HTTPS API ──► [Laravel Backend] ──► MySQL, Redis, Razorpay, SMS OTP
                          │
                     [Admin Panel - Filament/Next.js]
```

**Print flow (main route):**
1. Ek baar setup: Helper PC par install → QR code dikhata hai → phone app scan → pairing token save (same Wi-Fi LAN).
2. Helper me printer + paper (4×6/A4) + quality (High/Photo) + borderless on/off profile save.
3. App sheet ko 300 DPI PNG/PDF render karke LAN par Helper ko bhejta hai (HTTP POST, pairing token auth).
4. Helper bina dialog ke print spool karta hai, exact mm size (printer driver "fit to page" bypass — raw page size set karke).
5. Helper status wapas bhejta hai: printing → done/failed. App me reprint button.
6. Calibration: pehli baar test sheet print → operator scale adjust (±%) save — har printer model ka margin alag hota hai, ye step size-reject rokta hai.

**Fallbacks:** Helper offline ho to app sheet gallery me save + share option; Wi-Fi printer ho to direct system print.

## 5. Database Schema (MySQL)

```
users            id, mobile (unique), name, shop_name, city, state, language (hi/en),
                 referral_code (unique), referred_by (user_id), status, created_at
devices          id, user_id, platform (android/ios), device_id, fcm_token, app_version
subscriptions    id, user_id, plan (free/basic/pro), status (active/expired/cancelled),
                 starts_at, ends_at, razorpay_subscription_id, play_purchase_token
quota_ledger     id, user_id, type (free_grant/referral_bonus/print_debit/subscription),
                 sheets_delta, balance_after, reference, created_at
print_jobs       id, user_id, device_id, count, paper (4x6/a4), size_preset,
                 status (queued/printing/done/failed), printer_name, created_at
                 -- photo store NAHI karna, sirf metadata
referrals        id, referrer_id, referee_id, status (installed/first_print/rewarded), rewarded_at
payments         id, user_id, amount, currency, method (razorpay/play_store),
                 gateway_payment_id, status, invoice_no, created_at
helper_pairings  id, user_id, helper_id, pairing_token_hash, printer_profile (JSON), last_seen_at
app_config       key, value  -- free sheets count, prices, feature flags (admin se change)
support_tickets  id, user_id, message, status, created_at
admin_users      id, name, email, password_hash, role (super_admin/support)
```

**Quota logic:** Har print = 1 sheet debit (count chahe 4 ho ya 32 — simple rakho, operator ko samajh aaye). Balance quota_ledger se, offline print local debit + sync par reconcile (server authoritative, negative balance par grace 5 sheets phir block).

## 6. APIs (REST, Laravel, JWT/Sanctum)

```
POST /api/auth/send-otp        {mobile}
POST /api/auth/verify-otp      {mobile, otp} → token
GET  /api/me                   profile + plan + quota balance
POST /api/prints               {count, paper, preset, status} → quota debit
POST /api/prints/sync          offline jobs batch sync
GET  /api/plans                pricing (admin-configurable)
POST /api/subscription/create  {plan} → Razorpay order/subscription
POST /api/subscription/verify  payment verify / Play purchase token verify
POST /api/referral/apply       {code}
GET  /api/referral/stats       invited, rewarded, earned sheets
POST /api/helper/pair          {pairing_code} → token
GET  /api/config               free quota, prices, min app version, feature flags
POST /api/support              ticket create
```
Rate-limit OTP (3/hour/mobile), sab endpoints auth except config/plans. Photo kabhi server par upload nahi hogi (privacy promise + bandwidth cost zero) — ye marketing point bhi hai.

## 7. Screens (Mobile — sirf 5 main)

1. **Home:** Bada "📸 Photo Kheecho" + "Gallery se lo" button, printer connected status (green/red dot), aaj ke prints, bachi hui free sheets, referral card.
2. **Camera:** Face-guide oval overlay, "thoda peeche / light kam hai" hints, capture.
3. **Edit:** Auto-crop preview, BG toggle (White/Blue/Normal), lighting slider, retake.
4. **Count & Sheet:** 4/8/12/16/32 chips, 4×6/A4 toggle, live sheet preview cutting lines ke saath.
5. **Print:** Bada PRINT button, progress, "Print ho gaya ✓", Reprint, Naya Customer.
Plus: Login (OTP), Plans/Paywall (quota khatam par), Referral, Settings (language, printer pairing, calibration), Help (Hindi video guide link + WhatsApp support button).

**Design rules:** Hindi-first bade buttons, kam text, ek screen = ek kaam, bade touch targets (counter par jaldi me tap hota hai), dark/light dono, low-end Android (2GB RAM) par smooth.

## 8. Admin Panel (Filament / Next.js)

- **Dashboard:** Total users, active shops (7/30 din), prints/day, revenue MRR, conversion free→paid, churn
- **Users:** Search mobile/shop/city, plan change, quota manually add (support ke liye), block/unblock
- **Subscriptions & Payments:** List, refund mark, failed payments, invoice download
- **Referrals:** Top referrers, fraud check (same device multiple accounts)
- **Config:** Free sheets count, plan prices, referral reward — bina app update ke change
- **App versions:** Min version force-update, feature flags
- **Support tickets:** List, reply status
- **Broadcast:** Push notification bhejna (offer/update) segment wise (free/paid, state)
- **Roles:** Super admin (Dev), Support (sirf users/tickets/quota)

## 9. Subscription / Free / Referral Model

- **Free:** 20 sheets (5 bahut kam — experience hi nahi hoga; 20 me aadat padegi), sab core features, chhota watermark NAHI (operator customer ko dega, watermark = reject).
- **Basic ₹99/month:** Unlimited passport sheets, printer profiles, reprint, history.
- **Pro ₹199/month:** Basic + form presets (SSC/UPSC KB), PVC layout, signature resize, priority WhatsApp support, HD enhance credits.
- **Referral:** Invite se dost install + pehla print kare to dono ko 20 sheets free. Cap: mahine me max 5 referral rewards (fraud rokne).
- **Payment routes:** Play Store Billing (policy-safe), Razorpay UPI link WhatsApp/web se (commission bachao — lekin Play policy dhyaan se, app ke andar bahar payment ka hint risky hai; pehle Play Billing hi rakho).
- **iOS:** Apple 15–30% cut, price ₹149/₹249 rakho, baad me launch.

## 10. Security & Privacy
- Photo device se bahar nahi jaati (on-device AI, LAN print) — privacy policy me saaf likho, Play Store data-safety form asaan hoga.
- OTP rate-limit + expiry 5 min, JWT expiry + refresh.
- Helper pairing token hashed, LAN-only, token rotate option.
- API HTTPS only, input validation, SQL injection/XSS standard Laravel protection.
- Referral fraud: device fingerprint, ek device = ek free quota.
- Admin panel 2FA, role-based access.
- Customer photo auto-delete: print ke baad app cache clear, history me photo nahi.

## 11. Play Store / App Store Approval Plan
- **Pehle APK direct** WhatsApp se 10–20 test shops ko (approval wait nahi, real feedback).
- Play Developer account $25 one-time; photo app hai, sensitive permission sirf camera/gallery — approval aam taur par theek.
- Privacy policy page (resend.in jaisi ek simple page), data safety: no photo collection declare karo (sach bhi hai).
- iOS $99/year, subscription in-app purchase mandatory, price upar rakho. iOS Phase 2.

## 12. Development Roadmap

| Phase | Kaam | Time (Claude+Muse+Dev) |
|---|---|---|
| 0. Validation | 10 CSC shops visit, advance ₹99 test (brief me plan hai) | 1 din |
| 1. MVP Android | 5 screens, camera guide, on-device bg, sheet render, quota local | 2–3 din |
| 2. Windows Helper | Tauri tray, pairing QR, silent print, calibration | 1–2 din |
| 3. Backend + Admin | Laravel API, OTP, quota, referral, Filament admin | 2 din |
| 4. Payments | Play Billing + Razorpay, paywall | 1 din |
| 5. Real printer testing | Epson/Canon/HP par size calibration, 5 shops beta | 2–3 din |
| 6. Play Store launch | Listing Hindi+English, screenshots, demo video | 1 din + review wait |
| 7. Phase 2 features | Form presets, PVC, iOS | 1 hafta |

**Asli time code me nahi, real printers par testing + distribution me lagega.**

## 13. Distribution (launch ke baad)
- CSC WhatsApp/Telegram groups, VLE Facebook groups — Hindi demo video (10 second print live dikhao)
- YouTube Hindi tutorial: "Passport photo 10 second me print"
- Printer/paper sellers ke saath tie-up (counter par QR standee)
- Referral loop in-app
- UP se shuru (1.28 lakh CSC), phir Bihar/MP/Rajasthan

## 14. Risks & Mitigations
- **Free competitor (BharatScanner):** Speed + silent print hi becho, features nahi.
- **Printer size galat = form reject:** Calibration step + har popular model test.
- **₹99 par support cost:** Hindi video setup guide, in-app help, WhatsApp support time-bound.
- **Printoraa pehle se hai:** Operator-first angle + form presets se alag raho, price war mat karo.
- **Focus:** Resend + $1000 goal (28 Dec) pehle; TurantPhoto validation goal window ke baad build.

## 15. Claude ko build instructions (copy-paste ready)
1. Monorepo rakho: `apps/mobile` (Expo RN TS), `apps/helper` (Tauri), `apps/api` (Laravel), `apps/admin` (Filament ya Next.js).
2. Pehle mobile MVP offline-first banao (backend baad me stub), phir helper, phir API.
3. Photo kabhi server upload mat karna. AI bg on-device ML Kit.
4. Sheet render exact 300 DPI, mm-accurate (35×45mm photo, cutting lines).
5. Hindi default language, i18n file se (hi/en).
6. Har feature ke baad low-end Android emulator (2GB) par test.
7. Quota/plan prices hardcode mat karo — `/api/config` se.
