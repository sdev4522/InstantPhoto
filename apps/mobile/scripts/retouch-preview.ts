// Run: npx tsx scripts/retouch-preview.ts [in.png] [out.png] [crop x,y,w,h] [face x,y,w,h in crop px] Compiles the real SkSL with CanvasKit.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { faceQuality, IDENTITY } from '../src/lib/autofix';
import { ADJ_DEFAULT, RETOUCH_SKSL, resolve, retouchUniforms, type FaceStats, type LookId } from '../src/lib/retouch';

const require = createRequire(import.meta.url);
const CanvasKitInit = require('canvaskit-wasm/bin/full/canvaskit.js');
const out = process.argv[3] || '/tmp/retouch-preview.png';

(async () => {
  const CK = await CanvasKitInit({ locateFile: (f: string) => require.resolve('canvaskit-wasm/bin/full/' + f) });
  const effect = CK.RuntimeEffect.Make(RETOUCH_SKSL, (e: string) => console.error('SkSL error:', e));
  if (!effect) process.exit(1);
  const W = 300, H = 386;

  // Source: real photo if given, else synthetic face with blemishes, noise and dark under-eyes.
  let src;
  if (process.argv[2]) src = CK.MakeImageFromEncoded(readFileSync(process.argv[2]));
  else {
    const s = CK.MakeSurface(W, H)!; const c = s.getCanvas(); const p = new CK.Paint(); p.setAntiAlias(true);
    c.clear(CK.Color(205, 205, 200));
    p.setColor(CK.Color(35, 28, 25)); c.drawOval(CK.XYWHRect(70, 40, 160, 150), p);           // hair
    p.setColor(CK.Color(176, 120, 88)); c.drawRect(CK.XYWHRect(125, 250, 50, 60), p);         // neck
    p.setColor(CK.Color(30, 40, 80)); c.drawRect(CK.XYWHRect(30, 300, 240, 86), p);           // shirt
    p.setColor(CK.Color(190, 132, 98)); c.drawOval(CK.XYWHRect(85, 80, 130, 175), p);         // face
    p.setColor(CK.Color(150, 98, 72, 0.6)); c.drawOval(CK.XYWHRect(108, 150, 34, 14), p); c.drawOval(CK.XYWHRect(158, 150, 34, 14), p); // dark circles
    p.setColor(CK.Color(255, 255, 255)); c.drawOval(CK.XYWHRect(112, 138, 26, 12), p); c.drawOval(CK.XYWHRect(162, 138, 26, 12), p);   // eyes
    p.setColor(CK.Color(20, 15, 12)); c.drawCircle(125, 144, 5, p); c.drawCircle(175, 144, 5, p);
    p.setColor(CK.Color(40, 28, 22)); c.drawRect(CK.XYWHRect(108, 124, 32, 5), p); c.drawRect(CK.XYWHRect(160, 124, 32, 5), p);       // brows
    p.setColor(CK.Color(150, 70, 70)); c.drawOval(CK.XYWHRect(130, 212, 40, 12), p);          // lips
    let seed = 3; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 40; i++) { p.setColor(CK.Color(150, 95, 70, 0.75)); c.drawCircle(100 + r() * 100, 160 + r() * 80, 1.5 + r() * 2.5, p); } // blemishes
    for (let i = 0; i < 4000; i++) { p.setColor(CK.Color(r() > 0.5 ? 255 : 0, r() > 0.5 ? 255 : 0, 128, 0.05)); c.drawRect(CK.XYWHRect(r() * W, r() * H, 1, 1), p); } // noise
    src = s.makeImageSnapshot();
  }

  const num = (a?: string) => (a ? a.split(',').map(Number) : null);
  const cr = num(process.argv[4]) ?? [0, 0, src.width(), src.height()];
  const fa = num(process.argv[5]);
  const k = Math.min(W / cr[2], H / cr[3]);
  const mat = CK.Matrix.multiply(CK.Matrix.scaled(k, k), CK.Matrix.translated(-cr[0], -cr[1]));
  const face = fa ? { x: fa[0] * k, y: fa[1] * k, w: fa[2] * k, h: fa[3] * k } : process.argv[2] ? null : { x: 85, y: 80, w: 130, h: 175 };
  // Optional degradation to test lighting: argv[6] = dark | side | darkside
  const deg = process.argv[6] ?? '';
  if (deg) {
    const d = CK.MakeSurface(src.width(), src.height())!;
    const dc = d.getCanvas();
    dc.drawImage(src, 0, 0);
    const shade = new CK.Paint();
    if (deg.includes('dark')) { shade.setColor(CK.Color(0, 0, 0, 0.42)); dc.drawRect(CK.XYWHRect(0, 0, src.width(), src.height()), shade); }
    if (deg.includes('side')) {
      const g = new CK.Paint();
      const fx = cr[0] + (fa ? fa[0] + fa[2] / 2 : cr[2] / 2);
      g.setShader(CK.Shader.MakeLinearGradient([fx + cr[2] * 0.25, 0], [fx - cr[2] * 0.15, 0], [CK.Color(0, 0, 0, 0.5), CK.Color(0, 0, 0, 0)], null, CK.TileMode.Clamp));
      dc.drawRect(CK.XYWHRect(0, 0, src.width(), src.height()), g);
    }
    src = d.makeImageSnapshot();
  }
  // Face stats exactly like the app (face box sampled at 120×150)
  let stats: FaceStats | null = null;
  if (face) {
    const fs = CK.MakeSurface(120, 150)!;
    const fsrc = { x: cr[0] + face.x / k, y: cr[1] + face.y / k, w: face.w / k, h: face.h / k };
    fs.getCanvas().drawImageRect(src, CK.XYWHRect(fsrc.x, fsrc.y, fsrc.w, fsrc.h), CK.XYWHRect(0, 0, 120, 150), new CK.Paint());
    const px = fs.makeImageSnapshot().readPixels(0, 0, { width: 120, height: 150, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB }) as Uint8Array;
    const q = faceQuality(px, 120, 150);
    console.log('faceQuality', JSON.stringify(q));
    stats = { L: q.L, side: q.side };
    console.log('resolved studio', JSON.stringify(resolve('studio', ADJ_DEFAULT, stats), (key, v) => (key === 'look' ? undefined : v)));
  }
  const cols: [LookId, boolean][] = [['normal', false], ['studio', false], ['bright', false], ['studio', true]];
  const sheet = CK.MakeSurface(W * cols.length + 10 * (cols.length - 1), H)!;
  const sc = sheet.getCanvas(); sc.clear(CK.WHITE);
  cols.forEach(([id, exp], i) => {
    const child = src.makeShaderCubic(CK.TileMode.Decal, CK.TileMode.Decal, 0, 0.5, mat);
    const u = retouchUniforms({ face, destW: W, destH: H, look: id, adj: ADJ_DEFAULT, stats, tone: IDENTITY, exportMode: exp });
    const sh2 = effect.makeShaderWithChildren(u, [child]);
    const paint = new CK.Paint(); paint.setShader(sh2);
    sc.save(); sc.translate(i * (W + 10), 0); sc.drawRect(CK.XYWHRect(0, 0, W, H), paint); sc.restore();
  });
  const png = sheet.makeImageSnapshot().encodeToBytes()!;
  writeFileSync(out, png);
  console.log('uniforms', effect.getUniformFloatCount(), 'written', out);
})();
