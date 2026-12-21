// One drawing path for preview and print: record a Skia Picture, show it in <Canvas> or rasterise at 300 DPI.
import { Skia, ClipOp, type SkCanvas, type SkImage, type SkPicture } from '@shopify/react-native-skia';

import { cropForFace, GAP, layoutSheet, mmToPx, PRESETS, type PaperId, type Slot } from './sheet';
import type { Bg, Session } from './store';

export const BG_COLORS: Record<Exclude<Bg, 'normal'>, string> = { white: '#FFFFFF', blue: '#4A90D9' };

export async function loadImage(uri: string): Promise<SkImage> {
  const data = await Skia.Data.fromURI(uri);
  const img = Skia.Image.MakeImageFromEncoded(data);
  if (!img) throw new Error('decode failed: ' + uri);
  return img;
}

export interface Photo {
  src: SkImage;
  fg: SkImage | null;
  crop: { x: number; y: number; w: number; h: number };
  bg: Bg;
  brightness: number;
  contrast: number;
}

export async function loadPhoto(s: Session): Promise<Photo> {
  if (!s.srcUri) throw new Error('no photo');
  const [src, fg] = await Promise.all([loadImage(s.srcUri), s.fgUri ? loadImage(s.fgUri).catch(() => null) : null]);
  return {
    src, fg,
    crop: cropForFace(src.width(), src.height(), s.face, 'passport_in', s.zoom),
    bg: s.bg, brightness: s.brightness, contrast: s.contrast,
  };
}

function colorFilter(brightness: number, contrast: number) {
  const c = contrast;
  const t = 0.5 * (1 - c) + brightness; // normalised offsets (0…1)
  return Skia.ColorFilter.MakeMatrix([c, 0, 0, 0, t, 0, c, 0, 0, t, 0, 0, c, 0, t, 0, 0, 0, 1, 0]);
}

/** Draw one passport photo into dest (canvas units). */
export function drawPhoto(canvas: SkCanvas, p: Photo, dest: { x: number; y: number; w: number; h: number }) {
  const rect = Skia.XYWHRect(dest.x, dest.y, dest.w, dest.h);
  const srcRect = Skia.XYWHRect(p.crop.x, p.crop.y, p.crop.w, p.crop.h);
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setColorFilter(colorFilter(p.brightness, p.contrast));
  canvas.save();
  canvas.clipRect(rect, ClipOp.Intersect, true);
  if (p.bg !== 'normal' && p.fg) {
    const bgPaint = Skia.Paint();
    bgPaint.setColor(Skia.Color(BG_COLORS[p.bg]));
    canvas.drawRect(rect, bgPaint);
    canvas.drawImageRect(p.fg, srcRect, rect, paint);
  } else {
    canvas.drawImageRect(p.src, srcRect, rect, paint);
  }
  canvas.restore();
}

export function photoPicture(p: Photo, w: number, h: number): SkPicture {
  const rec = Skia.PictureRecorder();
  const c = rec.beginRecording(Skia.XYWHRect(0, 0, w, h));
  drawPhoto(c, p, { x: 0, y: 0, w, h });
  return rec.finishRecordingAsPicture();
}

export interface Calib { scale: number; dx: number; dy: number }

/** Record a full sheet in *pixel* units at 300 DPI. photo=null draws a test grid (calibration). */
export function sheetPicture(photo: Photo | null, slots: Slot[], pageW: number, pageH: number, calib: Calib) {
  const W = Math.round(mmToPx(pageW));
  const H = Math.round(mmToPx(pageH));
  const k = calib.scale / 100;
  const px = (mm: number) => mmToPx(mm);
  const rec = Skia.PictureRecorder();
  const c = rec.beginRecording(Skia.XYWHRect(0, 0, W, H));
  const white = Skia.Paint();
  white.setColor(Skia.Color('#FFFFFF'));
  c.drawRect(Skia.XYWHRect(0, 0, W, H), white);

  const cut = Skia.Paint();
  cut.setColor(Skia.Color('#9CA3AF'));
  cut.setStrokeWidth(2);
  cut.setStyle(1); // stroke
  const box = Skia.Paint();
  box.setColor(Skia.Color('#111827'));
  box.setStyle(1);
  box.setStrokeWidth(3);

  for (const s of slots) {
    // Scale around page centre so calibration shrinks/grows evenly, then shift.
    const x = (s.x - pageW / 2) * k + pageW / 2 + calib.dx;
    const y = (s.y - pageH / 2) * k + pageH / 2 + calib.dy;
    const d = { x: px(x), y: px(y), w: px(s.w * k), h: px(s.h * k) };
    if (photo) drawPhoto(c, photo, d);
    else c.drawRect(Skia.XYWHRect(d.x, d.y, d.w, d.h), box);
    // Thin cutting guide centred in the gap.
    const g = px((GAP / 2) * k);
    c.drawRect(Skia.XYWHRect(d.x - g, d.y - g, d.w + 2 * g, d.h + 2 * g), cut);
  }
  return { picture: rec.finishRecordingAsPicture(), W, H };
}

/** Rasterise a recorded sheet to a PNG (base64). CPU surface: fine on low-end phones. */
export function rasterise(picture: SkPicture, W: number, H: number): string {
  const surface = Skia.Surface.Make(W, H);
  if (!surface) throw new Error('surface alloc failed');
  surface.getCanvas().drawPicture(picture);
  surface.flush();
  const img = surface.makeImageSnapshot();
  return img.encodeToBase64();
}

export function buildSheets(photo: Photo | null, paper: PaperId, count: number, calib: Calib) {
  const L = layoutSheet(paper, count);
  return { layout: L, pages: L.pages.map((slots) => sheetPicture(photo, slots, L.pageW, L.pageH, calib)) };
}

/** Average luminance 0…1 from a 24×24 downscale: drives auto-light + low-light warning. */
export function luminance(img: SkImage, crop?: { x: number; y: number; w: number; h: number }): number {
  const N = 24;
  const surface = Skia.Surface.Make(N, N);
  if (!surface) return 0.5;
  const src = crop ? Skia.XYWHRect(crop.x, crop.y, crop.w, crop.h) : Skia.XYWHRect(0, 0, img.width(), img.height());
  surface.getCanvas().drawImageRect(img, src, Skia.XYWHRect(0, 0, N, N), Skia.Paint());
  const px = surface.makeImageSnapshot().readPixels();
  if (!px) return 0.5;
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) sum += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
  return sum / (px.length / 4) / 255;
}

export function autoBrightness(lum: number) {
  return Math.max(-0.3, Math.min(0.3, (0.55 - lum) * 0.8));
}

export const PHOTO_ASPECT = PRESETS.passport_in.w / PRESETS.passport_in.h;
