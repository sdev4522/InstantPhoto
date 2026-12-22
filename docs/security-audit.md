# Security audit — 2026-12-22 (CLAUDE)

Scope: `apps/mobile` (Expo app), `apps/api` (Laravel API + Console + Filament), `apps/helper` (Windows PC Helper LAN API).
Method: code review of every auth, payment, quota and network path plus dependency audit. Not done: penetration test on a deployed server, real devices.

## Fixed

| # | Sev | Where | Problem | Fix |
|---|-----|-------|---------|-----|
| 1 | **Critical** | API `/subscription/verify` | Payment driver defaulted to `stub`, which marks any request as paid → anyone could get Pro for free if the env var was forgotten in production. | Default is `unconfigured` in production; the stub refuses to run when `APP_ENV=production` regardless of config. Test: `SecurityTest::test_payment_stub_never_grants_a_plan_in_production`. |
| 2 | **Critical** | Mobile `api.ts` | A release build without `EXPO_PUBLIC_API_URL` ran in "stub mode": any OTP accepted, unlimited local quota. | Stub mode only in `__DEV__`. Release builds refuse any non-HTTPS API URL. |
| 3 | High | API OTP | Every OTP was written in plain text to the log in all environments (log access = login bypass), with the full mobile number. | The log driver only runs outside production (masked number). In production with no SMS adapter, `send-otp` returns 503 (fail closed). |
| 4 | High | API `/auth/*` | No per-IP limit: SMS pumping / toll fraud across many numbers, OTP guessing. | `throttle:otp` = 5/min and 30/hour per IP, plus the existing 3/hour per number and 5 tries per code. |
| 5 | High | Mobile | Sanctum API token stored in the plain SQLite key-value file. | Moved to Keychain/Keystore (`expo-secure-store`), migrated once on upgrade; the disk only stores a placeholder. |
| 6 | High | API | Blocked users kept working with their existing token (only Console block revoked tokens; Filament block did not). | `EnsureUserActive` middleware on every authenticated route revokes the token and returns `403 account_blocked`; the app logs out. |
| 7 | Medium | API | Tokens never expired. | 180-day expiry (`SANCTUM_EXPIRATION_MINUTES`). App clears the session on 401. |
| 8 | Medium | API | No general rate limit. | `throttleApi()`: 120 req/min per user/IP. |
| 9 | Medium | Mobile → API | `device_id` was never sent at login → the "free sheets once per phone" rule could be beaten with new SIMs. | App sends `device_id`, `platform` and `app_version` on verify. |
| 10 | Medium | Helper LAN API | Any web page open in a browser on the shop LAN could call the Helper (CSRF / DNS rebinding against `/v1/pair`). | Requests carrying `Origin` or `Sec-Fetch-Site` get 403; the native app never sends them. Test: `browser_requests_are_refused`. |
| 11 | Medium | API / web | No security headers. | `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, HSTS on HTTPS, `no-store` on API responses. |
| 12 | Low | API deps | `league/commonmark` advisory (medium). | Updated; `composer audit` is clean. |
| 13 | Low | Console | Revenue counted only `captured` while the API writes `paid`. | Both counted. |

## Checked and OK

- OTP: `random_int`, stored as a bcrypt hash, 5-minute expiry, single use, 5 attempts.
- Sanctum tokens are hashed in the DB. Console uses a separate `admin` guard with rate-limited login, session regeneration, CSRF (Inertia/Laravel) and role gates (support cannot see money or config).
- Mass assignment: API controllers only use validated input. `status` is never accepted from the app.
- Quota and billing are decided on the server (tests, reprint window, unknown→done single debit). The phone's own claims are not trusted.
- Photos and PDFs never leave the LAN. Printer telemetry is metadata only.
- Helper: bearer device token stored as a SHA-256 hash, one-time QR token, 5 wrong codes → 5-minute lock, max 5 phones, body size limit, PDF magic and sha256 check.

## Known residual risks (accepted or later)

- **Offline printing beyond quota**: sync allows overdraft so offline shops keep working. A modified app that never syncs can print without paying. Mitigation later: Play Integrity attestation + server check of last sync age.
- **LAN traffic is plain HTTP** (IPP and Helper): needed for consumer printers. The Helper's token is sent in clear on the shop Wi-Fi. Plan: TLS with a pinned self-signed cert (the QR already carries `cert_fingerprint`).
- **Mobile npm audit**: 18 advisories, all in build-time tooling (eslint, Expo CLI plist/svg parsers). Not shipped in the app. Do not run `npm audit fix --force`, which breaks Expo; they clear with the next Expo SDK patch.
- **Filament `/admin`** remains a second admin surface until the Console is signed off. Remove it after sign-off.
- `TrustProxies`: set it when deploying behind a load balancer, or rate limits will see the proxy IP.

## Production env checklist

See the bottom of `apps/api/.env.example`: `APP_DEBUG=false`, HTTPS `APP_URL`, `SESSION_SECURE_COOKIE=true`, `SESSION_ENCRYPT=true`, real OTP and payment drivers, a strong `ADMIN_DEFAULT_PASSWORD`, support contacts, and a review account.
