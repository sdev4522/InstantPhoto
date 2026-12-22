// Backend client (Laravel, apps/api). Offline-first: everything works without it; quota syncs later.
// EXPO_PUBLIC_API_URL unset → dev stub mode (any 6-digit OTP, local quota only).
import * as Crypto from 'expo-crypto';

import { getState, setState, type Persisted, type PrintJob } from './store';

import Constants from 'expo-constants';
import { Platform } from 'react-native';

export const API_URL = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '') || '';
// Stub mode is a dev convenience only: a release build without an API must never hand out free local quota.
export const stubMode = !API_URL && __DEV__;
// Release builds talk to the API over HTTPS only (OTP, tokens). Plain http is allowed for the LAN printer/Helper, not here.
const insecure = !__DEV__ && !API_URL.startsWith('https://');

export class AuthError extends Error {}
const GRACE = 5;

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (insecure) throw new Error('Server not configured');
  const token = getState().token;
  const r = await fetch(`${API_URL}/api${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  const body = await r.json().catch(() => ({}));
  if (r.status === 401 && token && !path.startsWith('/auth/')) {
    setState({ token: null }); // revoked / expired / account deleted → back to login
    throw new AuthError(body?.message || 'Session expired');
  }
  if (r.status === 403 && body?.error === 'account_blocked') {
    setState({ token: null });
    throw new AuthError(body.message);
  }
  if (!r.ok) throw new Error(body?.message || `HTTP ${r.status}`);
  return body as T;
}

export async function sendOtp(mobile: string) {
  if (stubMode) return { ok: true };
  return call<{ ok: boolean }>('/auth/send-otp', { method: 'POST', body: JSON.stringify({ mobile }) });
}

export async function verifyOtp(mobile: string, otp: string) {
  if (stubMode) {
    const code = 'TP' + (await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA1, mobile)).slice(0, 6).toUpperCase();
    setState({ token: 'stub', mobile, referralCode: code });
    return;
  }
  // device_id lets the server give the free sheets once per phone (not per new SIM).
  const r = await call<{ token: string }>('/auth/verify-otp', {
    method: 'POST',
    body: JSON.stringify({ mobile, otp, device_id: getState().deviceId, platform: Platform.OS === 'ios' ? 'ios' : 'android', app_version: Constants.expoConfig?.version }),
  });
  setState({ token: r.token, mobile });
  await refreshMe();
}

interface Me { billing_account_id?: string; user: { mobile: string; referral_code: string; name?: string | null; email?: string | null; shop_name?: string | null; city?: string | null; state?: string | null }; plan: 'free' | 'basic' | 'pro'; quota_balance: number }

export async function refreshMe() {
  if (stubMode) return;
  try {
    await syncPrints();
    reportPrinters().catch(() => {});
    const me = await call<Me>('/me');
    const u = me.user, cur = getState().profile;
    setState({
      quota: me.quota_balance, plan: me.plan, referralCode: me.user.referral_code, billingAccountId: me.billing_account_id,
      // Local edits win when the server has nothing yet.
      profile: { name: u.name || cur.name, email: u.email || cur.email, shop: u.shop_name || cur.shop, city: u.city || cur.city, state: u.state || cur.state },
    });
  } catch { /* offline: keep local view */ }
}

export async function refreshConfig() {
  if (stubMode) return;
  try { setState({ config: await call('/config') }); } catch { /* keep cached */ }
}

export function canPrint(sheets: number) {
  const s = getState();
  return s.plan !== 'free' || s.quota - sheets >= -GRACE;
}

/** Local debit now; server reconciles on sync (server authoritative). */
export function debitLocal(sheets: number) {
  setState((s) => (s.plan === 'free' ? { quota: s.quota - sheets } : {}));
}

export async function syncPrints() {
  if (stubMode) return;
  // Final states go to the server: done (billing), failed + unknown (Console reliability/error stats; unknown→done
  // is resent once and debited once). Test sheets go too — free on the server, but they show printer health.
  const FINAL: PrintJob['status'][] = ['done', 'failed', 'unknown'];
  const synced = (j: PrintJob) => j.syncedStatus ?? (j.synced ? 'done' : undefined); // v1 rows: synced=true meant done
  const pending = getState().jobs.filter((j) => FINAL.includes(j.status) && synced(j) !== j.status).slice(0, 100);
  if (!pending.length) return;
  const r = await call<{ quota_balance: number }>('/prints/sync', {
    method: 'POST',
    body: JSON.stringify({
      jobs: pending.map((j: PrintJob) => {
        const prof = getState().profiles.find((p) => p.id === j.profileId);
        // Metadata only (no photo, no IP, no token). kind/parent_id let the server apply the 10-min free reprint rule.
        return {
          client_id: j.id, count: j.count, sheets: j.sheets, paper: j.paper, preset: 'passport_in', status: j.status, printed_at: new Date(j.at).toISOString(),
          error: j.status === 'done' ? undefined : (j.error && /^[A-Z_]{2,48}$/.test(j.error) ? j.error : j.status === 'unknown' ? 'UNKNOWN' : 'OTHER'),
          kind: j.kind ?? 'new', parent_id: j.parentId, route: j.route, copies: j.copies ?? 1, profile_id: j.profileId, attempts: j.attempts,
          printer_model: prof?.ipp?.model ?? prof?.printer_name_windows,
        };
      }),
    }),
  });
  const sent = new Map(pending.map((j) => [j.id, j.status]));
  setState((s) => ({ quota: r.quota_balance, jobs: s.jobs.map((j) => (sent.has(j.id) ? { ...j, synced: true, syncedStatus: sent.get(j.id) } : j)) }));
}

/** Printer telemetry (metadata only) → admin compatibility matrix. Best effort, after a sync. */
export async function reportPrinters() {
  if (stubMode) return;
  const st = getState();
  for (const p of st.profiles) {
    const mine = st.jobs.filter((j) => j.profileId === p.id && j.kind !== 'test');
    if (!mine.length && !p.calibrated_at) continue;
    const last = mine.find((j) => j.status === 'failed');
    await call('/printers/report', {
      method: 'POST',
      body: JSON.stringify({
        profile_id: p.id, route: p.route, printer_model: p.ipp?.model ?? p.printer_name_windows ?? null, paper: p.paper,
        scale_correction: p.scale_correction, offset_x_mm: p.offset_x_mm, offset_y_mm: p.offset_y_mm,
        calibrated_at: p.calibrated_at ? new Date(p.calibrated_at).toISOString() : null,
        helper_version: p.route === 'helper' ? st.pairing?.helper_version ?? null : null,
        ok_jobs: mine.filter((j) => j.status === 'done').length, failed_jobs: mine.filter((j) => j.status === 'failed').length, last_error: last?.error ?? null,
      }),
    }).catch(() => {});
  }
}

/** Profile lives on the phone first; server copy is best-effort (PATCH /api/me). */
export async function saveProfile(p: Persisted['profile']) {
  setState({ profile: p });
  if (stubMode) return { synced: false };
  try {
    await call('/me', { method: 'PATCH', body: JSON.stringify({ name: p.name || null, email: p.email || null, shop_name: p.shop || null, city: p.city || null, state: p.state || null, language: getState().lang }) });
    return { synced: true };
  } catch { return { synced: false }; }
}

/** Server checks the Google Play purchase with Google itself and returns the plan it granted. */
export async function verifyPlayPurchase(purchaseToken: string, productId: string) {
  const r = await call<{ plan: 'free' | 'basic' | 'pro' }>('/subscription/verify', { method: 'POST', body: JSON.stringify({ method: 'play_store', purchase_token: purchaseToken, product_id: productId }) });
  setState({ plan: r.plan });
  return r.plan;
}

/** Play / App Store requirement: in-app account deletion. Server anonymises the account; local data is wiped. */
export async function deleteAccount() {
  if (!stubMode) await call('/me', { method: 'DELETE' });
  setState({ token: null, mobile: null, pairing: null, jobs: [], profile: { name: '', shop: '', email: '', city: '', state: '' } });
}

export async function pushToken(token: string | null) {
  if (stubMode || !getState().token) return;
  await call('/me/push-token', { method: 'POST', body: JSON.stringify({ device_id: getState().deviceId, token, platform: Platform.OS === 'ios' ? 'ios' : 'android', app_version: Constants.expoConfig?.version }) });
}

export async function logoutServer() {
  if (!stubMode) await pushToken(null).catch(() => {}); // this phone stops getting the shop's broadcasts
  if (!stubMode) await call('/auth/logout', { method: 'POST' }).catch(() => {});
  setState({ token: null });
}

export interface ReferralStats { invited: number; rewarded: number; earned_sheets: number; reward_per_referral: number; monthly_rewards_used: number; monthly_cap: number }
export async function referralStats(): Promise<ReferralStats | null> {
  if (stubMode) return null;
  return call<ReferralStats>('/referral/stats').catch(() => null);
}

export interface Ticket { id: number; message: string; status: 'open' | 'resolved' | 'closed'; reply: string | null; created_at: string; updated_at: string }
export async function myTickets(): Promise<Ticket[]> {
  if (stubMode) return [];
  return (await call<{ tickets: Ticket[] }>('/support')).tickets;
}
export async function sendTicket(message: string) {
  if (stubMode) throw new Error('Server not configured');
  await call('/support', { method: 'POST', body: JSON.stringify({ message }) });
}

/** Semver compare: -1 / 0 / 1. Non-numeric parts count as 0. */
export function cmpVersion(a = '0', b = '0') {
  const x = a.split('.').map((n) => parseInt(n, 10) || 0), y = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0) ? -1 : 1;
  return 0;
}

export async function applyReferral(code: string) {
  if (stubMode) throw new Error('Server not configured');
  await call('/referral/apply', { method: 'POST', body: JSON.stringify({ code }) });
  await refreshMe();
}
