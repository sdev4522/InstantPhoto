// Portrait retouch + grading, one SkSL pass shared by preview and 300 DPI print.
// Pure module (no Skia import) so scripts/retouch-preview.mjs can render it with CanvasKit in Node.
//
// Order (what pro retouchers do, condensed):
//  1. Skin mask = YCbCr skin chroma × soft face ellipse (eyes, brows, lips, hair, clothes stay untouched)
//  2. Edge-preserving (bilateral) smoothing on skin; a share of fine texture is added back → no plastic look
//  3. Blemish pass: small spots darker than their neighbourhood are pulled to the local average;
//     big dark features (brows, nostrils) are protected by an upper difference limit
//  4. Detail sharpening only OFF skin (eyes, brows, hair edges)
//  5. Auto-fix tone (WB/levels/saturation/midtone lift from lib/autofix.ts)
//  6. Look grading: highlight-safe brightening, shadow lift, gentle S-curve, warmth, vibrance (skin-protected)
//  7. Manual brightness / contrast sliders
import type { Tone } from './autofix';

export type LookId = 'natural' | 'bright' | 'studio' | 'off';

export interface Look { smooth: number; exposure: number; shadows: number; curve: number; warmth: number; vibrance: number; sharpen: number }

// Defaults tuned to "halka sa bright" while staying passport-natural (no heavy grading / plastic skin).
export const LOOKS: Record<LookId, Look> = {
  natural: { smooth: 0.25, exposure: 0.1, shadows: 0.3, curve: 0.06, warmth: 0.08, vibrance: 0.05, sharpen: 0.25 },
  bright: { smooth: 0.35, exposure: 0.2, shadows: 0.45, curve: 0.1, warmth: 0.12, vibrance: 0.1, sharpen: 0.3 },
  studio: { smooth: 0.45, exposure: 0.14, shadows: 0.35, curve: 0.2, warmth: 0.05, vibrance: 0.14, sharpen: 0.45 },
  off: { smooth: 0, exposure: 0, shadows: 0, curve: 0, warmth: 0, vibrance: 0, sharpen: 0 },
};
/** Passport-safe ceiling for skin smoothing (rejection risk above this). */
export const MAX_SMOOTH = 0.75;

export const RETOUCH_SKSL = `
uniform shader image;
uniform float4 face;      // ellipse centre x,y and radii rx,ry (dest px)
uniform float radius;     // smoothing radius (dest px)
uniform float fine;       // fine-detail radius (dest px)
uniform float texture;    // share of fine skin texture kept (0.6–1)
uniform float smoothAmt;
uniform float sharpenAmt;
uniform float3 tMul;
uniform float3 tAdd;
uniform float tLift;
uniform float tSat;
uniform float exposure;
uniform float shadows;
uniform float curve;
uniform float warmth;
uniform float vibrance;
uniform float bright;
uniform float contr;

float luma(float3 c) { return dot(c, float3(0.2126, 0.7152, 0.0722)); }

float3 unp(half4 c) { return c.a > 0.004 ? float3(c.rgb) / float(c.a) : float3(0.0); }

float skinLike(float3 c) {
  float y = luma(c);
  float cb = (c.b - y) * 0.564 + 0.5;
  float cr = (c.r - y) * 0.713 + 0.5;
  float m = smoothstep(0.27, 0.31, cb) * (1.0 - smoothstep(0.49, 0.53, cb))
          * smoothstep(0.51, 0.545, cr) * (1.0 - smoothstep(0.675, 0.71, cr));
  return m * smoothstep(0.08, 0.16, y);   // not in deep shadow/hair
}

half4 main(float2 p) {
  half4 c0 = image.eval(p);
  float a = float(c0.a);
  if (a < 0.004) return c0;
  float3 c = unp(c0);
  float l0 = luma(c);

  // 1. mask
  float2 q = (p - face.xy) / face.zw;
  float region = 1.0 - smoothstep(0.8, 1.15, length(q));
  float mask = skinLike(c) * region;

  // 2-4. Frequency separation: fine detail (pores, hair, lashes) = c - near, always kept.
  //      Only the low/mid band is smoothed. Local variance protects eyes, brows, lips, moustache.
  float3 nsum = c; float nw = 1.0;
  for (int k = 0; k < 8; k++) {
    float ang = float(k) * 0.785398;
    half4 n4 = image.eval(p + float2(cos(ang), sin(ang)) * fine);
    if (n4.a > 0.5) { nsum += unp(n4); nw += 1.0; }
  }
  float3 near = nsum / nw;
  float3 detail = c - near;

  float3 bsum = near; float bw = 1.0;
  float3 asum = near; float aw = 1.0;
  float m1 = 0.0; float m2 = 0.0; float mn = 0.0;
  for (int ring = 1; ring <= 3; ring++) {
    float rr = radius * float(ring) / 3.0;
    float sw = exp(-float(ring * ring) / 4.5);
    for (int k = 0; k < 8; k++) {
      float ang = (float(k) + 0.5 * float(ring)) * 0.785398;
      half4 s4 = image.eval(p + float2(cos(ang), sin(ang)) * rr);
      if (s4.a < 0.5) continue;
      float3 s = unp(s4);
      float ls = luma(s);
      float d = ls - luma(near);
      float rw = exp(-(d * d) / 0.0072);        // range sigma ~0.06: real edges stay
      float cw = skinLike(s);
      bsum += s * sw * rw * cw; bw += sw * rw * cw;
      asum += s * sw * cw; aw += sw * cw;
      if (ring == 1) { m1 += ls; m2 += ls * ls; mn += 1.0; }
    }
  }
  float3 bil = bsum / bw;
  float3 avg = asum / aw;
  float mu = m1 / max(mn, 1.0);
  float var = m2 / max(mn, 1.0) - mu * mu;
  float protect = 1.0 - smoothstep(0.0015, 0.006, var);   // eyes/lips/brows have high local variance
  float m = mask * protect;

  float3 o = mix(c, bil + detail * texture, clamp(smoothAmt * m, 0.0, 1.0));
  float spot = luma(avg) - luma(near);                     // small darker blob vs surroundings
  float blem = smoothstep(0.012, 0.045, spot) * (1.0 - smoothstep(0.09, 0.14, spot));
  float protectB = 1.0 - smoothstep(0.005, 0.014, var);   // spots are low-variance vs eyes/lips/moustache
  o = mix(o, avg + detail * 0.25, clamp(blem * mask * protectB * smoothAmt * 1.8, 0.0, 1.0));
  o += clamp(detail, -0.06, 0.06) * sharpenAmt * (1.0 - mask) * 1.4;
  o = clamp(o, 0.0, 1.0);

  // 5. auto-fix tone (mirrors autofix.applyTonePx)
  o = clamp(o * tMul + tAdd, 0.0, 1.0);
  float l1 = luma(o);
  o = clamp(l1 + (o - l1) * tSat, 0.0, 1.0);
  o = tLift >= 0.0 ? mix(o, pow(o, float3(0.4545)), tLift) : mix(o, pow(o, float3(2.2)), -tLift);

  // 6. look grading
  o = o * (1.0 + exposure) / (1.0 + exposure * o);              // brighten, never clips highlights
  float l2 = luma(o);
  o += shadows * 0.12 * (1.0 - smoothstep(0.0, 0.55, l2));      // open up shadows under eyes/chin
  o = mix(o, o * o * (3.0 - 2.0 * o), curve);                  // gentle S-curve
  o += float3(warmth * 0.03, warmth * 0.008, -warmth * 0.03);
  float l3 = luma(o);
  float sat = max(o.r, max(o.g, o.b)) - min(o.r, min(o.g, o.b));
  float vib = vibrance * (1.0 - sat) * (1.0 - 0.6 * mask);       // skin gets less
  o = l3 + (o - l3) * (1.0 + vib);

  // 7. manual sliders
  o = o * contr + (0.5 * (1.0 - contr) + bright);
  o = clamp(o, 0.0, 1.0);
  return half4(half3(o * a), half(a));
}
`;

export interface RetouchInput {
  face: { x: number; y: number; w: number; h: number } | null; // in DEST px
  destW: number;
  destH: number;
  look: Look;
  smooth: number; // overrides look.smooth (slider)
  tone: Tone;
  brightness: number;
  contrast: number;
}

/** Flat uniform array in declaration order. */
export function retouchUniforms(r: RetouchInput): number[] {
  const f = r.face ?? { x: r.destW * 0.25, y: r.destH * 0.2, w: r.destW * 0.5, h: r.destH * 0.45 };
  const cx = f.x + f.w / 2, cy = f.y + f.h * 0.55;            // include lower face/chin
  const rx = f.w * 0.62, ry = f.h * 0.78;                     // cheeks, forehead, chin
  const radius = Math.max(2, f.w * 0.06);
  const L = r.look, t = r.tone;
  return [
    cx, cy, rx, ry,
    radius, Math.max(0.6, f.w * 0.012), 0.85,
    Math.min(MAX_SMOOTH, r.smooth),
    L.sharpen,
    ...t.mul, ...t.add, t.lift, t.sat,
    L.exposure, L.shadows, L.curve, L.warmth, L.vibrance,
    r.brightness, r.contrast,
  ];
}
