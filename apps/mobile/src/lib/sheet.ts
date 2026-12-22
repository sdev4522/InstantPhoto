// Sheet layout math. Everything is in millimetres until the last step; px = mm / 25.4 * DPI.
export const DPI = 300;
export const mmToPx = (mm: number, dpi = DPI) => (mm / 25.4) * dpi;

export type PaperId = '4x6' | 'a4';
export const PAPERS: Record<PaperId, { w: number; h: number; label: string }> = {
  '4x6': { w: 101.6, h: 152.4, label: '4×6 inch' },
  a4: { w: 210, h: 297, label: 'A4' },
};

export type PresetId = 'passport_in';
export const PRESETS: Record<PresetId, { w: number; h: number; headRatio: number; label: string }> = {
  // Indian passport: 35×45 mm, head (chin→crown) ~ 75% of height.
  passport_in: { w: 35, h: 45, headRatio: 0.75, label: '35×45 mm' },
};

export const COUNTS = [4, 8, 12, 16, 32] as const;

/** Default outer safe margin per paper (printer grip area); a printer profile can override it. */
export const DEFAULT_MARGIN: Record<PaperId, number> = { '4x6': 4, a4: 8 };
export const GAP = 1.2; // space between photos; cutting guide sits in the middle (4 mm margin still fits 8-up on 4×6)

export interface Slot { x: number; y: number; w: number; h: number }
export interface SheetLayout {
  paper: PaperId;
  /** Page size in mm, already rotated for the chosen orientation. */
  pageW: number;
  pageH: number;
  landscape: boolean;
  perSheet: number;
  sheets: number;
  /** Slots for each sheet (mm). */
  pages: Slot[][];
}

function fit(pageW: number, pageH: number, pw: number, ph: number, m: number) {
  const cols = Math.floor((pageW - 2 * m + GAP + 1e-6) / (pw + GAP));
  const rows = Math.floor((pageH - 2 * m + GAP + 1e-6) / (ph + GAP));
  return { cols, rows, n: cols * rows };
}

export function layoutSheet(paper: PaperId, count: number, preset: PresetId = 'passport_in', margin = DEFAULT_MARGIN[paper]): SheetLayout {
  const p = PAPERS[paper];
  const { w: pw, h: ph } = PRESETS[preset];
  const port = fit(p.w, p.h, pw, ph, margin);
  const land = fit(p.h, p.w, pw, ph, margin);
  const landscape = land.n > port.n;
  const pageW = landscape ? p.h : p.w;
  const pageH = landscape ? p.w : p.h;
  const g = landscape ? land : port;
  const perSheet = Math.max(1, g.n);
  const sheets = Math.ceil(count / perSheet);

  // Centre the grid on the page.
  const gridW = g.cols * pw + (g.cols - 1) * GAP;
  const gridH = g.rows * ph + (g.rows - 1) * GAP;
  const ox = (pageW - gridW) / 2;
  const oy = (pageH - gridH) / 2;

  const pages: Slot[][] = [];
  let left = count;
  for (let s = 0; s < sheets; s++) {
    const slots: Slot[] = [];
    const n = Math.min(left, perSheet);
    for (let i = 0; i < n; i++) {
      const c = i % g.cols;
      const r = Math.floor(i / g.cols);
      slots.push({ x: ox + c * (pw + GAP), y: oy + r * (ph + GAP), w: pw, h: ph });
    }
    left -= n;
    pages.push(slots);
  }
  return { paper, pageW, pageH, landscape, perSheet, sheets, pages };
}

/** Crop rect (source px) with the preset's aspect, framed around the face so the head fills ~headRatio. */
export function cropForFace(
  imgW: number,
  imgH: number,
  face: { x: number; y: number; w: number; h: number } | null,
  preset: PresetId = 'passport_in',
  zoom = 1,
) {
  const { w: pw, h: ph, headRatio } = PRESETS[preset];
  const aspect = pw / ph;
  let cw: number, ch: number, cx: number, top: number;
  if (face) {
    // ML Kit face box ≈ brows→chin; full head ≈ 1.45× that, crown sits ~0.45 face-heights above box top.
    const head = face.h * 1.45;
    ch = head / headRatio / zoom;
    cw = ch * aspect;
    cx = face.x + face.w / 2;
    const crown = face.y - face.h * 0.45;
    top = crown - (ch - head) * 0.4; // a little more air above than below
  } else {
    ch = Math.min(imgH, imgW / aspect) / zoom;
    cw = ch * aspect;
    cx = imgW / 2;
    top = (imgH - ch) / 2;
  }
  // Never larger than the image.
  if (cw > imgW) { cw = imgW; ch = cw / aspect; }
  if (ch > imgH) { ch = imgH; cw = ch * aspect; }
  const x = Math.min(Math.max(cx - cw / 2, 0), imgW - cw);
  const y = Math.min(Math.max(top, 0), imgH - ch);
  return { x, y, w: cw, h: ch };
}

/** Operator crop on top of the auto (face) crop: zoom ≥ 0.6, dx/dy = centre shift as a share of the crop size. */
export interface ManualCrop { zoom: number; dx: number; dy: number }
export const AUTO_CROP: ManualCrop = { zoom: 1, dx: 0, dy: 0 };

export function applyCrop(imgW: number, imgH: number, auto: { x: number; y: number; w: number; h: number }, m: ManualCrop) {
  const aspect = auto.w / auto.h;
  let h = auto.h / m.zoom, w = h * aspect;
  if (w > imgW) { w = imgW; h = w / aspect; }
  if (h > imgH) { h = imgH; w = h * aspect; }
  const cx = auto.x + auto.w / 2 + m.dx * auto.w, cy = auto.y + auto.h / 2 + m.dy * auto.h;
  return { x: Math.min(Math.max(cx - w / 2, 0), imgW - w), y: Math.min(Math.max(cy - h / 2, 0), imgH - h), w, h };
}

/** Crop actually used for a session (auto face crop + manual adjustments). */
export function sessionCrop(imgW: number, imgH: number, face: { x: number; y: number; w: number; h: number } | null, m: ManualCrop) {
  return applyCrop(imgW, imgH, cropForFace(imgW, imgH, face, 'passport_in'), m);
}
