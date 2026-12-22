# Google Play release checklist — TurantPhoto (`in.turantphoto.app`)

## Done in code
- **Target SDK**: Expo SDK 58 targets the current required API level. 16 KB page-size compatible (Expo ≥ 53). Edge-to-edge is handled by Expo.
- **Permissions (final manifest)**: CAMERA, INTERNET, ACCESS_NETWORK_STATE, ACCESS_WIFI_STATE, VIBRATE, plus WRITE_EXTERNAL_STORAGE (old Androids only).
  - Blocked: READ_MEDIA_IMAGES, READ_MEDIA_VIDEO, READ_MEDIA_AUDIO, READ_MEDIA_VISUAL_USER_SELECTED, READ_EXTERNAL_STORAGE, RECORD_AUDIO, ACCESS_MEDIA_LOCATION, SYSTEM_ALERT_WINDOW, location.
  - This keeps the app compliant with the **Photo and Video Permissions policy**: gallery photos come from the system Photo Picker, and saving to the gallery is write-only, with a fallback to the share sheet.
- **Account deletion**: in the app (Settings → Delete account) and on the web at `https://<api-host>/delete-account`.
- **Privacy policy**: `https://<api-host>/privacy`, linked in Settings.
- **Cleartext HTTP** is enabled only because the app prints to LAN printers and the PC over HTTP. The API is HTTPS-only (enforced in code). Mention this if review asks.
- **Release build**: R8 minify, resource shrinking and PNG crunch. AAB built through `eas build -p android --profile production`; versionCode is auto-incremented by EAS.
- `allowBackup=false`, so tokens and job history are not copied to other phones by Android backup.

## Play Console — fill in
- **App access**: login needs OTP. Set `TURANTPHOTO_REVIEW_MOBILE` and `TURANTPHOTO_REVIEW_OTP` on the production API and give that number and OTP in the "App access" instructions.
- **Data safety** (matches `/privacy`):
  | Data type | Collected | Shared | Purpose | Optional |
  |---|---|---|---|---|
  | Phone number | Yes | No | Account management, fraud prevention | No |
  | Name | Yes | No | Account management | Yes |
  | Other info (shop name, city, state) | Yes | No | Account management | Yes |
  | Purchase history | Yes | No | App functionality, account management | — |
  | App interactions (print counts, errors) | Yes | No | App functionality, analytics | No |
  | Device or other IDs (install id, FCM token) | Yes | No | Fraud prevention, messages | No |
  | Photos | **No**: processed on device, never sent | — | — | — |
  - Encrypted in transit: Yes. Users can request deletion: Yes (in app and web URL).
- **Content rating**: IARC questionnaire answers: Utility/productivity, no user-generated content shared publicly, no violence → expect "Everyone" / 3+.
- **Target audience**: 18+ (business tool for shop operators). Not designed for children.
- **Ads**: No ads.
- **Payments**: subscriptions for digital features must use **Google Play Billing** (Razorpay is only for web or outside the app). Wire `play_billing` before enabling paid plans in the Play build.
- **Financial features / Government apps declarations**: not applicable. Do not claim government affiliation ("CSC" is the user's business type; avoid official logos in screenshots and listing text).
- **Store listing**: Hindi and English text, at least 2 phone screenshots, a 512×512 icon (`assets/images/icon.png` downscaled), and a 1024×500 feature graphic (to do).

## Before each release
1. `npx tsc --noEmit && npx expo lint` and API `php artisan test` pass.
2. `EXPO_PUBLIC_API_URL=https://…` is set in the EAS production env.
3. Internal testing track first, on at least: one Android 8–9 low-RAM phone (2–3 GB), one Android 13+, one Samsung (One UI) and one Xiaomi (MIUI/HyperOS, aggressive battery killer), on a real Wi-Fi printer and with the PC Helper.
