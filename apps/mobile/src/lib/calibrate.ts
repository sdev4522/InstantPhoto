// Calibration maths (printer-architecture.md §4), pure so it can be unit-tested.
// Driver model: physical = a·device + b per axis. We printed the test sheet with the current (k, d) and the
// operator measured the box (Wm×Hm) and the red crosses (Lm from left, Tm from top). Solve for new (k', d').
import { TEST } from './render-consts';

export interface Cal { scale_correction: number; offset_x_mm: number; offset_y_mm: number }
export interface Measure { boxW: number; boxH: number; left: number; top: number }

export function solveCalibration(cur: Cal, m: Measure, pageW: number, pageH: number) {
  const k = cur.scale_correction;
  const ax = m.boxW / (TEST.box.w * k), ay = m.boxH / (TEST.box.h * k); // driver scale per axis
  const k2 = k * ((TEST.box.w / m.boxW + TEST.box.h / m.boxH) / 2);
  // cross device position x = (c − P/2)·k + P/2 + d ; want a·x' + b = c given a·x + b = measured
  const dx = cur.offset_x_mm + (TEST.cross - m.left) / ax - (TEST.cross - pageW / 2) * (k2 - k);
  const dy = cur.offset_y_mm + (TEST.cross - m.top) / ay - (TEST.cross - pageH / 2) * (k2 - k);
  const aspectOff = Math.abs(ax - ay) > 0.01; // >1 % difference → driver is stretching (fit-to-page / borderless)
  return { scale_correction: +k2.toFixed(4), offset_x_mm: +dx.toFixed(2), offset_y_mm: +dy.toFixed(2), aspectOff };
}
