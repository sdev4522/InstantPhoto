// Auto-fix v2: pure, deterministic, testable (scripts/autofix-eval.ts tunes it on degraded samples).
// Pipeline (all on a small downscale of the passport crop, face-weighted):
//  1. White balance from bright near-neutral pixels (walls, shirt, eye whites), gray-world fallback.
//  2. Levels: robust black/white points (0.5 / 99.5 percentile) with a stretch cap.
//  3. Midtone lift so the FACE lands at a passport-friendly brightness without clipping highlights.
//  4. Mild saturation correction (washed-out phone shots / over-saturated LED light).

export interface Tone {
  /** Per-channel multiply + add (0…1 space), applied first. */
  mul: [number, number, number];
  add: [number, number, number];
  /** Midtone curve: >0 lifts (toward x^(1/2.2)), <0 deepens (toward x^2.2). Range −0.85…0.85. */
  lift: number;
  sat: number;
}

export const IDENTITY: Tone = { mul: [1, 1, 1], add: [0, 0, 0], lift: 0, sat: 1 };

// Tuned with scripts/autofix-eval.ts (576 synthetic scenes × degradations).
export const P = { WB_DEADZONE: 0.11, WB_MAX: 0.27, WB_STRENGTH: 0.9, LO_DEADZONE: 0.12, HI_MIN: 0.62, HI_TARGET: 0.9, K_MAX: 1.8, FACE_LOW: 0.3, FACE_LOW_DIM: 0.5, DIM_K: 1.2, FACE_HIGH: 0.8, LIFT_GAIN: 1 };
const { WB_DEADZONE, WB_MAX, WB_STRENGTH, LO_DEADZONE, HI_MIN, HI_TARGET, K_MAX, FACE_LOW, FACE_LOW_DIM, DIM_K, FACE_HIGH, LIFT_GAIN } = P;
const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function percentile(sorted: Float32Array, p: number) {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))];
}

/** px: RGBA 0…255. face (optional) in px coords of this buffer. */
export function analyze(px: Uint8Array | Float32Array | number[], w: number, h: number, face?: { x: number; y: number; w: number; h: number } | null): Tone {
  const n = w * h;
  const L = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = px[i * 4] / 255, g = px[i * 4 + 1] / 255, b = px[i * 4 + 2] / 255;
    L[i] = lum(r, g, b);
  }

  // Face (+ neck) box: skin must never be used as a neutral reference.
  const fb = face ?? { x: w * 0.3, y: h * 0.2, w: w * 0.4, h: h * 0.45 };
  const inFace = (x: number, y: number) => x > fb.x - fb.w * 0.15 && x < fb.x + fb.w * 1.15 && y > fb.y - fb.h * 0.1 && y < fb.y + fb.h * 1.45;

  // 1. White balance — among the brightest non-face, unclipped pixels take the most neutral half.
  const sortedL = Float32Array.from(L).sort();
  const bright = percentile(sortedL, 0.75);
  const cand: { r: number; g: number; b: number; c: number }[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (L[i] < bright || L[i] > 0.985 || inFace(x, y)) continue;
    const r = px[i * 4] / 255, g = px[i * 4 + 1] / 255, b = px[i * 4 + 2] / 255;
    const mean = (r + g + b) / 3;
    cand.push({ r, g, b, c: Math.max(Math.abs(r - mean), Math.abs(g - mean), Math.abs(b - mean)) / Math.max(mean, 1e-3) });
  }
  cand.sort((p1, p2) => p1.c - p2.c);
  const half = cand.slice(0, Math.max(1, Math.floor(cand.length / 2)));
  let mul: [number, number, number] = [1, 1, 1];
  if (cand.length >= n * 0.03) {
    const ref = [0, 0, 0];
    for (const q of half) { ref[0] += q.r; ref[1] += q.g; ref[2] += q.b; }
    ref.forEach((_, j) => (ref[j] /= half.length));
    const refL = (ref[0] + ref[1] + ref[2]) / 3;
    const cast = Math.max(...ref.map((c) => Math.abs(c - refL))) / Math.max(refL, 1e-3);
    // Small cast = already fine; huge cast = coloured wall (blue/green backdrop), not a light cast.
    if (cast > WB_DEADZONE && cast < WB_MAX) mul = ref.map((c) => clamp(1 + (refL / Math.max(c, 1e-3) - 1) * WB_STRENGTH, 0.75, 1.35)) as [number, number, number];
  }

  // 2. Levels — only when the scene is genuinely compressed (haze) or dim (no bright tones at all).
  const L2 = new Float32Array(n);
  for (let i = 0; i < n; i++) L2[i] = lum((px[i * 4] / 255) * mul[0], (px[i * 4 + 1] / 255) * mul[1], (px[i * 4 + 2] / 255) * mul[2]);
  const s2 = Float32Array.from(L2).sort();
  const p_lo = percentile(s2, 0.01), p_hi = percentile(s2, 0.99);
  const lo = p_lo > LO_DEADZONE ? Math.min(p_lo - 0.03, 0.3) : 0;
  const hiT = p_hi < HI_MIN ? HI_TARGET : Math.max(p_hi, 0.0001);
  // Map lo → 0 and p_hi → hiT (keeps highlights where they were unless the scene is dim).
  const k = clamp(hiT / Math.max(p_hi - lo, 0.05), 1, K_MAX);
  const a = -lo * k;
  const fmul = mul.map((m) => m * k) as [number, number, number];
  const add: [number, number, number] = [a, a, a];

  // 3. Face exposure → midtone lift.
  let fs = 0, fc = 0;
  const fx0 = Math.max(0, Math.floor(fb.x + fb.w * 0.2)), fx1 = Math.min(w, Math.ceil(fb.x + fb.w * 0.8));
  const fy0 = Math.max(0, Math.floor(fb.y + fb.h * 0.25)), fy1 = Math.min(h, Math.ceil(fb.y + fb.h * 0.85));
  for (let y = fy0; y < fy1; y++) for (let x = fx0; x < fx1; x++) { fs += clamp(L2[y * w + x] * k + a, 0, 1); fc++; }
  const m = fc ? fs / fc : 0.5;
  let lift = 0;
  // Only clearly under/over-exposed faces move, and only part-way: dark skin stays dark skin.
  // Dim scene (levels had to boost) = proven underexposure → aim higher. Well-lit scene → only rescue very dark faces.
  const low = p_hi < HI_MIN || k > DIM_K && lo === 0 ? FACE_LOW_DIM : FACE_LOW;
  if (m < low) lift = ((low - m) * LIFT_GAIN) / Math.max(Math.pow(m, 1 / 2.2) - m, 1e-3);
  else if (m > FACE_HIGH) lift = -((m - FACE_HIGH) * LIFT_GAIN) / Math.max(m - Math.pow(m, 2.2), 1e-3);
  lift = clamp(lift, -0.85, 0.85);

  // 4. Saturation: estimate mean chroma after WB; aim for natural skin (~0.18).
  let ch = 0;
  for (let i = 0; i < n; i += 3) {
    const r = px[i * 4] * fmul[0], g = px[i * 4 + 1] * fmul[1], b = px[i * 4 + 2] * fmul[2];
    ch += (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  }
  ch /= Math.ceil(n / 3);
  const sat = ch < 0.06 ? 1.1 : ch > 0.4 ? 0.92 : 1;

  return { mul: fmul, add, lift, sat };
}

/** Reference implementation of exactly what the Skia filter does (used by eval + tests). */
export function applyTonePx(r: number, g: number, b: number, t: Tone, brightness = 0, contrast = 1): [number, number, number] {
  let c = [r * t.mul[0] + t.add[0], g * t.mul[1] + t.add[1], b * t.mul[2] + t.add[2]].map((v) => clamp(v, 0, 1));
  const l = lum(c[0], c[1], c[2]);
  c = c.map((v) => clamp(l + (v - l) * t.sat, 0, 1));
  c = c.map((v) => (t.lift >= 0 ? t.lift * Math.pow(v, 1 / 2.2) + (1 - t.lift) * v : -t.lift * Math.pow(v, 2.2) + (1 + t.lift) * v));
  const off = 0.5 * (1 - contrast) + brightness;
  return c.map((v) => clamp(v * contrast + off, 0, 1)) as [number, number, number];
}
