// Preview: stroke-based "un-painting" of one painting. Writes PNG stages + a detail crop to tools/.scratch/preview/.
//   node tools/preview-strokes.mjs [artworkId] [longSide]
import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';
import { loadCvNode } from './cv-node.mjs';
import { matFromBuffer, fitLongSide } from '../src/cv/matUtils.js';
import { paintStrokes, relight } from '../src/vision/stages/strokes.js';

const id = process.argv[2] || 'las-meninas';
const side = +(process.argv[3] || 1400);
const OUT = 'tools/.scratch/preview';
await mkdir(OUT, { recursive: true });
const cv = await loadCvNode();
const { data, info } = await sharp(`assets/artworks/${id}/painting.jpg`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const full = matFromBuffer(cv, data, info.width, info.height, 3);
const rgb = fitLongSide(cv, full, side, cv.INTER_AREA); full.delete();
const W = rgb.cols, H = rgb.rows;
await sharp(Buffer.from(rgb.data), { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 92 }).toFile(`${OUT}/${id}-0-original.jpg`);

const t0 = performance.now();
const snaps = [];
const res = paintStrokes(cv, rgb, {
  onLayer: (L, canvas, height, st) => {
    const lit = relight(cv, canvas, height, W, H, { strength: 0.3 });
    snaps.push(Buffer.from(lit));
    if (L < 0) return;
    console.log(`layer ${L}: radius ${st.radius}, ${st.strokes} strokes, PSNR ${st.psnr.toFixed(2)} dB, ${Math.round(performance.now() - t0)} ms`);
  },
});
for (let L = 0; L < snaps.length; L++) await sharp(snaps[L], { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 92 }).toFile(`${OUT}/${id}-${L + 1}-stage${L}.jpg`);
// detail crop (centre-left quarter) of: original | layer 2 | final
const cw = Math.round(W * 0.34), ch = Math.round(H * 0.28), cx = Math.round(W * 0.3), cy = Math.round(H * 0.42);
const crop = async (buf, raw) => sharp(buf, raw ? { raw: { width: W, height: H, channels: 3 } } : undefined).extract({ left: cx, top: cy, width: cw, height: ch }).resize(cw * 2, ch * 2, { kernel: 'lanczos3' }).png().toBuffer();
const parts = [await crop(Buffer.from(rgb.data), true), await crop(snaps[2], true), await crop(snaps[snaps.length - 1], true)];
await sharp({ create: { width: cw * 6 + 20, height: ch * 2, channels: 3, background: '#fff' } })
  .composite(parts.map((p, i) => ({ input: p, left: i * (cw * 2 + 10), top: 0 }))).jpeg({ quality: 92 }).toFile(`${OUT}/${id}-detail.jpg`);
console.log('layers', JSON.stringify(res.layers));
