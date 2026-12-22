// LAN discovery for both routes (printer-helper-final-architecture.md §2 screen 1, §3.1, §5.1).
// mDNS (_ipp._tcp / _turantphoto._tcp) needs a native module (EAS dev build). Until then we do what works
// everywhere incl. Expo Go: a fast /24 sweep of IPP :631 and Helper :47821, identifying devices by
// printer-uuid / helper_id so an IP change (DHCP) is followed without the operator doing anything.
import * as Network from 'expo-network';

import { HELPER_PORT, HELPER_PORTS, helperHealth, type HelperHealth } from './helper';
import { getPrinterAttributes, type PrinterCaps } from './ipp';
import { getState } from './store';

export interface FoundHelper { kind: 'helper'; host: string; port: number; health: HelperHealth }
export interface FoundPrinter { kind: 'ipp'; host: string; caps: PrinterCaps }
export type Found = FoundHelper | FoundPrinter;

/** Common IPP resource paths: IPP Everywhere/AirPrint use ipp/print; some Brother/HP use ipp or root. */
const IPP_PATHS = ['ipp/print', 'ipp', ''];

export async function localSubnet(): Promise<{ ip: string; prefix: string } | null> {
  try {
    const ip = await Network.getIpAddressAsync();
    const m = ip?.match(/^(\d+\.\d+\.\d+)\.\d+$/);
    return m && ip !== '0.0.0.0' ? { ip, prefix: m[1] } : null;
  } catch { return null; }
}

/** Cheap "is something listening" probe: any HTTP answer (even 4xx) counts. */
async function open(url: string, ms: number) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try { await fetch(url, { method: 'GET', signal: ac.signal }); return true; } catch { return false; } finally { clearTimeout(t); }
}

export async function probePrinter(host: string, ms = 2500): Promise<FoundPrinter | null> {
  for (const path of IPP_PATHS) {
    try {
      const caps = await getPrinterAttributes(`ipp://${host}:631/${path}`, ms);
      return { kind: 'ipp', host, caps };
    } catch { /* try next path */ }
  }
  return null;
}

/**
 * Sweep the phone's /24 for Helpers and Wi-Fi printers (≈ 5–10 s on a home router).
 * opts.ipp=false on iOS (silent IPP print isn't allowed there; Helper is the one-tap route).
 */
export async function scanLan(opts: { helper?: boolean; ipp?: boolean; hosts?: string[]; helperPorts?: number[]; onFound?: (f: Found) => void; onProgress?: (p: number) => void; signal?: { stop: boolean } } = {}): Promise<Found[]> {
  const { helper = true, ipp = true } = opts;
  let hosts = opts.hosts;
  if (!hosts) {
    const net = await localSubnet();
    if (!net) return [];
    hosts = Array.from({ length: 254 }, (_, i) => `${net.prefix}.${i + 1}`).filter((h) => h !== net.ip);
  }
  const out: Found[] = [];
  let next = 0, done = 0;
  const worker = async () => {
    while (next < hosts!.length && !opts.signal?.stop) {
      const host = hosts![next++];
      const jobs: Promise<void>[] = [];
      if (helper) for (const port of opts.helperPorts ?? [HELPER_PORT]) jobs.push(helperHealth({ host, port }, 900).then((h) => {
        if (h) { const f: FoundHelper = { kind: 'helper', host, port, health: h }; out.push(f); opts.onFound?.(f); }
      }));
      if (ipp) jobs.push(open(`http://${host}:631/`, 900).then(async (up) => {
        if (!up) return;
        const f = await probePrinter(host);
        if (f) { out.push(f); opts.onFound?.(f); }
      }));
      await Promise.all(jobs);
      opts.onProgress?.(++done / hosts!.length);
    }
  };
  await Promise.all(Array.from({ length: 32 }, worker));
  return out;
}

/** Helper moved to a new IP: find the same helper_id (token stays valid, no re-pairing). */
export async function findHelper(helperId: string | undefined, nearHost: string, knownPort = HELPER_PORT): Promise<FoundHelper | null> {
  // 1) Same PC, other port (another app took ours at boot): quick, no sweep.
  const same = await Promise.all(HELPER_PORTS.filter((p) => p !== knownPort).map((port) => helperHealth({ host: nearHost, port }, 900).then((h) => (h ? { port, h } : null))));
  const local = same.find((x) => x && (!helperId || x.h.helper_id === helperId));
  if (local) return { kind: 'helper', host: nearHost, port: local.port, health: local.h };
  // 2) PC got a new IP (DHCP / router restart): sweep the /24 on the paired port and the default one.
  const m = nearHost.match(/^(\d+\.\d+\.\d+)\.\d+$/);
  const net = await localSubnet();
  const prefix = net?.prefix ?? m?.[1];
  if (!prefix) return null;
  const hosts = Array.from({ length: 254 }, (_, i) => `${prefix}.${i + 1}`).filter((h) => h !== nearHost && h !== net?.ip);
  const signal = { stop: false };
  let hit: FoundHelper | null = null;
  await scanLan({ ipp: false, hosts, signal, helperPorts: knownPort === HELPER_PORT ? [HELPER_PORT] : [knownPort, HELPER_PORT], onFound: (f) => {
    if (f.kind === 'helper' && (!helperId || f.health.helper_id === helperId)) { hit = f; signal.stop = true; }
  } });
  return hit;
}

/** Wi-Fi printer moved to a new IP: match by printer-uuid (fallback: make-and-model). */
export async function findPrinter(uuid: string | undefined, model: string, nearHost: string): Promise<FoundPrinter | null> {
  const net = await localSubnet();
  const prefix = net?.prefix ?? nearHost.match(/^(\d+\.\d+\.\d+)\.\d+$/)?.[1];
  if (!prefix) return null;
  const hosts = Array.from({ length: 254 }, (_, i) => `${prefix}.${i + 1}`).filter((h) => h !== nearHost && h !== net?.ip);
  const signal = { stop: false };
  let hit: FoundPrinter | null = null;
  await scanLan({ helper: false, hosts, signal, onFound: (f) => {
    if (f.kind === 'ipp' && (uuid ? f.caps.uuid === uuid : f.caps.makeModel === model)) { hit = f; signal.stop = true; }
  } });
  return hit;
}

/** Route W is usable when the printer takes PDF and can switch off scaling (or at least has the paper). */
export function ippUsable(c: PrinterCaps, paper: '4x6' | 'a4'): { ok: boolean; why?: 'NO_PDF' | 'NO_PAPER' | 'LASER' | 'BLOCKED' } {
  // Server kill switch: models that failed the real-shop test go through the PC Helper (decided from data).
  const pc = getState().config.printer;
  if (pc && (!pc.ipp_enabled || pc.ipp_blocked_models.some((m) => m && c.makeModel.toLowerCase().includes(m.toLowerCase())))) return { ok: false, why: 'BLOCKED' };
  if (!c.pdf) return { ok: false, why: 'NO_PDF' }; // PWG-raster path: next step, after the real-printer spike
  const kw = paper === '4x6' ? 'na_index-4x6_4x6in' : 'iso_a4_210x297mm';
  if (c.media.length && !c.media.includes(kw)) return { ok: false, why: 'NO_PAPER' };
  return { ok: true, why: c.laser ? 'LASER' : undefined };
}
