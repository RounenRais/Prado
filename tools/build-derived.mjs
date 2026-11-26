// Offline precompute of the heavy stage images (Node + OpenCV.js WASM).
// Runs the SAME modules the browser uses (src/vision/**), so every derived
// image is computed from the real painting by classical algorithms.
//
//   node tools/build-derived.mjs --art=<id> [--only=kmeans,sketch,layers,light]
//
// Reads assets/artworks/<id>/{painting.jpg, motifs.json} (default id:
// las-meninas) and writes assets/artworks/<id>/derived/ plus manifest.json
// (sizes, OpenCV ops, timings) and docs/img/mask-overlay-<id>.jpg (visual
// check of the GrabCut masks).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { loadCvNode } from './cv-node.mjs';
import { scope, matFromBuffer, fitLongSide } from '../src/cv/matUtils.js';
import { quantize, KMEANS_LEVELS, kmeansOps } from '../src/vision/stages/kmeans.js';
import { sketchStage, SKETCH_OPS } from '../src/vision/stages/sketch.js';
import { extractLayers, LAYER_OPS } from '../src/vision/layers.js';
import { findLightSource, LIGHT_OPS } from '../src/vision/lightSource.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ART = process.argv.find((a) => a.startsWith('--art='))?.slice(6) ?? 'las-meninas';
const ART_DIR = `assets/artworks/${ART}`;
const OUT = join(ROOT, ART_DIR, 'derived');
const ANALYSIS_SIDE = 2048;
console.log(`artwork: ${ART}`);
const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const only = onlyArg ? new Set(onlyArg.slice(7).split(',')) : null;
const want = (k) => !only || only.has(k);

const cv = await loadCvNode();
await mkdir(OUT, { recursive: true });
await mkdir(join(ROOT, 'docs/img'), { recursive: true });

// --- load painting -> analysis-size RGB Mat --------------------------------
const src = join(ROOT, ART_DIR, 'painting.jpg');
const { data, info } = await sharp(src).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const full = matFromBuffer(cv, data, info.width, info.height, 3);
const rgb = fitLongSide(cv, full, ANALYSIS_SIDE, cv.INTER_AREA);
full.delete();
const W = rgb.cols, H = rgb.rows;
console.log(`analysis image ${W}×${H} (from ${info.width}×${info.height})`);

const manifestPath = join(OUT, 'manifest.json');
let manifest = { source: `${ART_DIR}/painting.jpg`, width: W, height: H, files: {} };
try { manifest = { ...JSON.parse(await readFile(manifestPath, 'utf8')), width: W, height: H }; } catch { /* first run */ }

async function save(name, mat, ops, extra = {}, { quality = 90 } = {}) {
  const ch = mat.channels();
  const img = sharp(Buffer.from(mat.data), { raw: { width: mat.cols, height: mat.rows, channels: ch } });
  const path = join(OUT, name);
  if (name.endsWith('.jpg')) await img.jpeg({ quality, mozjpeg: true }).toFile(path);
  else await img.png({ compressionLevel: 9 }).toFile(path);
  manifest.files[name] = { ops, width: mat.cols, height: mat.rows, channels: ch, ...extra };
  console.log('  wrote', name);
}

const timed = async (label, fn) => {
  const t0 = performance.now();
  const r = await fn();
  const ms = Math.round(performance.now() - t0);
  console.log(`${label}: ${ms} ms`);
  return [r, ms];
};

// --- Stage 2: k-means levels ----------------------------------------------
if (want('kmeans')) {
  for (const lvl of KMEANS_LEVELS) {
    const [res, ms] = await timed(`kmeans k=${lvl.k}`, () => quantize(cv, rgb, lvl));
    await save(`kmeans_${lvl.k}.jpg`, res.mat, kmeansOps(lvl), { ms, k: lvl.k }, { quality: 92 });
    res.mat.delete();
  }
}

// --- Stage 3: underdrawing ------------------------------------------------
if (want('sketch')) {
  const [res, ms] = await timed('sketch', () => sketchStage(cv, rgb));
  console.log('  stats', res.stats);
  await save('edges.png', res.edges, SKETCH_OPS.slice(0, 7), { ms, ...res.stats });
  await save('strokes.png', res.strokes, SKETCH_OPS, { ms, encoding: 'R = stroke time (1..254, 255 = never), G = line coverage' });
  res.edges.delete(); res.strokes.delete();
}

// --- Stage 4: layers -------------------------------------------------------
if (want('layers')) {
  const motifs = JSON.parse(await readFile(join(ROOT, ART_DIR, 'motifs.json'), 'utf8')).motifs;
  const [res, ms] = await timed('layers', () => extractLayers(cv, rgb, motifs,
    (p, msg) => process.stdout.write(`  ${Math.round(p * 100)}% ${msg}        \r`)));
  console.log('\n  report', res.report);
  await save('layer_front.png', res.front, LAYER_OPS.slice(0, 6), { ms, report: res.report.filter((r) => r.layer === 0) });
  await save('layer_mid.png', res.mid, LAYER_OPS.slice(0, 6), { report: res.report.filter((r) => r.layer === 1) });
  await save('background.jpg', res.background, ['bitwise_or (union of layer masks)', 'dilate', 'pyrDown/pyrUp push-pull (normalised convolution)', 'inpaint(INPAINT_TELEA) seam band', 'copyMakeBorder(BORDER_REFLECT_101) (scan edge → reflected interior)'], {}, { quality: 92 });
  await save('labels.png', res.labels, ['grabCut / fillPoly per motif', 'setTo(label, mask)'],
    { encoding: 'pixel value = motif index + 1 (0 = none), index into motifs[]' });
  await writeOverlay(res.labels, motifs);
  res.front.delete(); res.mid.delete(); res.background.delete(); res.labels.delete();
}

// --- light source (god-ray origin inside the painting) -----------------------
if (want('light')) {
  const motifs = JSON.parse(await readFile(join(ROOT, ART_DIR, 'motifs.json'), 'utf8')).motifs;
  const lab = await sharp(join(OUT, 'labels.png')).resize(W, H, { kernel: 'nearest' }).extractChannel(0).raw().toBuffer();
  // figures cannot be the light source, except motifs marked emits_light (a lantern)
  const allowBuf = new Uint8Array(lab.length);
  for (let i = 0; i < lab.length; i++) { const m = motifs[lab[i] - 1]; allowBuf[i] = !m || (m.layer ?? 2) === 2 || m.emits_light ? 255 : 0; }
  const allow = matFromBuffer(cv, allowBuf, W, H, 1);
  const [light, ms] = await timed('light source', () => findLightSource(cv, rgb, { allow }));
  allow.delete();
  // A dim 'brightest region' (Saturn's black background) is not a light: no god rays.
  manifest.light = { ...light, strength: Math.max(0, Math.min(1, (light.mean - 90) / 90)), ops: LIGHT_OPS, ms };
  console.log('  light', JSON.stringify(manifest.light));
}

await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
rgb.delete();
console.log('manifest ->', manifestPath);

/** Colour-coded mask overlay with contours (cv.findContours/drawContours) for visual checks. */
async function writeOverlay(labels, motifs) {
  const palette = [[230, 57, 70], [42, 157, 143], [233, 196, 106], [69, 123, 157], [244, 162, 97],
    [131, 56, 236], [58, 134, 255], [255, 0, 110], [6, 214, 160], [255, 190, 11], [200, 200, 200]];
  const out = scope((track, keep) => {
    const vis = keep(rgb.clone());
    const tint = track(rgb.clone());
    for (let i = 0; i < motifs.length; i++) {
      const m = track(new cv.Mat());
      cv.threshold(labels, m, i + 0.5, 255, cv.THRESH_BINARY);          // label >  i
      const above = track(new cv.Mat());
      cv.threshold(labels, above, i + 1.5, 255, cv.THRESH_BINARY);      // label >  i+1
      cv.subtract(m, above, m);                                         // label == i+1
      const c = palette[i % palette.length];
      tint.setTo(new cv.Scalar(c[0], c[1], c[2]), m);
      const cs = track(new cv.MatVector()), hi = track(new cv.Mat());
      cv.findContours(m, cs, hi, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
      cv.drawContours(vis, cs, -1, new cv.Scalar(c[0], c[1], c[2]), 4);
    }
    const blended = track(new cv.Mat());
    cv.addWeighted(vis, 0.55, tint, 0.45, 0, blended);
    blended.copyTo(vis);
    // polygons (white, thin) for comparison with the grabCut result
    for (const mo of motifs) {
      const pts = track(cv.matFromArray(mo.polygon.length, 1, cv.CV_32SC2, mo.polygon.flatMap(([x, y]) => [Math.round(x * W), Math.round(y * H)])));
      const v = track(new cv.MatVector()); v.push_back(pts);
      cv.polylines(vis, v, true, new cv.Scalar(255, 255, 255), 2);
    }
    return vis;
  });
  await sharp(Buffer.from(out.data), { raw: { width: W, height: H, channels: 3 } })
    .resize(1024).jpeg({ quality: 85 }).toFile(join(ROOT, `docs/img/mask-overlay-${ART}.jpg`));
  out.delete();
  console.log(`  wrote docs/img/mask-overlay-${ART}.jpg`);
}
