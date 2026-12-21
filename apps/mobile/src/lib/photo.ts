// Per-customer photo pipeline: normalise → face → cut-out → auto light. All on-device.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { File, Paths } from 'expo-file-system';
import TurantVision from '../../modules/turant-vision';

import type { SkImage } from '@shopify/react-native-skia';

import { analyze, faceQuality, IDENTITY, type FaceQuality, type Tone } from './autofix';
import { loadImage, sampleCrop } from './render';
import { AUTO_CROP, cropForFace } from './sheet';
import { getState, setSession, type Session } from './store';

export const visionAvailable = !!TurantVision;

export type PhotoHint = 'ok' | 'noFace' | 'tooClose' | 'tooFar' | 'lowLight' | 'manyFaces' | 'shine' | 'blurry' | 'smallPhoto';

/** Bake EXIF rotation and cap size (keeps 2 GB phones happy; 1600 px tall is > 900 px needed for 45 mm @ 300 DPI). */
async function normalise(uri: string) {
  const ctx = ImageManipulator.manipulate(uri);
  ctx.resize({ height: 2400 }); // plenty for 45 mm @ 300 DPI (531 px) even with zoom
  const ref = await ctx.renderAsync();
  const out = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 1 }); // near-lossless, no double-compression artefacts
  return out;
}

export async function preparePhoto(rawUri: string): Promise<{ hints: PhotoHint[]; bgOk: boolean }> {
  const n = await normalise(rawUri);
  const hints: PhotoHint[] = [];
  let face: Session['face'] = null;
  let fgUri: string | null = null;

  if (TurantVision) {
    try {
      const r = await TurantVision.detectFaces(n.uri);
      // Biggest face is the customer; a second clearly-visible face is a problem for an ID photo.
      const faces = [...r.faces].sort((a, b) => b.w * b.h - a.w * a.h);
      face = faces[0] ?? null;
      if (faces[1] && faces[1].w > (face?.w ?? 0) * 0.5) hints.push('manyFaces');
      if (!face) hints.push('noFace');
      else {
        const share = face.h / n.height;
        if (share > 0.55) hints.push('tooClose');
        else if (share < 0.12) hints.push('tooFar');
      }
    } catch { hints.push('noFace'); }
    try { fgUri = await TurantVision.removeBackground(n.uri); } catch { fgUri = null; }
  }

  const img = await loadImage(n.uri);
  const crop = cropForFace(n.width, n.height, face);
  const { tone } = autoTone(img, crop, face);
  const q = face ? measureFace(img, face) : null;
  // Spec §8 quality gates: honest warnings, enhancement can't fix these.
  if (q) {
    if (q.clipLo > 0.05 || q.L < 25) hints.push('lowLight');
    if (q.clipHi > 0.02) hints.push('shine');
    if (q.sharp < 40) hints.push('blurry'); // calibrated: sharp faces 290–1700, Gaussian σ8 blur 9–230
  }
  if (crop.w < 500) hints.push('smallPhoto'); // 35 mm @ 300 DPI needs 413 px; below ~500 the print goes soft

  const { defaults, prefs } = getState();
  setSession({
    srcUri: n.uri, srcW: n.width, srcH: n.height, face, fgUri,
    bg: fgUri ? defaults.bg : 'normal',
    crop: AUTO_CROP, adj: { light: 0, skin: -1, color: 0 },
    look: prefs.look,
    stats: q ? { L: q.L, side: q.side } : null,
    tone: prefs.autoFix ? tone : IDENTITY,
  });
  return { hints: hints.length ? hints : ['ok'], bgOk: !!fgUri };
}

/** Analyse the passport crop (face-weighted) → tone correction. See lib/autofix.ts + scripts/autofix-eval.ts. */
/** Face-box sample at a size where pores/edges still exist (blur check needs real detail). */
export function measureFace(img: SkImage, face: NonNullable<Session['face']>): FaceQuality | null {
  const W = 120, H = 150;
  const s = sampleCrop(img, face, W, H);
  return s ? faceQuality(s.px, W, H) : null;
}

export function autoTone(img: SkImage, crop: { x: number; y: number; w: number; h: number }, face: Session['face']): { tone: Tone; faceLum: number } {
  const s = sampleCrop(img, crop);
  if (!s) return { tone: IDENTITY, faceLum: 0.5 };
  const f = face && { x: ((face.x - crop.x) / crop.w) * s.W, y: ((face.y - crop.y) / crop.h) * s.H, w: (face.w / crop.w) * s.W, h: (face.h / crop.h) * s.H };
  const box = f ?? { x: s.W * 0.3, y: s.H * 0.25, w: s.W * 0.4, h: s.H * 0.4 };
  let sum = 0, cnt = 0;
  for (let y = Math.max(0, Math.floor(box.y)); y < Math.min(s.H, box.y + box.h); y++)
    for (let x = Math.max(0, Math.floor(box.x)); x < Math.min(s.W, box.x + box.w); x++) {
      const i = (y * s.W + x) * 4;
      sum += (0.2126 * s.px[i] + 0.7152 * s.px[i + 1] + 0.0722 * s.px[i + 2]) / 255; cnt++;
    }
  return { tone: analyze(s.px, s.W, s.H, f), faceLum: cnt ? sum / cnt : 0.5 };
}

/** Privacy promise: wipe customer image files after printing. */
export function wipeFiles(uris: (string | null | undefined)[]) {
  for (const u of uris) {
    if (!u) continue;
    try { const f = new File(u); if (f.exists) f.delete(); } catch { /* already gone */ }
  }
}

export async function writePng(base64: string, name: string) {
  const f = new File(Paths.cache, name);
  if (f.exists) f.delete();
  f.create();
  await f.write(base64, { encoding: 'base64' });
  return f.uri;
}
