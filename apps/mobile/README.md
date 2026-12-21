# TurantPhoto — Mobile (Expo SDK 58, TypeScript, ExpoKit UI)

Flow: Home → Camera/Gallery → Edit (BG white/blue/original, light, zoom) → Count & Paper → Print.

- `src/lib/sheet.ts` mm-accurate layout (35×45, 4×6 = 8-up landscape, A4 = 32-up), 300 DPI
- `src/lib/render.ts` single Skia draw path for preview + print raster, calibration (scale %, X/Y mm)
- `modules/turant-vision` local Expo module (Android, ML Kit face detection + subject segmentation, on-device)
  → needs a dev build (`npx expo run:android` / EAS). In Expo Go it is absent: centre crop + original BG.
- `src/lib/helper.ts` Windows Helper LAN client (contract in `apps/helper/README.md` / agent board)
- `src/lib/api.ts` backend; unset `EXPO_PUBLIC_API_URL` = stub mode (any 6-digit OTP, local quota)
- Photos never leave the phone; wiped on "New customer". Only the last sheet PNG is kept for reprint.

Env: `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SUPPORT_WHATSAPP` (e.g. 9198xxxxxxxx).
Run: `npm start` (Expo Go, no BG removal) · `npx expo run:android` (full, needs Android SDK).
Checks: `npx tsc --noEmit && npx expo lint`.
