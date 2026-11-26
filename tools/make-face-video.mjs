// Builds a fake-webcam clip (Y4M, 320×240, 15 fps, 12 s) for Playwright's
// --use-file-for-fake-video-capture. The "face" is Velázquez's self-portrait
// cropped from the public-domain painting itself (no photos of real people,
// nothing generated). Script of the clip:
//   0–4 s neutral (calibration) · 4–7 s sway · 7–9.6 s lean in · 9.6–12 s lean back, then neutral
// Output: tests/e2e/fixtures/face.y4m (git-ignored; regenerate any time).
import sharp from 'sharp';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'tests/e2e/fixtures/face.y4m');
const W = 320, H = 240, FPS = 15, SECONDS = 12;

/**
 * Head pose of the clip at time t: horizontal offset (px) and scale.
 * Keyframes are linearly interpolated. Only the neutral pose is held still
 * for more than 2 s, so calibration (which needs 2 s of stillness) can only
 * lock onto the neutral pose.
 */
const KEYS = [
  // t,   dx,  scale
  [0, 0, 1], [4, 0, 1],                                   // neutral (calibration)
  [4.75, -45, 1], [6.25, 45, 1], [7, 0, 1],               // sway left/right
  [7.8, 0, 1.35], [9.0, 0, 1.35], [9.6, 0, 1],            // lean in, hold, back
  [10.3, 0, 0.82], [11.2, 0, 0.82], [12, 0, 1],           // lean back, hold, neutral
];
export function clipPose(t) {
  for (let i = 1; i < KEYS.length; i++) {
    const [t1, x1, s1] = KEYS[i];
    if (t <= t1) {
      const [t0, x0, s0] = KEYS[i - 1];
      const u = (t - t0) / Math.max(1e-6, t1 - t0);
      return { dx: x0 + (x1 - x0) * u, scale: s0 + (s1 - s0) * u };
    }
  }
  return { dx: 0, scale: 1 };
}

const meta = await sharp(join(ROOT, 'assets/artworks/las-meninas/painting.jpg')).metadata();
const crop = { left: Math.round(0.2 * meta.width), top: Math.round(0.488 * meta.height), width: Math.round(0.09 * meta.width), height: Math.round(0.082 * meta.height) };
// the painted face is dark: brighten it a little, like a webcam's auto-exposure would
const head = await sharp(join(ROOT, 'assets/artworks/las-meninas/painting.jpg')).extract(crop).linear(1.7, 12).toBuffer();

await mkdir(dirname(OUT), { recursive: true });
const out = createWriteStream(OUT);
out.write(`YUV4MPEG2 W${W} H${H} F${FPS}:1 Ip A1:1 C420jpeg\n`);
const bg = { r: 96, g: 104, b: 112 };
for (let f = 0; f < FPS * SECONDS; f++) {
  const { dx, scale } = clipPose(f / FPS);
  const hw = Math.round(150 * scale), hh = Math.round(hw * crop.height / crop.width);
  const faceImg = await sharp(head).resize(hw, hh).toBuffer();
  const left = Math.round(W / 2 - hw / 2 + dx), top = Math.round(H / 2 - hh / 2);
  // composite onto a plain background (sharp needs the overlay to fit, so pre-crop it)
  const vis = {
    left: Math.max(0, -left), top: Math.max(0, -top),
    width: Math.min(hw, W - left) - Math.max(0, -left), height: Math.min(hh, H - top) - Math.max(0, -top),
  };
  const piece = await sharp(faceImg).extract(vis).toBuffer();
  const { data } = await sharp({ create: { width: W, height: H, channels: 3, background: bg } })
    .composite([{ input: piece, left: Math.max(0, left), top: Math.max(0, top) }])
    .removeAlpha().raw().toBuffer({ resolveWithObject: true });
  // RGB -> YUV 4:2:0 (full-range BT.601, "C420jpeg")
  const Y = Buffer.alloc(W * H), U = Buffer.alloc((W / 2) * (H / 2)), V = Buffer.alloc((W / 2) * (H / 2));
  for (let i = 0; i < W * H; i++) {
    const r = data[3 * i], g = data[3 * i + 1], b = data[3 * i + 2];
    Y[i] = Math.max(0, Math.min(255, 0.299 * r + 0.587 * g + 0.114 * b));
  }
  for (let y = 0; y < H / 2; y++) for (let x = 0; x < W / 2; x++) {
    let r = 0, g = 0, b = 0;
    for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const i = (2 * y + oy) * W + 2 * x + ox;
      r += data[3 * i]; g += data[3 * i + 1]; b += data[3 * i + 2];
    }
    r /= 4; g /= 4; b /= 4;
    U[y * (W / 2) + x] = Math.max(0, Math.min(255, 128 - 0.168736 * r - 0.331264 * g + 0.5 * b));
    V[y * (W / 2) + x] = Math.max(0, Math.min(255, 128 + 0.5 * r - 0.418688 * g - 0.081312 * b));
  }
  out.write('FRAME\n'); out.write(Y); out.write(U); out.write(V);
}
await new Promise((r) => out.end(r));
console.log('wrote', OUT);
