// Per-customer photo pipeline: normalise → face → cut-out → auto light. All on-device.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { File, Paths } from 'expo-file-system';
import TurantVision from '../../modules/turant-vision';

import { autoBrightness, loadImage, luminance } from './render';
import { cropForFace } from './sheet';
import { getState, setSession, type Session } from './store';

export const visionAvailable = !!TurantVision;

export type PhotoHint = 'ok' | 'noFace' | 'tooClose' | 'tooFar' | 'lowLight';

/** Bake EXIF rotation and cap size (keeps 2 GB phones happy; 1600 px tall is > 900 px needed for 45 mm @ 300 DPI). */
async function normalise(uri: string) {
  const ctx = ImageManipulator.manipulate(uri);
  ctx.resize({ height: 1800 });
  const ref = await ctx.renderAsync();
  const out = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.95 });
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
      face = r.faces[0] ?? null;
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
  const lum = luminance(img, crop);
  if (lum < 0.3) hints.push('lowLight');

  const bg = getState().defaults.bg;
  setSession({
    srcUri: n.uri, srcW: n.width, srcH: n.height, face, fgUri,
    bg: fgUri ? bg : 'normal',
    brightness: autoBrightness(lum), contrast: 1.08, zoom: 1,
  });
  return { hints: hints.length ? hints : ['ok'], bgOk: !!fgUri };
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
