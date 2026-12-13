// Builds derived/depth.png (8 bit, 0 = near … 255 = far) for every artwork that has a depth model in assets/artworks.json
// (field "depth": { horizon, ... }) and stores the per-layer median depths in the manifest (used by the layer portal).
//   node tools/build-depth.mjs [id ...]
import sharp from 'sharp';
import { readFile, writeFile } from 'node:fs/promises';
import { loadCvNode } from './cv-node.mjs';
import { matFromBuffer, fitLongSide } from '../src/cv/matUtils.js';
import { estimateDepth, DEPTH_OPS } from '../src/vision/depthPrior.js';

const registry = JSON.parse(await readFile('assets/artworks.json', 'utf8')).artworks;
const ids = process.argv.slice(2).length ? process.argv.slice(2) : registry.map((a) => a.id);
const SIDE = 1024;
const cv = await loadCvNode();
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0.5; };

for (const id of ids) {
  const def = registry.find((a) => a.id === id);
  const dcfg = def?.depth;
  if (!dcfg) { console.log(`${id}: no depth model`); continue; }
  const t0 = performance.now();
  const { data, info } = await sharp(`assets/artworks/${id}/painting.jpg`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const full = matFromBuffer(cv, data, info.width, info.height, 3);
  const rgb = fitLongSide(cv, full, SIDE, cv.INTER_AREA); full.delete();
  const W = rgb.cols, H = rgb.rows;
  const motifs = JSON.parse(await readFile(`assets/artworks/${id}/motifs.json`, 'utf8')).motifs;
  const labels = await sharp(`assets/artworks/${id}/derived/labels.png`).resize(W, H, { kernel: 'nearest' }).extractChannel(0).raw().toBuffer();
  const { depth, stats } = estimateDepth(cv, rgb, labels, motifs, dcfg);
  const out = Buffer.alloc(W * H);
  for (let i = 0; i < W * H; i++) out[i] = Math.round(255 * depth.data32F[i]);
  await sharp(out, { raw: { width: W, height: H, channels: 1 } }).png({ compressionLevel: 9 }).toFile(`assets/artworks/${id}/derived/depth.png`);
  // per-layer medians (the portal displaces each layer relative to its own median)
  const bg = [], mid = [], front = [];
  for (let i = 0; i < W * H; i++) {
    const m = motifs[labels[i] - 1], L = m ? (m.layer ?? 2) : 2;
    (L === 0 ? front : L === 1 ? mid : bg).push(out[i] / 255);
  }
  const medians = { background: +median(bg).toFixed(3), mid: +median(mid.length ? mid : bg).toFixed(3), front: +median(front.length ? front : bg).toFixed(3) };
  const mp = `assets/artworks/${id}/derived/manifest.json`;
  const man = JSON.parse(await readFile(mp, 'utf8'));
  man.files['depth.png'] = { ops: DEPTH_OPS, width: W, height: H, channels: 1 };
  man.depth = { ...stats, medians, amp: dcfg.amp ?? 1.0, ms: Math.round(performance.now() - t0), reference: 'ground-plane law + guided filter (He et al. 2013)' };
  await writeFile(mp, JSON.stringify(man, null, 2));
  console.log(`${id}: horizon ${stats.horizon}, figures ${stats.figures.length}, medians ${JSON.stringify(medians)}, ${Math.round(performance.now() - t0)} ms`);
  depth.delete(); rgb.delete();
}
