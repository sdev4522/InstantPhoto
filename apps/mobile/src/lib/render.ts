// One drawing path for preview and print: record a Skia Picture, show it in <Canvas> or rasterise at 300 DPI.
import { Skia, ClipOp, ImageFormat, TileMode, type SkCanvas, type SkImage, type SkPicture } from '@shopify/react-native-skia';

import { sessionCrop, GAP, layoutSheet, mmToPx, PAPERS, PRESETS, type PaperId, type Slot } from './sheet';
import type { Bg, PrinterProfile, Session } from './store';
import { IDENTITY, type Tone } from './autofix';
import { TEST } from './render-consts';
import { RETOUCH_SKSL, resolve, retouchUniforms, type Adjust, type FaceStats, type LookId } from './retouch';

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
  tone: Tone;
  stats: FaceStats | null;
  face: Session['face'];
  look: LookId;
  adj: Adjust;
}

/** Edit graph → Photo (original pixels are never touched). */
export function toPhoto(s: Session, src: SkImage, fg: SkImage | null): Photo {
  return {
    src, fg,
    crop: sessionCrop(src.width(), src.height(), s.face, s.crop),
    bg: s.bg, tone: s.tone, stats: s.stats, face: s.face, look: s.look, adj: s.adj,
  };
}

export async function loadPhoto(s: Session): Promise<Photo> {
  if (!s.srcUri) throw new Error('no photo');
  const [src, fg] = await Promise.all([loadImage(s.srcUri), s.fgUri ? loadImage(s.fgUri).catch(() => null) : null]);
  return toPhoto(s, src, fg);
}

const M = (m: number[]) => Skia.ColorFilter.MakeMatrix(m);
const ID = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

/** Fallback when SkSL is unavailable: WB/levels → saturation → midtone lift → flat brightness. */
function colorFilter(brightness: number, contrast: number, tone: Tone = IDENTITY) {
  const { mul: [r, g, b], add: [ar, ag, ab], sat: S, lift } = tone;
  const wb = M([r, 0, 0, 0, ar, 0, g, 0, 0, ag, 0, 0, b, 0, ab, 0, 0, 0, 1, 0]);
  const lr = 0.2126 * (1 - S), lg = 0.7152 * (1 - S), lb = 0.0722 * (1 - S);
  const sat = M([lr + S, lg, lb, 0, 0, lr, lg + S, lb, 0, 0, lr, lg, lb + S, 0, 0, 0, 0, 0, 1, 0]);
  let f = Skia.ColorFilter.MakeCompose(sat, wb);
  if (Math.abs(lift) > 0.005) {
    const curve = lift > 0 ? Skia.ColorFilter.MakeLinearToSRGBGamma() : Skia.ColorFilter.MakeSRGBToLinearGamma();
    f = Skia.ColorFilter.MakeCompose(Skia.ColorFilter.MakeLerp(Math.abs(lift), M(ID), curve), f);
  }
  const c = contrast, t = 0.5 * (1 - c) + brightness;
  return Skia.ColorFilter.MakeCompose(M([c, 0, 0, 0, t, 0, c, 0, 0, t, 0, 0, c, 0, t, 0, 0, 0, 1, 0]), f);
}

/** Draw one passport photo into dest (canvas units). */
let effect: ReturnType<typeof Skia.RuntimeEffect.Make> | undefined;
const retouchEffect = () => (effect === undefined ? (effect = Skia.RuntimeEffect.Make(RETOUCH_SKSL)) : effect);

/** Draw one passport photo into dest (canvas units): bg fill → retouch shader (or plain colour-filter fallback). */
export function drawPhoto(canvas: SkCanvas, p: Photo, dest: { x: number; y: number; w: number; h: number }, exportMode = false) {
  const rect = Skia.XYWHRect(dest.x, dest.y, dest.w, dest.h);
  const img = p.bg !== 'normal' && p.fg ? p.fg : p.src;
  canvas.save();
  canvas.clipRect(rect, ClipOp.Intersect, true);
  if (img === p.fg) {
    const bgPaint = Skia.Paint();
    bgPaint.setColor(Skia.Color(BG_COLORS[p.bg as Exclude<Bg, 'normal'>]));
    canvas.drawRect(rect, bgPaint);
  }
  const fx = retouchEffect();
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  if (fx) {
    const k = dest.w / p.crop.w;
    const m = Skia.Matrix().translate(dest.x, dest.y).scale(k, k).translate(-p.crop.x, -p.crop.y);
    // Catmull-Rom cubic: crisp downscale (linear+mipmaps looked soft).
    const child = img.makeShaderCubic(TileMode.Decal, TileMode.Decal, 0, 0.5, m);
    const f = p.face
      ? { x: dest.x + (p.face.x - p.crop.x) * k, y: dest.y + (p.face.y - p.crop.y) * k, w: p.face.w * k, h: p.face.h * k }
      : { x: dest.x + dest.w * 0.25, y: dest.y + dest.h * 0.2, w: dest.w * 0.5, h: dest.h * 0.45 };
    paint.setShader(fx.makeShaderWithChildren(
      retouchUniforms({ face: f, destW: dest.w, destH: dest.h, look: p.look, adj: p.adj, stats: p.stats, tone: p.tone, exportMode }),
      [child],
    ));
    canvas.drawRect(rect, paint);
  } else {
    const r = resolve(p.look, p.adj, p.stats);
    paint.setColorFilter(colorFilter(r.lift / 200, 1, r.look.autoTone ? p.tone : IDENTITY));
    canvas.drawImageRect(img, Skia.XYWHRect(p.crop.x, p.crop.y, p.crop.w, p.crop.h), rect, paint);
  }
  canvas.restore();
}

/** Retouch once at the exact print size, then stamp it N times (32-up A4 stays fast on CPU). */
function renderedPhoto(p: Photo, w: number, h: number): SkImage | null {
  const s = Skia.Surface.Make(w, h);
  if (!s) return null;
  drawPhoto(s.getCanvas(), p, { x: 0, y: 0, w, h }, true); // export: full res + sharpening, once
  s.flush();
  return s.makeImageSnapshot();
}

export function photoPicture(p: Photo, w: number, h: number): SkPicture {
  const rec = Skia.PictureRecorder();
  const c = rec.beginRecording(Skia.XYWHRect(0, 0, w, h));
  drawPhoto(c, p, { x: 0, y: 0, w, h });
  return rec.finishRecordingAsPicture();
}

/** Printer correction from the active profile (spec §4): scale around page centre, then shift (mm). */
export type Calib = Pick<PrinterProfile, 'scale_correction' | 'offset_x_mm' | 'offset_y_mm'>;

export { TEST };

/**
 * Record a full sheet at 300 DPI. The PDF page is ALWAYS portrait (= how the paper sits in the printer), so the
 * driver never rotates anything and calibration offsets mean the same edge on every sheet. Landscape layouts are
 * rotated 90° onto the portrait page here. Everything is drawn in mm through one matrix:
 *   device px = DPI/25.4 · ( k·(R·p − C) + C + offset )      (R = rotation, C = page centre, k = scale correction)
 * photo=null draws the calibration test sheet.
 */
export function sheetPicture(photo: Photo | null, slots: Slot[], pageW: number, pageH: number, calib: Calib, preview = false) {
  const rotate = !preview && pageW > pageH; // landscape layout → portrait paper (print only; the preview stays as the operator reads it)
  const PW = rotate ? pageH : pageW, PH = rotate ? pageW : pageH; // physical portrait page (mm)
  const W = Math.round(mmToPx(PW));
  const H = Math.round(mmToPx(PH));
  const k = calib.scale_correction;
  const ppm = mmToPx(1);
  const rec = Skia.PictureRecorder();
  const c = rec.beginRecording(Skia.XYWHRect(0, 0, W, H));
  const white = Skia.Paint();
  white.setColor(Skia.Color('#FFFFFF'));
  c.drawRect(Skia.XYWHRect(0, 0, W, H), white);

  c.save();
  c.scale(ppm, ppm);
  c.translate(PW / 2 + calib.offset_x_mm, PH / 2 + calib.offset_y_mm);
  c.scale(k, k);
  c.translate(-PW / 2, -PH / 2);
  if (rotate) { c.translate(PW, 0); c.rotate(90, 0, 0); } // landscape (x,y) → portrait (PW − y, x)

  const stroke = (color: string, wPx: number, dashPx?: number[]) => {
    const p = Skia.Paint();
    p.setColor(Skia.Color(color));
    p.setStyle(1);
    p.setStrokeWidth(wPx / ppm);
    p.setAntiAlias(true);
    if (dashPx) p.setPathEffect(Skia.PathEffect.MakeDash(dashPx.map((d) => d / ppm), 0));
    return p;
  };

  if (!photo) drawTestSheet(c, pageW, pageH, stroke);
  else {
    const cut = stroke('#B0B5BD', 2, [12, 10]); // light dashed cut guide in the gap, outside the photo
    // Retouch once at the final device size, then stamp N times (32-up stays fast on CPU).
    const stamp = slots[0] ? renderedPhoto(photo, Math.round(mmToPx(slots[0].w * k)), Math.round(mmToPx(slots[0].h * k))) : null;
    if (!stamp && slots.length) throw new Error('render failed');
    const g = GAP / 2;
    for (const s of slots) {
      c.drawImageRect(stamp!, Skia.XYWHRect(0, 0, stamp!.width(), stamp!.height()), Skia.XYWHRect(s.x, s.y, s.w, s.h), Skia.Paint());
      c.drawRect(Skia.XYWHRect(s.x - g, s.y - g, s.w + 2 * g, s.h + 2 * g), cut);
    }
  }
  c.restore();
  return { picture: rec.finishRecordingAsPicture(), W, H, pageW: PW, pageH: PH };
}

function drawTestSheet(c: SkCanvas, pageW: number, pageH: number, stroke: (color: string, wPx: number, dash?: number[]) => ReturnType<typeof Skia.Paint>) {
  const ink = stroke('#111827', 3);
  const thin = stroke('#111827', 2);
  const red = stroke('#E11D48', 3);
  // 35×45 box + 10 mm square, centred; mm ruler ticks along the box's top and left edge
  const bx = pageW / 2 - TEST.box.w / 2 - 8, by = pageH / 2 - TEST.box.h / 2;
  c.drawRect(Skia.XYWHRect(bx, by, TEST.box.w, TEST.box.h), ink);
  c.drawRect(Skia.XYWHRect(bx + TEST.box.w + 6, by, TEST.square, TEST.square), ink);
  const tick = (i: number) => (i % 10 === 0 ? 4 : i % 5 === 0 ? 2.5 : 1.5);
  for (let i = 0; i <= TEST.box.w; i++) c.drawLine(bx + i, by - 1, bx + i, by - 1 - tick(i), thin);
  for (let i = 0; i <= TEST.box.h; i++) c.drawLine(bx - 1, by + i, bx - 1 - tick(i), by + i, thin);
  // offset crosses: exactly TEST.cross mm from the left edge (mid-height) and from the top edge (mid-width)
  const cross = (x: number, y: number) => { c.drawLine(x - 3, y, x + 3, y, red); c.drawLine(x, y - 3, x, y + 3, red); };
  cross(TEST.cross, pageH / 2);
  cross(pageW / 2, TEST.cross);
}

/** Rasterise a recorded sheet once: JPEG q93 (single encode, spec §9) as base64. CPU surface: fine on low-end phones. */
export function rasterise(picture: SkPicture, W: number, H: number): string {
  const surface = Skia.Surface.Make(W, H);
  if (!surface) throw new Error('surface alloc failed');
  surface.getCanvas().drawPicture(picture);
  surface.flush();
  const img = surface.makeImageSnapshot();
  return img.encodeToBase64(ImageFormat.JPEG, 93);
}

export function buildSheets(photo: Photo | null, paper: PaperId, count: number, calib: Calib, margin?: number) {
  if (!photo) {
    const P = PAPERS[paper]; // test sheet: always portrait
    return { layout: { ...layoutSheet(paper, 1, 'passport_in', margin), landscape: false }, pages: [sheetPicture(null, [], P.w, P.h, calib)] };
  }
  const L = layoutSheet(paper, count, 'passport_in', margin);
  return { layout: L, pages: L.pages.map((slots) => sheetPicture(photo, slots, L.pageW, L.pageH, calib)) };
}

/** RGBA sample of the passport crop (W×H keeps 35:45), for auto-fix analysis. */
export function sampleCrop(img: SkImage, crop: { x: number; y: number; w: number; h: number }, W = 56, H = 72) {
  const surface = Skia.Surface.Make(W, H);
  if (!surface) return null;
  surface.getCanvas().drawImageRect(img, Skia.XYWHRect(crop.x, crop.y, crop.w, crop.h), Skia.XYWHRect(0, 0, W, H), Skia.Paint());
  const px = surface.makeImageSnapshot().readPixels();
  return px ? { px: px as Uint8Array, W, H } : null;
}

export const PHOTO_ASPECT = PRESETS.passport_in.w / PRESETS.passport_in.h;

/** Crop editor: whole neighbourhood dimmed, live result inside the frame, head-oval guide. */
export function cropPicture(p: Photo, frameW: number, frameH: number, m: number): SkPicture {
  const W = frameW + 2 * m, H = frameH + 2 * m;
  const rec = Skia.PictureRecorder();
  const c = rec.beginRecording(Skia.XYWHRect(0, 0, W, H));
  const k = frameW / p.crop.w;
  c.save();
  c.translate(m, m);
  c.scale(k, k);
  c.translate(-p.crop.x, -p.crop.y);
  c.drawImage(p.src, 0, 0);
  c.restore();
  const dim = Skia.Paint();
  dim.setColor(Skia.Color('rgba(0,0,0,0.55)'));
  c.drawRect(Skia.XYWHRect(0, 0, W, m), dim);
  c.drawRect(Skia.XYWHRect(0, m + frameH, W, m), dim);
  c.drawRect(Skia.XYWHRect(0, m, m, frameH), dim);
  c.drawRect(Skia.XYWHRect(m + frameW, m, m, frameH), dim);
  drawPhoto(c, p, { x: m, y: m, w: frameW, h: frameH });
  const line = Skia.Paint();
  line.setStyle(1);
  line.setAntiAlias(true);
  line.setColor(Skia.Color('rgba(255,255,255,0.95)'));
  line.setStrokeWidth(2);
  c.drawRect(Skia.XYWHRect(m, m, frameW, frameH), line);
  // Head guide: crown ~10%, chin ~85% of the frame (head ≈ 75%).
  const guide = Skia.Paint();
  guide.setStyle(1);
  guide.setAntiAlias(true);
  guide.setColor(Skia.Color('rgba(255,255,255,0.7)'));
  guide.setStrokeWidth(1.5);
  guide.setPathEffect(Skia.PathEffect.MakeDash([6, 5], 0));
  c.drawOval(Skia.XYWHRect(m + frameW * 0.2, m + frameH * 0.1, frameW * 0.6, frameH * 0.75), guide);
  return rec.finishRecordingAsPicture();
}
