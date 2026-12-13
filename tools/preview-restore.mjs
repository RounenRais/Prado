// Preview: virtual restoration of a native-resolution crop (craquelure + varnish) with a "restorer's lens".
//   node tools/preview-restore.mjs <tile.jpg> <left> <top> <width> <height> [tag]
import sharp from 'sharp';
import { loadCvNode } from './cv-node.mjs';
import { matFromBuffer } from '../src/cv/matUtils.js';
import { detectCracks, removeCracks, varnishCorrect } from '../src/vision/stages/restoration.js';

const [file, l, t, w, h, tag = 'crop'] = process.argv.slice(2);
const OUT = 'tools/.scratch/preview';
const cv = await loadCvNode();
const { data, info } = await sharp(file, { limitInputPixels: false }).extract({ left: +l, top: +t, width: +w, height: +h }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const rgb = matFromBuffer(cv, data, info.width, info.height, 3);
const W = rgb.cols, H = rgb.rows;
const save = (name, mat) => sharp(Buffer.from(mat.data), { raw: { width: mat.cols, height: mat.rows, channels: mat.channels() } }).jpeg({ quality: 93 }).toFile(`${OUT}/${tag}-${name}.jpg`);

let t0 = performance.now();
const mask = detectCracks(cv, rgb);
const nMask = cv.countNonZero(mask);
console.log(`cracks: ${(100 * nMask / (W * H)).toFixed(2)} % of pixels, ${Math.round(performance.now() - t0)} ms`);
t0 = performance.now();
const clean = removeCracks(cv, rgb, mask);
console.log(`inpaint: ${Math.round(performance.now() - t0)} ms`);
const { mat: varn, gains } = varnishCorrect(cv, clean);
console.log('varnish gains (R,G,B):', gains.join(', '));

await save('0-original', rgb);
await save('1-cracks-removed', clean);
await save('2-restored', varn);
// crack overlay (red) on the original
const ov = new Uint8Array(rgb.data);
for (let i = 0; i < W * H; i++) if (mask.data[i]) { ov[3 * i] = 255; ov[3 * i + 1] = 40; ov[3 * i + 2] = 40; }
await sharp(Buffer.from(ov), { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 93 }).toFile(`${OUT}/${tag}-3-crack-mask.jpg`);

// the restorer's lens: restored inside a circle, today outside
const R = Math.round(Math.min(W, H) * 0.32), cx = Math.round(W * 0.5), cy = Math.round(H * 0.5);
const lens = new Uint8Array(rgb.data);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const d = Math.hypot(x - cx, y - cy);
  if (d < R) { const i = 3 * (y * W + x); const edge = d > R - 3; for (let c = 0; c < 3; c++) lens[i + c] = edge ? 245 : varn.data[i + c]; }
}
await sharp(Buffer.from(lens), { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 93 }).toFile(`${OUT}/${tag}-4-lens.jpg`);
// 3× zoom detail of a crack-rich spot: original | mask | cleaned
const dw = Math.round(W * 0.2), dh = Math.round(H * 0.2), dx = Math.round(W * 0.4), dy = Math.round(H * 0.4);
const z = async (name) => sharp(`${OUT}/${tag}-${name}.jpg`).extract({ left: dx, top: dy, width: dw, height: dh }).resize(dw * 3, dh * 3, { kernel: 'lanczos3' }).png().toBuffer();
const parts = [await z('0-original'), await z('3-crack-mask'), await z('1-cracks-removed')];
await sharp({ create: { width: dw * 9 + 20, height: dh * 3, channels: 3, background: '#fff' } }).composite(parts.map((p, i) => ({ input: p, left: i * (dw * 3 + 10), top: 0 }))).jpeg({ quality: 92 }).toFile(`${OUT}/${tag}-5-detail.jpg`);
