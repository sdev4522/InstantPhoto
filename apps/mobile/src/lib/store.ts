// Tiny persisted store (SQLite-backed kv) + useSyncExternalStore. No extra deps.
import { useSyncExternalStore } from 'react';
import Storage from 'expo-sqlite/kv-store';

import { AUTO_CROP, DEFAULT_MARGIN, type ManualCrop, type PaperId } from './sheet';
import { IDENTITY, type Tone } from './autofix';
import { ADJ_DEFAULT, LOOKS, type Adjust, type FaceStats, type LookId } from './retouch';

export type Lang = 'hi' | 'en';
export type Bg = 'white' | 'blue' | 'normal';
/** queued → sending → printing → done | failed | held (printer waiting, e.g. paper out). */
export type JobStatus = 'rendering' | 'queued' | 'sending' | 'printing' | 'held' | 'done' | 'failed';

export interface PrintJob {
  id: string;
  count: number;
  paper: PaperId;
  sheets: number;
  status: JobStatus;
  route: 'helper' | 'system' | 'gallery';
  /** new print, reprint, or free calibration test (tests are never charged). */
  kind?: 'new' | 'reprint' | 'test';
  error?: string; // error code (PAPER_OUT, JAM, OFFLINE, …) or message
  at: number;
  synced?: boolean;
  /** Sheet PDF on the phone (kept until done, so an offline job is never lost). */
  pdf?: string;
  copies?: number;
  profileId?: string;
  /** Original job for reprints (free within 10 min). */
  parentId?: string;
  attempts?: number;
  debit?: boolean;
}

/** One saved printer setup (printer-architecture.md §5). */
export interface PrinterProfile {
  id: string;
  name: string;
  route: 'helper' | 'system';
  printer_name_windows?: string;
  paper: PaperId;
  media: 'glossy' | 'matte' | 'plain';
  quality: 'high' | 'standard';
  borderless: boolean;
  scale_correction: number;
  offset_x_mm: number;
  offset_y_mm: number;
  outer_margin_mm: number;
  copies_default: number;
  calibrated_at: number | null;
  last_ok_job_at: number | null;
}

export interface Pairing { host: string; port: number; token: string; printer?: string; helper_id?: string }

export interface Persisted {
  lang: Lang;
  token: string | null;
  mobile: string | null;
  referralCode: string | null;
  /** Local view of the server quota; server value wins on sync. */
  quota: number;
  plan: 'free' | 'basic' | 'pro';
  pairing: Pairing | null;
  /** Printer profiles; profileId = default photo printer (★). */
  profiles: PrinterProfile[];
  profileId: string | null;
  defaults: { paper: PaperId; count: number; bg: Bg };
  jobs: PrintJob[];
  /** Last rendered sheet PNG files (for 1-tap reprint). Deleted on "new customer". */
  lastSheetFiles: string[];
  lastMeta: { paper: PaperId; count: number; landscape: boolean } | null;
  profile: { name: string; email: string; shop: string; city: string; state: string };
  prefs: { haptics: boolean; autoFix: boolean; theme: 'system' | 'light' | 'dark'; autoDelete: boolean; look: LookId };
  config: { free_sheets: number; prices: { basic: number; pro: number }; min_app_version: string; flags: Record<string, unknown> };
}

/** Per-customer session (never persisted: photos are not kept). */
export interface Session {
  srcUri: string | null;
  srcW: number;
  srcH: number;
  face: { x: number; y: number; w: number; h: number } | null;
  fgUri: string | null; // cut-out with transparent background (on-device segmentation)
  bg: Bg;
  tone: Tone; // auto-fix result (WB/levels)
  stats: FaceStats | null; // face L* / side gap (drives auto lighting)
  look: LookId; // preset: normal | studio | bright
  adj: Adjust; // Roshni / Saaf skin / Rang (non-destructive edit params)
  crop: ManualCrop; // operator crop on top of the auto face crop
  count: number;
  paper: PaperId;
}

const KEY = 'turant:v1';
const initial: Persisted = {
  lang: 'hi',
  token: null,
  mobile: null,
  referralCode: null,
  quota: 20,
  plan: 'free',
  pairing: null,
  profiles: [],
  profileId: null,
  defaults: { paper: '4x6', count: 8, bg: 'white' },
  jobs: [],
  lastSheetFiles: [],
  lastMeta: null,
  profile: { name: '', email: '', shop: '', city: '', state: '' },
  prefs: { haptics: true, autoFix: true, theme: 'system', autoDelete: true, look: 'studio' },
  config: { free_sheets: 20, prices: { basic: 99, pro: 199 }, min_app_version: '1.0.0', flags: {} },
};

function load(): Persisted {
  try {
    const raw = Storage.getItemSync(KEY);
    if (!raw) return migrateProfiles(initial);
    const p = JSON.parse(raw);
    const prefs = { ...initial.prefs, ...p.prefs };
    if (!(prefs.look in LOOKS)) prefs.look = 'studio'; // v1 looks (natural/off) → studio
    const migrated = migrateProfiles({ ...initial, ...p });
    return { ...migrated, prefs, profile: { ...initial.profile, ...p.profile } };
  } catch {
    return migrateProfiles(initial);
  }
}

export function newProfile(patch: Partial<PrinterProfile> = {}): PrinterProfile {
  const paper = patch.paper ?? '4x6';
  return {
    id: `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name: 'Photo printer', route: 'helper', paper, media: 'glossy', quality: 'high', borderless: false,
    scale_correction: 1, offset_x_mm: 0, offset_y_mm: 0, outer_margin_mm: DEFAULT_MARGIN[paper], copies_default: 1,
    calibrated_at: null, last_ok_job_at: null, ...patch,
  };
}

/** v1 stored a single calib {scale %, dx, dy}; turn it into the first profile. */
function migrateProfiles(p: Persisted & { calib?: { scale: number; dx: number; dy: number } }): Persisted {
  if (p.profiles?.length) return p;
  const c = p.calib;
  const prof = newProfile({
    paper: p.defaults?.paper ?? '4x6',
    name: p.pairing?.printer ?? 'Photo printer',
    printer_name_windows: p.pairing?.printer,
    scale_correction: c ? c.scale / 100 : 1, offset_x_mm: c?.dx ?? 0, offset_y_mm: c?.dy ?? 0,
    calibrated_at: c && (c.scale !== 100 || c.dx || c.dy) ? Date.now() : null,
  });
  const { calib: _drop, ...rest } = p;
  void _drop;
  return { ...rest, profiles: [prof], profileId: prof.id };
}

export function activeProfile(s: Persisted = state): PrinterProfile {
  return s.profiles.find((x) => x.id === s.profileId) ?? s.profiles[0] ?? newProfile();
}
export function saveProfile(p: PrinterProfile, makeDefault = false) {
  setState((s) => ({
    profiles: s.profiles.some((x) => x.id === p.id) ? s.profiles.map((x) => (x.id === p.id ? p : x)) : [...s.profiles, p],
    profileId: makeDefault || !s.profileId ? p.id : s.profileId,
  }));
}

let state: Persisted = load();
const freshSession = (): Session => ({
  srcUri: null, srcW: 0, srcH: 0, face: null, fgUri: null,
  bg: state.defaults.bg, tone: IDENTITY, stats: null, look: state.prefs.look, adj: ADJ_DEFAULT, crop: AUTO_CROP,
  count: state.defaults.count, paper: state.defaults.paper,
});
let session: Session = freshSession();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));

export function getState() { return state; }
export function setState(patch: Partial<Persisted> | ((s: Persisted) => Partial<Persisted>)) {
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
  Storage.setItemSync(KEY, JSON.stringify(state));
  emit();
}
export function useStore<T>(sel: (s: Persisted) => T): T {
  return useSyncExternalStore(subscribe, () => sel(state));
}

export function getSession() { return session; }
export function setSession(patch: Partial<Session>) { session = { ...session, ...patch }; emit(); }
export function resetSession() { session = freshSession(); emit(); }
export function useSession<T>(sel: (s: Session) => T): T {
  return useSyncExternalStore(subscribe, () => sel(session));
}

export function upsertJob(job: PrintJob) {
  setState((s) => {
    const rest = s.jobs.filter((j) => j.id !== job.id);
    return { jobs: [job, ...rest].slice(0, 100) };
  });
}

export const todayPrints = (jobs: PrintJob[]) => {
  const d = new Date().toDateString();
  return jobs.filter((j) => j.status === 'done' && new Date(j.at).toDateString() === d).reduce((a, j) => a + j.sheets, 0);
};
