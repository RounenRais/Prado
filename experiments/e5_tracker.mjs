// E5: head tracking, Haar cascade (Viola–Jones, the only pre-trained part) vs the model-free skin + frame-difference
// tracker, on the synthetic webcam clip of tools/make-face-video.mjs (Velázquez's own painted face on a plain wall,
// 15 fps, 12 s: neutral, sway, lean in, lean back). The face box of every frame is known from the clip script.
// Metrics: detection rate, centre error (px of the 320×240 frame), size-ratio error (what drives "lean"), ms per frame.
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import { ROOT, mean, median, round } from './lib.mjs';
import { matFromBuffer } from '../src/cv/matUtils.js';
import { SkinMotionTracker } from '../src/vision/fallbackTracker.js';

const W = 320, H = 240, FPS = 15, SECONDS = 12;
const KEYS = [[0, 0, 1], [4, 0, 1], [4.75, -45, 1], [6.25, 45, 1], [7, 0, 1], [7.8, 0, 1.35], [9.0, 0, 1.35], [9.6, 0, 1], [10.3, 0, 0.82], [11.2, 0, 0.82], [12, 0, 1]];
function clipPose(t) {                      // identical to tools/make-face-video.mjs
  for (let i = 1; i < KEYS.length; i++) {
    const [t1, x1, s1] = KEYS[i];
    if (t <= t1) { const [t0, x0, s0] = KEYS[i - 1]; const u = (t - t0) / Math.max(1e-6, t1 - t0); return { dx: x0 + (x1 - x0) * u, scale: s0 + (s1 - s0) * u }; }
  }
  return { dx: 0, scale: 1 };
}

export async function run(cv) {
  const src = `${ROOT}assets/artworks/las-meninas/painting.jpg`;
  const meta = await sharp(src).metadata();
  const crop = { left: Math.round(0.2 * meta.width), top: Math.round(0.488 * meta.height), width: Math.round(0.09 * meta.width), height: Math.round(0.082 * meta.height) };
  const head = await sharp(src).extract(crop).linear(1.7, 12).toBuffer();
  cv.FS_createDataFile('/', 'f.xml', new Uint8Array(await readFile(`${ROOT}public/cascades/haarcascade_frontalface_default.xml`)), true, false, false);
  const haar = new cv.CascadeClassifier(); if (!haar.load('f.xml')) throw new Error('cascade');
  const skin = new SkinMotionTracker(cv);
  const out = { haar: [], skin: [] };
  const bg = { r: 96, g: 104, b: 112 };
  for (let f = 0; f < FPS * SECONDS; f++) {
    const { dx, scale } = clipPose(f / FPS);
    const hw = Math.round(150 * scale), hh = Math.round(hw * crop.height / crop.width);
    const faceImg = await sharp(head).resize(hw, hh).toBuffer();
    const left = Math.round(W / 2 - hw / 2 + dx), top = Math.round(H / 2 - hh / 2);
    const vis = { left: Math.max(0, -left), top: Math.max(0, -top), width: Math.min(hw, W - left) - Math.max(0, -left), height: Math.min(hh, H - top) - Math.max(0, -top) };
    const piece = await sharp(faceImg).extract(vis).toBuffer();
    const { data } = await sharp({ create: { width: W, height: H, channels: 3, background: bg } }).composite([{ input: piece, left: Math.max(0, left), top: Math.max(0, top) }]).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const rgba = new cv.Mat(H, W, cv.CV_8UC4);
    for (let i = 0; i < W * H; i++) { rgba.data[4 * i] = data[3 * i]; rgba.data[4 * i + 1] = data[3 * i + 1]; rgba.data[4 * i + 2] = data[3 * i + 2]; rgba.data[4 * i + 3] = 255; }
    const gt = { x: Math.max(0, left), y: Math.max(0, top), w: vis.width, h: vis.height, fullW: hw };
    // Haar
    let t0 = performance.now(), box = null;
    { const gray = new cv.Mat(), faces = new cv.RectVector();
      cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY); cv.equalizeHist(gray, gray);
      haar.detectMultiScale(gray, faces, 1.15, 4, 0, new cv.Size(28, 28));
      for (let i = 0; i < faces.size(); i++) { const r = faces.get(i); if (!box || r.width > box.w) box = { x: r.x, y: r.y, w: r.width, h: r.height }; }
      gray.delete(); faces.delete(); }
    out.haar.push({ f, gt, box, ms: performance.now() - t0 });
    // skin + motion
    t0 = performance.now();
    const sb = skin.detect(rgba);
    out.skin.push({ f, gt, box: sb, ms: performance.now() - t0 });
    rgba.delete();
  }
  skin.dispose(); haar.delete();
  const stat = (rows, warm = 20) => {                     // the skin tracker needs motion history: skip the first 20 frames for both
    const r = rows.filter((x) => x.f >= warm);
    const found = r.filter((x) => x.box);
    const cErr = found.map((x) => Math.hypot(x.box.x + x.box.w / 2 - (x.gt.x + x.gt.w / 2), x.box.y + x.box.h / 2 - (x.gt.y + x.gt.h / 2)));
    const sErr = found.map((x) => Math.abs(x.box.w / x.gt.fullW - 1));
    const good = found.filter((x, i) => cErr[i] < 0.5 * x.gt.fullW).length;
    const xs = found.map((x) => x.box.w), ys = found.map((x) => x.gt.fullW);
    const mx = mean(xs), my = mean(ys);
    const corr = found.length > 2 ? xs.reduce((a, v, i) => a + (v - mx) * (ys[i] - my), 0) / Math.sqrt(xs.reduce((a, v) => a + (v - mx) ** 2, 0) * ys.reduce((a, v) => a + (v - my) ** 2, 0)) : NaN;
    return { widthCorrelation: round(corr, 3), frames: r.length, detectionRate: round(found.length / r.length, 3), correctRate: round(good / r.length, 3), medianCentreErrPx: round(median(cErr), 1), medianWidthErr: round(median(sErr), 3), meanMs: round(mean(r.map((x) => x.ms)), 1) };
  };
  const summary = { haar: stat(out.haar), skin: stat(out.skin) };
  return { metric: 'synthetic webcam clip with known face box (180 frames); correct = centre error < half the face width', summary };
}
