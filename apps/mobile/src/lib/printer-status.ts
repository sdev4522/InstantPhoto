// Home status dot (spec §5.3): green = default printer ready, amber = reachable but needs attention, red = not reachable.
import { findHelper } from './discovery';
import { cmpVersion } from './api';
import { checkVersion, helperHealth, helperStatus } from './helper';
import { getPrinterAttributes, isWarningOnly, reasonToCode } from './ipp';
import { activeProfile, getState, setState } from './store';

export interface PrinterHealth { state: 'ready' | 'attention' | 'offline' | 'none'; code?: string; label?: string; warn?: boolean }

let lastScan = 0;

export async function checkPrinter(): Promise<PrinterHealth> {
  const st = getState();
  const prof = activeProfile(st);
  if (prof.route === 'system') return { state: 'ready', label: prof.name };
  if (prof.route === 'ipp') {
    if (!prof.ipp) return { state: 'none' };
    try {
      const c = await getPrinterAttributes(prof.ipp.uri, 2500);
      const code = reasonToCode(c.reasons);
      return { state: code && code !== 'PAUSED' ? 'attention' : 'ready', code: code ?? undefined, label: prof.name, warn: isWarningOnly(c.reasons) };
    } catch { return { state: 'offline', code: 'OFFLINE', label: prof.name }; }
  }
  let p = st.pairing;
  if (!p) return { state: 'none' };
  let h = await helperHealth(p);
  // PC got a new IP? find the same helper_id (throttled: once a minute while offline).
  if (!h && Date.now() - lastScan > 60000) {
    lastScan = Date.now();
    const moved = await findHelper(p.helper_id, p.host, p.port);
    if (moved) { p = { ...p, host: moved.host, port: moved.port }; setState({ pairing: p }); h = moved.health; }
  }
  if (!h) return { state: 'offline', code: 'HELPER_OFFLINE', label: prof.name };
  try { checkVersion(h); } catch { return { state: 'attention', code: 'HELPER_OUTDATED', label: prof.name }; }
  if (h.version && h.version !== p.helper_version) setState({ pairing: { ...p, helper_version: h.version } });
  const min = st.config.printer?.helper_min_version;
  if (min && h.version && cmpVersion(h.version, min) < 0) return { state: 'attention', code: 'HELPER_OUTDATED', label: prof.name };
  const s = await helperStatus(p);
  if (!s) return { state: 'attention', code: 'UNAUTHORIZED', label: prof.name };
  return { state: s.ready ? 'ready' : 'attention', code: s.code, label: s.printer ?? prof.printer_name_windows ?? prof.name, warn: s.warnings?.includes('INK_LOW') };
}
