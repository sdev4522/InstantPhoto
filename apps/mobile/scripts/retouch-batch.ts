// Run: npx tsx scripts/retouch-batch.ts faces.json out-prefix [perSheet]
// faces.json = [{ file, face: [x,y,w,h] (source px, ML Kit-like brows→chin) }]
// Renders each photo exactly like the app: auto face crop → face stats → Normal | Studio | Extra light | Studio (export, sharpened).
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { faceQuality, IDENTITY } from '../src/lib/autofix';
import { ADJ_DEFAULT, RETOUCH_SKSL, resolve, retouchUniforms, type LookId } from '../src/lib/retouch';
import { cropForFace } from '../src/lib/sheet';

const require = createRequire(import.meta.url);
const CanvasKitInit = require('canvaskit-wasm/bin/full/canvaskit.js');

(async () => {
  const CK = await CanvasKitInit({ locateFile: (f: string) => require.resolve('canvaskit-wasm/bin/full/' + f) });
  const effect = CK.RuntimeEffect.Make(RETOUCH_SKSL, (e: string) => console.error('SkSL error:', e))!;
  const items: { file: string; face: number[] }[] = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const prefix = process.argv[3] || '/tmp/batch';
  const per = Number(process.argv[4] || 4);
  const W = 240, H = 309, G = 8;
  const cols: [LookId, boolean][] = [['normal', false], ['studio', false], ['bright', false], ['studio', true]];

  for (let sheetNo = 0; sheetNo * per < items.length; sheetNo++) {
    const batch = items.slice(sheetNo * per, sheetNo * per + per);
    const surf = CK.MakeSurface(cols.length * (W + G) - G, batch.length * (H + G) - G)!;
    const c = surf.getCanvas();
    c.clear(CK.WHITE);
    batch.forEach((it, row) => {
      const src = CK.MakeImageFromEncoded(readFileSync(it.file))!;
      const [fx, fy, fw, fh] = it.face;
      const face = { x: fx, y: fy, w: fw, h: fh };
      const crop = cropForFace(src.width(), src.height(), face, 'passport_in');
      // Face stats like photo.ts measureFace (face box sampled to 120×150)
      const fs = CK.MakeSurface(120, 150)!;
      fs.getCanvas().drawImageRect(src, CK.XYWHRect(fx, fy, fw, fh), CK.XYWHRect(0, 0, 120, 150), new CK.Paint());
      const px = fs.makeImageSnapshot().readPixels(0, 0, { width: 120, height: 150, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB }) as Uint8Array;
      const q = faceQuality(px, 120, 150);
      const stats = { L: q.L, side: q.side };
      const r = resolve('studio', ADJ_DEFAULT, stats);
      console.log(`${it.file.split('/').pop()}  L*=${q.L.toFixed(1)} side=${q.side.toFixed(1)} clipHi=${(q.clipHi * 100).toFixed(1)}% sharp=${q.sharp.toFixed(0)}  → studio lift ${r.lift.toFixed(1)} side ${r.side.toFixed(1)}`);
      const k = W / crop.w;
      const mat = CK.Matrix.multiply(CK.Matrix.scaled(k, k), CK.Matrix.translated(-crop.x, -crop.y));
      const fd = { x: (fx - crop.x) * k, y: (fy - crop.y) * k, w: fw * k, h: fh * k };
      cols.forEach(([id, exp], col) => {
        const child = src.makeShaderCubic(CK.TileMode.Decal, CK.TileMode.Decal, 0, 0.5, mat);
        const u = retouchUniforms({ face: fd, destW: W, destH: H, look: id, adj: ADJ_DEFAULT, stats, tone: IDENTITY, exportMode: exp });
        const paint = new CK.Paint();
        paint.setShader(effect.makeShaderWithChildren(u, [child]));
        c.save(); c.translate(col * (W + G), row * (H + G)); c.drawRect(CK.XYWHRect(0, 0, W, H), paint); c.restore();
      });
    });
    const out = `${prefix}-${sheetNo}.png`;
    writeFileSync(out, surf.makeImageSnapshot().encodeToBytes()!);
    console.log('written', out);
  }
})();
