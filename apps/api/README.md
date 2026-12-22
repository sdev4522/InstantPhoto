# TurantPhoto API & Admin (`apps/api`)

Laravel 13 + Sanctum + Filament v5 backend for TurantPhoto (InstantPhoto).

## Quick Setup (local SQLite)

```bash
cd apps/api
composer install
cp .env.example .env
php84 artisan key:generate
touch database/database.sqlite
php84 artisan migrate --seed
php84 artisan serve
```

- API base URL: `http://localhost:8000/api`
- Admin panel: `http://localhost:8000/admin`
- Default seeded admin: `admin@turantphoto.in` / `ChangeMe@123` (override via `ADMIN_DEFAULT_EMAIL` and `ADMIN_DEFAULT_PASSWORD` in `.env`!)

## Environment Variables

- `TURANTPHOTO_OTP_DRIVER=log` (logs 6-digit OTP to `storage/logs/laravel.log` as `[OTP STUB]`)
- `TURANTPHOTO_EXPOSE_DEBUG_OTP=false` (set `true` only on local if you want `debug_otp` returned in JSON)
- `TURANTPHOTO_PAYMENT_DRIVER=stub` (`stub` simulates verification for local/dev; set to `razorpay` or `unconfigured` to return `501` until Phase 4)

## REST Endpoints

Public:
- `GET  /api/config` → `{ free_sheets, prices: { basic, pro }, min_app_version, flags: {} }`
- `GET  /api/plans` → admin-configurable plan catalog
- `POST /api/auth/send-otp` `{ mobile }` → `{ ok, mobile, expires_in, message }` (rate-limited: 3/hr/mobile)
- `POST /api/auth/verify-otp` `{ mobile, otp, device_id?, platform?, app_version?, fcm_token? }` → `{ token, is_new_user, user, plan, quota_balance }`

Authenticated (`Authorization: Bearer <token>`):
- `POST  /api/auth/logout`
- `GET   /api/me` → `{ user, plan, quota_balance }`
- `PATCH /api/me` `{ name?, shop_name?, city?, state?, language? }`
- `GET   /api/prints`
- `POST  /api/prints` `{ count, sheets?, paper, preset?, size_preset?, status?, printer_name?, device_id?, client_id?, printed_at? }`
- `POST  /api/prints/sync` `{ jobs: [{ client_id, count, sheets?, paper, preset?, status, printed_at? }] }` → `{ synced, skipped, quota_balance, jobs }` (idempotent on `client_id`, debits `sheets`, allows offline overdraft)
- `POST  /api/subscription/create` `{ plan: "basic"|"pro", method?: "razorpay"|"play_store" }`
- `POST  /api/subscription/verify` `{ plan, method?, payment_id?, razorpay_payment_id?, razorpay_order_id?, razorpay_signature?, play_purchase_token? }`
- `POST  /api/referral/apply` `{ code }`
- `GET   /api/referral/stats`
- `POST  /api/helper/pair` `{ pairing_code, helper_id?, printer_profile? }` (stores hashed token only)
- `POST  /api/support` `{ message }`

## Admin Panel Roles

- `super_admin`: Full access (Dashboard, Users, Subscriptions, Payments, Referrals, Print Jobs, App Config, Support Tickets, Admin Users)
- `support`: Users (search, manual quota adjust, block/unblock) & Support Tickets only

## Tests

```bash
php84 artisan test
php84 vendor/bin/pint --test
```
