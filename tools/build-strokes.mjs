// Builds the stroke-based "painting in reverse" stage images for every artwork (replaces the k-means look in the app;
// the k-means files stay for the experiments).   node tools/build-strokes.mjs [id ...]
// Output per artwork: derived/strokes_64.jpg (finest) … strokes_4.jpg (coarsest + underpainting), same sizes as kmeans_*.jpg,
// and manifest.strokes = per-layer stroke counts and PSNR.
import sharp from 'sharp';
import { readFile, writeFile } from 'node:fs/promises';
import { loadCvNode } from './cv-node.mjs';
import { matFromBuffer, fitLongSide } from '../src/cv/matUtils.js';
import { paintStrokes, relight, STROKE_OPS } from '../src/vision/stages/strokes.js';

const registry = JSON.parse(await readFile('assets/artworks.json', 'utf8')).artworks.map((a) => a.id);
const argIds = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const ids = argIds.length ? argIds : registry;
const SIDE = 2048;
const COARSE = process.argv.includes('--coarse');   // regenerate only the two coarsest stages with full coverage (block-in look)
const cv = await loadCvNode();

for (const id of ids) {
  const t0 = performance.now();
  const { data, info } = await sharp(`assets/artworks/${id}/painting.jpg`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const full = matFromBuffer(cv, data, info.width, info.height, 3);
  const rgb = fitLongSide(cv, full, SIDE, cv.INTER_AREA); full.delete();
  const W = rgb.cols, H = rgb.rows, k = SIDE / 1200;
  const snaps = [];
  const onLayer = (L, canvas, height) => { if (L >= 0) snaps[L] = Buffer.from(relight(cv, canvas, height, W, H, { strength: 0.3 })); };
  const res = paintStrokes(cv, rgb, COARSE ? {
    // block-in: big and medium brushes cover the whole canvas (threshold 0 / low), so the coarse stages read as paint, not as blur
    radii: [30 * k, 14 * k].map((r) => Math.round(r)), threshold: [0, 8], maxLen: [20, 20], onLayer,
  } : {
    radii: [24 * k, 12 * k, 6 * k, 3 * k].map((r) => Math.round(r)),
    maxLen: [22, 20, 18, 16], onLayer,
  });
  // finest layer → "64" … coarsest → "4"
  const names = COARSE ? { 1: 8, 0: 4 } : { 3: 64, 2: 16, 1: 8, 0: 4 };
  const dir = `assets/artworks/${id}/derived`;
  for (const [L, kk] of Object.entries(names)) {
    await sharp(snaps[L], { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 92, mozjpeg: true }).toFile(`${dir}/strokes_${kk}.jpg`);
  }
  const mp = `${dir}/manifest.json`;
  const man = JSON.parse(await readFile(mp, 'utf8'));
  for (const [L, kk] of Object.entries(names)) {
    if (COARSE && man.files[`strokes_${kk}.jpg`]) man.strokes = { ...(man.strokes ?? {}), coarseLayers: res.layers };
    man.files[`strokes_${kk}.jpg`] = { ops: STROKE_OPS, width: W, height: H, channels: 3, layer: +L, strokes: res.layers[L].strokes, psnr: res.layers[L].psnr };
  }
  if (!COARSE) man.strokes = { layers: res.layers, ops: STROKE_OPS, ms: Math.round(performance.now() - t0), reference: 'Hertzmann 1998 (curved strokes, multiple sizes)' };
  await writeFile(mp, JSON.stringify(man, null, 2));
  console.log(`${id}: ${res.layers.map((l) => `${l.strokes}@${l.psnr}dB`).join(' ')}  ${Math.round(performance.now() - t0)} ms`);
  rgb.delete();
}
