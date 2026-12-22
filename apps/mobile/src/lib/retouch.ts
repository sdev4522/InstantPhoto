// Portrait enhancement per photo-enhancement-architecture.md. One SkSL pass, same for preview and export.
// Pure module (no Skia import) so scripts/retouch-preview.ts can render it with CanvasKit in Node.
//
// Shader stages (spec section numbers):
//  §7  Frequency separation on skin: low band smoothed (bilateral), high band (pores, moles, beard) kept ≥85%;
//      small spots blended ≤60% toward the low band. Local variance protects eyes/brows/lips/moustache.
//  §3  White balance / levels / saturation from autofix (damped, dead-zone)
//  §4a Face lighting in CIELAB L*: L' = L + lift·(1−L/100)²/(1−Lm/100)²·faceMask — chromaticity kept (no "fairness")
//  §4b Side-shadow equalisation + under-eye lift (geometric regions from the face box, capped)
//  §5  Highlight roll-off for shine on forehead/nose
//  §6  Vibrance (half on skin) + Rang (cool↔warm, small gain)
//  §8  Unsharp mask: EXPORT ONLY, more off-skin than on skin, with a noise threshold
import type { Tone } from './autofix';

export type LookId = 'normal' | 'studio' | 'bright';

export interface Look {
  lightMul: number; // × band lift (Section 1 table)
  lightAdd: number; // + L* (print comes out darker than screen)
  side: number; // 0…1 side-shadow equalisation
  underEye: number; // 0…1 (max +6 L*)
  roll: number; // highlight roll-off 0…1
  skin: number; // "Saaf skin" default 0…1
  vibrance: number;
  sharpen: number; // export amount 0…1
  autoTone: boolean; // apply WB/levels
}

export const LOOKS: Record<LookId, Look> = {
  normal: { lightMul: 0, lightAdd: 0, side: 0, underEye: 0, roll: 0, skin: 0, vibrance: 0, sharpen: 0, autoTone: false },
  studio: { lightMul: 0.8, lightAdd: 2, side: 1, underEye: 0.5, roll: 0.5, skin: 0.35, vibrance: 0.05, sharpen: 0.55, autoTone: true },
  bright: { lightMul: 1.2, lightAdd: 4, side: 1, underEye: 0.7, roll: 0.6, skin: 0.35, vibrance: 0.06, sharpen: 0.55, autoTone: true },
};

export const CAP_LIFT = 18; // L* — never more, whatever the sliders say

/** Section 1 band table: face median L* → auto lift (L* points), interpolated so there are no jumps. */
export function bandLift(L: number) {
  const pts: [number, number][] = [[25, 16], [35, 15], [42, 11], [50, 9], [57, 5], [65, 3], [72, 0.5], [78, 0], [100, 0]];
  if (L <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (L <= pts[i][0]) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      return y0 + ((L - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return 0;
}

export interface FaceStats { L: number; side: number /* image-left minus image-right, L* */ }

/** Operator sliders (Section 7): Roshni, Saaf skin, Rang. skin −1 = preset default. */
export interface Adjust { light: number; skin: number; color: number }
export const ADJ_DEFAULT: Adjust = { light: 0, skin: -1, color: 0 };

export function resolve(lookId: LookId, adj: Adjust, stats: FaceStats | null) {
  const look = LOOKS[lookId];
  const L = stats?.L ?? 60;
  const raw = lookId === 'normal' ? adj.light * 6 : bandLift(L) * look.lightMul + look.lightAdd + adj.light * 6;
  const lift = Math.max(-6, Math.min(CAP_LIFT, raw));
  // Dark half gets half the gap when the gap is > 6 L*, capped at 8.
  const gap = stats?.side ?? 0;
  const side = Math.abs(gap) > 6 ? -Math.sign(gap) * Math.min(8, Math.abs(gap) / 2) * look.side : 0;
  return { look, lift, side, skin: adj.skin < 0 ? look.skin : adj.skin, color: adj.color, faceL: L };
}

export const RETOUCH_SKSL = `
uniform shader image;
uniform float4 face;      // ellipse centre x,y and radii rx,ry (dest px)
uniform float radius;     // low-frequency radius (dest px)
uniform float fine;       // high-frequency split radius (dest px)
uniform float skinAmt;    // 0..1 tone even-out
uniform float sharpenAmt; // export only
uniform float3 tMul;
uniform float3 tAdd;
uniform float tSat;
uniform float lift;       // L* points added to the face median
uniform float faceNorm;   // 1/(1-Lm/100)^2 so the median moves by exactly 'lift'
uniform float side;       // signed L*: + lifts the image-left half, - the right
uniform float underEye;   // 0..1 -> up to +6 L*
uniform float roll;       // highlight roll-off
uniform float vibrance;
uniform float warmth;     // -1..1

float luma(float3 c) { return dot(c, float3(0.2126, 0.7152, 0.0722)); }
float3 unp(half4 c) { return c.a > 0.004 ? float3(c.rgb) / float(c.a) : float3(0.0); }
float3 toLin(float3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, float3(2.4)), step(0.04045, c)); }
float3 toSrgb(float3 c) { return mix(c * 12.92, 1.055 * pow(c, float3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float yToL(float y) { return y > 0.008856 ? 116.0 * pow(y, 1.0 / 3.0) - 16.0 : 903.3 * y; }
float lToY(float l) { return l > 8.0 ? pow((l + 16.0) / 116.0, 3.0) : l / 903.3; }

float skinLike(float3 c) {
  float y = luma(c);
  float cb = (c.b - y) * 0.564 + 0.5;
  float cr = (c.r - y) * 0.713 + 0.5;
  float m = smoothstep(0.27, 0.31, cb) * (1.0 - smoothstep(0.49, 0.53, cb))
          * smoothstep(0.51, 0.545, cr) * (1.0 - smoothstep(0.675, 0.71, cr));
  return m * smoothstep(0.06, 0.14, y);
}

half4 main(float2 p) {
  half4 c0 = image.eval(p);
  float a = float(c0.a);
  if (a < 0.004) return c0;
  float3 c = unp(c0);

  float2 q = (p - face.xy) / face.zw;
  float d = length(q);
  float region = 1.0 - smoothstep(0.8, 1.15, d);
  float skin = skinLike(c);
  float mask = skin * region;

  // §7 frequency separation: high band = c - near (always kept, >=85%)
  float3 nsum = c; float nw = 1.0;
  for (int k = 0; k < 8; k++) {
    float ang = float(k) * 0.785398;
    half4 n4 = image.eval(p + float2(cos(ang), sin(ang)) * fine);
    if (n4.a > 0.5) { nsum += unp(n4); nw += 1.0; }
  }
  float3 near = nsum / nw;
  float3 detail = c - near;

  // Ring samples: skin bilateral (low band), skin average (spot target), plain Gaussian (lighting base)
  float3 bsum = near; float bw = 1.0;
  float3 asum = near; float aw = 1.0;
  float3 gsum = near; float gw = 1.0;
  float skinSum = skin; float skinN = 1.0;
  float m1 = 0.0; float m2 = 0.0; float mn = 0.0;
  float ln = luma(near);
  for (int ring = 1; ring <= 3; ring++) {
    float rr = radius * float(ring) / 3.0;
    float sw = exp(-float(ring * ring) / 4.5);
    for (int k = 0; k < 8; k++) {
      float ang = (float(k) + 0.5 * float(ring)) * 0.785398;
      half4 s4 = image.eval(p + float2(cos(ang), sin(ang)) * rr);
      if (s4.a < 0.5) continue;
      float3 s = unp(s4);
      float ls = luma(s);
      float dl = ls - ln;
      float rw = exp(-(dl * dl) / 0.0072);
      float cw = skinLike(s);
      bsum += s * sw * rw * cw; bw += sw * rw * cw;
      asum += s * sw * cw; aw += sw * cw;
      gsum += s * sw; gw += sw;
      skinSum += cw; skinN += 1.0;
      if (ring <= 2) { m1 += ls; m2 += ls * ls; mn += 1.0; }
    }
  }
  float3 base = gsum / gw;
  float skinSoft = skinSum / skinN;      // smooth skin coverage: no per-pixel speckle in the lighting mask

  float3 o = c;
  if (skinAmt > 0.001 && mask > 0.01) {
    float3 bil = bsum / bw;
    float3 avg = asum / aw;
    float mu = m1 / max(mn, 1.0);
    float var = m2 / max(mn, 1.0) - mu * mu;
    float protect = 1.0 - smoothstep(0.0015, 0.006, var);
    float protectB = 1.0 - smoothstep(0.005, 0.014, var);
    float tex = 1.0 - 0.15 * skinAmt;
    o = mix(c, bil + detail * tex, clamp(skinAmt * mask * protect, 0.0, 1.0));
    float spot = luma(avg) - ln;
    float blem = smoothstep(0.012, 0.045, spot) * (1.0 - smoothstep(0.09, 0.14, spot));
    o = mix(o, avg + detail * tex, clamp(blem * mask * protectB * skinAmt * 1.5, 0.0, 0.6));
    o = clamp(o, 0.0, 1.0);
  }

  // §3 WB / levels / saturation (autofix)
  o = clamp(o * tMul + tAdd, 0.0, 1.0);
  float l1 = luma(o);
  o = clamp(l1 + (o - l1) * tSat, 0.0, 1.0);

  // §4 face lighting in L*, computed on the local base (dodge-style) and applied as one linear gain,
  //    so pores/stubble/lashes keep their contrast and hue/chroma stay put.
  float3 bt = clamp(clamp(base * tMul + tAdd, 0.0, 1.0), 0.0, 1.0);
  float Yb = max(dot(toLin(bt), float3(0.2126, 0.7152, 0.0722)), 1e-5);
  float Lb = yToL(Yb);
  // Lighting region reaches down over the neck so the face never looks like a brighter mask.
  float2 qn = float2(q.x, q.y > 0.0 ? q.y * 0.55 : q.y);
  float feather = 1.0 - smoothstep(0.8, 1.45, length(qn));
  // Non-skin pixels next to the face (wall, hair edge) must not catch the face's gain → no glow/halo.
  float lightMask = feather * (0.05 + 0.95 * skinSoft * (0.25 + 0.75 * smoothstep(0.0, 0.6, skin)));
  float sideLift = side >= 0.0 ? side * (1.0 - smoothstep(-0.6, 0.6, q.x)) : -side * smoothstep(-0.6, 0.6, q.x);
  float eyeBand = (1.0 - smoothstep(0.0, 0.14, abs(q.y + 0.12))) * (1.0 - smoothstep(0.25, 0.6, abs(q.x)));
  float dL = (lift + sideLift + underEye * 6.0 * eyeBand) * lightMask;
  float w = clamp(pow(1.0 - Lb / 100.0, 2.0) * faceNorm, 0.0, 1.6);
  float Lb2 = clamp(Lb + dL * w, 0.0, 100.0);
  float3 lin = toLin(o);
  // Gain capped: near dark backgrounds the base is dark and an uncapped ratio would blow up noise.
  lin *= clamp(lToY(Lb2) / Yb, 1.0 / 1.6, 1.6);
  // Brighter skin reads more saturated (looks orange/pink): give back a little chroma, tone stays the same.
  float desat = clamp((Lb2 - Lb) * 0.006, 0.0, 0.12);
  float Yl = dot(lin, float3(0.2126, 0.7152, 0.0722));
  lin = mix(lin, float3(Yl), desat);
  // §5 highlight roll-off: compress L* above 88 on low-saturation (shine) pixels
  float L2 = yToL(max(dot(lin, float3(0.2126, 0.7152, 0.0722)), 1e-5));
  float satp = max(o.r, max(o.g, o.b)) - min(o.r, min(o.g, o.b));
  float rollW = roll * smoothstep(86.0, 94.0, L2) * (1.0 - smoothstep(0.08, 0.25, satp)) * feather;
  float L3 = mix(L2, 88.0 + (L2 - 88.0) * 0.45, rollW);
  lin *= lToY(L3) / lToY(L2);
  o = clamp(toSrgb(clamp(lin, 0.0, 1.0)), 0.0, 1.0);

  // §6 vibrance (skin gets half) + Rang
  float l3 = luma(o);
  float sat = max(o.r, max(o.g, o.b)) - min(o.r, min(o.g, o.b));
  o = l3 + (o - l3) * (1.0 + vibrance * (1.0 - sat) * (1.0 - 0.5 * mask));
  o *= float3(1.0 + warmth * 0.05, 1.0 + warmth * 0.01, 1.0 - warmth * 0.05);

  // §8 export sharpening: threshold kills noise, skin gets 30%
  float3 dt = detail * smoothstep(0.008, 0.02, abs(luma(detail)));
  o += clamp(dt, -0.08, 0.08) * sharpenAmt * mix(1.0, 0.3, mask);

  o = clamp(o, 0.0, 1.0);
  return half4(half3(o * a), half(a));
}
`;

export interface RetouchInput {
  face: { x: number; y: number; w: number; h: number } | null; // DEST px
  destW: number;
  destH: number;
  look: LookId;
  adj: Adjust;
  stats: FaceStats | null;
  tone: Tone;
  exportMode: boolean;
}

/** Flat uniform array in declaration order. */
export function retouchUniforms(r: RetouchInput): number[] {
  const f = r.face ?? { x: r.destW * 0.25, y: r.destH * 0.2, w: r.destW * 0.5, h: r.destH * 0.45 };
  const R = resolve(r.look, r.adj, r.stats);
  const t = R.look.autoTone ? r.tone : { mul: [1, 1, 1], add: [0, 0, 0], sat: 1 };
  const faceNorm = 1 / Math.max(0.05, Math.pow(1 - R.faceL / 100, 2));
  return [
    f.x + f.w / 2, f.y + f.h * 0.55, f.w * 0.62, f.h * 0.78,
    Math.max(1.5, f.w * 0.025), // spec: 1.5–2.5% face width
    Math.max(0.6, f.w * 0.008),
    R.skin,
    r.exportMode ? R.look.sharpen : 0,
    ...t.mul, ...t.add, t.sat,
    R.lift, faceNorm, R.side, R.look.underEye, R.look.roll, R.look.vibrance, R.color,
  ];
}
