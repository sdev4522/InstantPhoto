// Run: npx tsx scripts/autofix-eval.ts
// Synthetic passport scenes × real-world degradations → error vs clean, before/after auto-fix.
import { analyze, applyTonePx, IDENTITY } from '../src/lib/autofix';

const W = 48, H = 62;
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

const SKIN = { fair: [228, 180, 150], wheat: [200, 145, 110], brown: [158, 108, 78], dark: [112, 74, 54] } as const;
const BG = { wall: [236, 234, 228], blue: [120, 160, 210], grey: [170, 170, 172], cream: [225, 214, 190] } as const;
const SHIRT = { white: [235, 235, 235], navy: [30, 40, 80], red: [170, 40, 50], black: [25, 25, 28] } as const;

function scene(skin: number[], bg: number[], shirt: number[]) {
  const px = new Float32Array(W * H * 4);
  const face = { x: W * 0.3, y: H * 0.2, w: W * 0.4, h: H * 0.42 };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (x - W / 2) / (W * 0.2), dy = (y - H * 0.41) / (H * 0.24);
    const hx = (x - W / 2) / (W * 0.23), hy = (y - H * 0.33) / (H * 0.24);
    let c: number[] = bg;
    if (y > H * 0.72) c = shirt;
    else if (y > H * 0.6 && Math.abs(x - W / 2) < W * 0.09) c = skin; // neck
    if (hx * hx + hy * hy < 1 && y < H * 0.36) c = [30, 24, 22]; // hair
    if (dx * dx + dy * dy < 1) {
      const shade = 0.88 + 0.12 * (1 - Math.abs(dx)); // simple 3D falloff
      c = skin.map((v) => v * shade);
    }
    const i = (y * W + x) * 4;
    px[i] = c[0] / 255; px[i + 1] = c[1] / 255; px[i + 2] = c[2] / 255; px[i + 3] = 1;
  }
  return { px, face };
}

type Deg = (r: number, g: number, b: number) => number[];
const DEG: Record<string, Deg> = {
  dark: (r, g, b) => [r, g, b].map((v) => Math.pow(v, 1.6) * 0.75),
  veryDark: (r, g, b) => [r, g, b].map((v) => Math.pow(v, 2.1) * 0.6),
  bright: (r, g, b) => [r, g, b].map((v) => Math.min(1, Math.pow(v, 0.7) * 1.08)),
  tungsten: (r, g, b) => [r * 1.12, g * 0.97, b * 0.72],
  tubelight: (r, g, b) => [r * 0.92, g * 1.06, b * 0.98],
  cool: (r, g, b) => [r * 0.85, g * 0.96, b * 1.15],
  haze: (r, g, b) => [r, g, b].map((v) => v * 0.68 + 0.2),
  darkTungsten: (r, g, b) => [r * 1.1, g * 0.95, b * 0.7].map((v) => Math.pow(v, 1.5) * 0.8),
  ok: (r, g, b) => [r, g, b],
};

const to8 = (px: Float32Array) => Uint8Array.from(px, (v, i) => (i % 4 === 3 ? 255 : Math.round(Math.max(0, Math.min(1, v)) * 255)));

function err(a: Float32Array, b: Float32Array, face: { x: number; y: number; w: number; h: number }) {
  let all = 0, f = 0, fn = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const d = (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3;
    all += d;
    if (x > face.x && x < face.x + face.w && y > face.y && y < face.y + face.h) { f += d; fn++; }
  }
  return { all: (all / (W * H)) * 255, face: (f / fn) * 255 };
}

const rows: { deg: string; before: number; after: number }[] = [];
let worst = { v: 0, k: '' };
for (const [sk, skin] of Object.entries(SKIN)) for (const [bk, bg] of Object.entries(BG)) for (const [shk, shirt] of Object.entries(SHIRT)) {
  const { px: clean, face } = scene([...skin], [...bg], [...shirt]);
  for (const [dk, deg] of Object.entries(DEG)) {
    const bad = new Float32Array(clean.length);
    for (let i = 0; i < clean.length; i += 4) {
      const [r, g, b] = deg(clean[i], clean[i + 1], clean[i + 2]);
      const n = (rnd() - 0.5) * 0.03; // sensor noise
      bad[i] = Math.min(1, Math.max(0, r + n)); bad[i + 1] = Math.min(1, Math.max(0, g + n)); bad[i + 2] = Math.min(1, Math.max(0, b + n)); bad[i + 3] = 1;
    }
    const tone = analyze(to8(bad), W, H, face);
    const fixed = new Float32Array(clean.length);
    for (let i = 0; i < clean.length; i += 4) {
      const [r, g, b] = applyTonePx(bad[i], bad[i + 1], bad[i + 2], tone);
      fixed[i] = r; fixed[i + 1] = g; fixed[i + 2] = b;
    }
    const e0 = err(bad, clean, face), e1 = err(fixed, clean, face);
    rows.push({ deg: dk, before: e0.face, after: e1.face });
    if (e1.face > worst.v) worst = { v: e1.face, k: `${sk}/${bk}/${shk}/${dk}` };
  }
}
void IDENTITY;
const by: Record<string, { b: number; a: number; n: number; better: number }> = {};
for (const r of rows) {
  const o = (by[r.deg] ??= { b: 0, a: 0, n: 0, better: 0 });
  o.b += r.before; o.a += r.after; o.n++; if (r.after <= r.before + 0.5) o.better++;
}
console.log('degradation   face err before → after (0-255, lower=better)   not-worse%');
let tb = 0, ta = 0;
for (const [k, o] of Object.entries(by)) {
  tb += o.b; ta += o.a;
  console.log(`${k.padEnd(13)} ${(o.b / o.n).toFixed(1).padStart(6)} → ${(o.a / o.n).toFixed(1).padStart(6)}      ${((o.better / o.n) * 100).toFixed(0)}%`);
}
console.log(`OVERALL       ${(tb / rows.length).toFixed(1).padStart(6)} → ${(ta / rows.length).toFixed(1).padStart(6)}   cases=${rows.length}`);
console.log('worst case:', worst.k, worst.v.toFixed(1));
