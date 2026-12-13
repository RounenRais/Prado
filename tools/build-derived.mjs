// Offline precompute of the heavy stage images (Node + OpenCV.js WASM).
// Runs the SAME modules the browser uses (src/vision/**), so every derived
// image is computed from the real painting by classical algorithms.
//
//   node tools/build-derived.mjs --art=<id> [--only=kmeans,sketch,layers,light,meaning,tip]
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
import { scope, matFromBuffer, fitLongSide, setMasked, cloneMat } from '../src/cv/matUtils.js';
import { quantize, KMEANS_LEVELS, kmeansOps } from '../src/vision/stages/kmeans.js';
import { sketchStage, SKETCH_OPS } from '../src/vision/stages/sketch.js';
import { extractLayers, LAYER_OPS } from '../src/vision/layers.js';
import { findLightSource, LIGHT_OPS } from '../src/vision/lightSource.js';
import { saliencyMap, saliencyStats, centreBiasMap, SALIENCY_OPS } from '../src/vision/stages/saliency.js';
import { detectSegments, obliqueSegments, ransacVanishingPoint, refineBackWall } from '../src/vision/vanishingPoint.js';
import { rectifyPlanes, cutFigures, TIP_OPS } from '../src/vision/tipRectify.js';
import { focusDistance } from '../src/gallery/registry.js';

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

// --- "where does the eye go": classical saliency + how much it favours the figures ---
if (want('saliency')) {
  const motifs = JSON.parse(await readFile(join(ROOT, ART_DIR, 'motifs.json'), 'utf8')).motifs;
  const [sal, ms] = await timed('saliency', async () => saliencyMap(cv, rgb));
  const sw = sal.cols, sh = sal.rows;
  const salBuf = Uint8Array.from(sal.data);
  await save('saliency.png', sal, SALIENCY_OPS, { ms });
  sal.delete();
  const lab = await sharp(join(OUT, 'labels.png')).resize(sw, sh, { kernel: 'nearest' }).extractChannel(0).raw().toBuffer();
  const inFig = new Uint8Array(lab.length);
  for (let i = 0; i < lab.length; i++) { const m = motifs[lab[i] - 1]; inFig[i] = m && (m.layer ?? 2) <= 1 ? 1 : 0; }
  const ours = saliencyStats(salBuf, inFig, sw, sh);
  const centre = saliencyStats(centreBiasMap(sw, sh), inFig, sw, sh);
  manifest.saliency = { width: sw, height: sh, ours, centreBias: centre, ops: SALIENCY_OPS, ms };
  console.log('  saliency', JSON.stringify({ enrichment: ours.enrichment, centreBias: centre.enrichment, top5InFigures: ours.top5InFigures, peakInFigure: ours.peakInFigure }));
}

// --- meaning experience: line structure (Hough) ---------------------------------
if (want('meaning')) {
  const { meaning } = JSON.parse(await readFile(join(ROOT, ART_DIR, 'motifs.json'), 'utf8'));
  if (meaning?.type === 'void') {
    // How much of the picture is "the subject"? the dog's GrabCut mask area, and
    // the share of the dominant colour cluster in the k = 4 quantisation.
    const motifs = JSON.parse(await readFile(join(ROOT, ART_DIR, 'motifs.json'), 'utf8')).motifs;
    const lab = await sharp(join(OUT, 'labels.png')).resize(W, H, { kernel: 'nearest' }).extractChannel(0).raw().toBuffer();
    const fig = motifs.map((m, i) => ((m.layer ?? 2) <= 1 ? i + 1 : -1));
    let figPx = 0; for (const v of lab) if (fig.includes(v)) figPx++;
    const k4 = await sharp(join(OUT, 'kmeans_4.jpg')).resize(256, 256, { fit: 'inside', kernel: 'nearest' }).removeAlpha().raw().toBuffer();
    const counts = new Map();
    for (let i = 0; i < k4.length; i += 3) { const key = (k4[i] >> 4) << 8 | (k4[i + 1] >> 4) << 4 | (k4[i + 2] >> 4); counts.set(key, (counts.get(key) ?? 0) + 1); }
    const dominant = Math.max(...counts.values()) / (k4.length / 3);
    manifest.meaning = { ...(manifest.meaning ?? {}), figureFraction: +(figPx / lab.length).toFixed(4), dominantColour: +dominant.toFixed(3),
      ops: ['GrabCut mask area (labels)', 'kmeans k = 4 → share of the most frequent colour'] };
    console.log(`  meaning void: figure ${(100 * figPx / lab.length).toFixed(2)} % of the picture, dominant colour ${(100 * dominant).toFixed(1)} %`);
  }
  if (meaning?.hough) {
    const lines = {}, stats = {};
    for (const [name, spec] of Object.entries(meaning.hough)) {
      const [x0, y0, x1, y1] = spec.region;
      const allow = new cv.Mat(H, W, cv.CV_8UC1, new cv.Scalar(0));
      cv.rectangle(allow, new cv.Point(Math.round(x0 * W), Math.round(y0 * H)), new cv.Point(Math.round(x1 * W), Math.round(y1 * H)), new cv.Scalar(255), -1);
      const segs = detectSegments(cv, rgb, { allow, ...spec.opts });
      allow.delete();
      const out = [];
      for (const s of segs) {
        let a = Math.atan2(s[3] - s[1], s[2] - s[0]) * 180 / Math.PI;
        if (a > 90) a -= 180; if (a < -90) a += 180;
        if (spec.angle && (a < spec.angle[0] || a > spec.angle[1])) continue;
        if (spec.absAngleMin && Math.abs(a) < spec.absAngleMin) continue;
        out.push({ seg: [s[0] / W, s[1] / H, s[2] / W, s[3] / H].map((v) => +v.toFixed(4)), angle: +a.toFixed(1) });
      }
      // tilt from vertical (for lances) / from horizontal (for rifles), length-weighted spread
      const dev = out.map((o) => (Math.abs(o.angle) > 45 ? 90 - Math.abs(o.angle) : Math.abs(o.angle)));
      const mean = dev.reduce((a, b) => a + b, 0) / Math.max(1, dev.length);
      const sd = Math.sqrt(dev.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, dev.length));
      lines[name] = out;
      stats[name] = { count: out.length, meanTilt: +mean.toFixed(1), sdTilt: +sd.toFixed(1) };
      console.log(`  meaning ${name}: ${out.length} segments, mean tilt ${mean.toFixed(1)}°, sd ${sd.toFixed(1)}°`);
    }
    manifest.meaning = { lines, stats, ops: ['cvtColor(→GRAY)', 'CLAHE', 'GaussianBlur', 'Canny', 'HoughLinesP (inside region)', 'angle filter'] };
  }
}

// --- Tour Into the Picture room (dive.mode 'tip') -----------------------------
if (want('tip')) {
  const registry = JSON.parse(await readFile(join(ROOT, 'assets/artworks.json'), 'utf8')).artworks;
  const def = registry.find((a) => a.id === ART);
  if (def?.dive?.mode === 'tip') await buildTip(def);
}

await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
rgb.delete();

async function buildTip(def) {
  const doc = JSON.parse(await readFile(join(ROOT, ART_DIR, 'motifs.json'), 'utf8'));
  const { motifs, tip: tipIn } = doc;
  const h = def.size_cm.h / 100, w = h * (W / H), D = focusDistance(h, 50);
  const lab = await sharp(join(OUT, 'labels.png')).resize(W, H, { kernel: 'nearest' }).extractChannel(0).raw().toBuffer();
  const labels = matFromBuffer(cv, lab, W, H, 1);
  const figBuf = new Uint8Array(lab.length);
  for (let i = 0; i < lab.length; i++) { const m = motifs[lab[i] - 1]; figBuf[i] = m && (m.layer ?? 2) <= 1 ? 255 : 0; }
  const fig = matFromBuffer(cv, figBuf, W, H, 1);

  // 1) vanishing point: Canny + HoughLinesP + RANSAC (figures excluded, eroded margin)
  const allow = new cv.Mat();
  cv.bitwise_not(fig, allow);
  const ke = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(41, 41));
  cv.erode(allow, allow, ke); ke.delete();
  const [segs, msSeg] = await timed('tip: segments', () => detectSegments(cv, rgb, { allow, canny: [25, 75], thresh: 35, minLen: 0.04 }));
  allow.delete();
  const obl = obliqueSegments(segs);
  const bwIn = tipIn.backWall;
  const region = { x0: bwIn[0] * W, y0: bwIn[1] * H, x1: bwIn[2] * W, y1: bwIn[3] * H };
  const vpCv = ransacVanishingPoint(obl, { region, tolDeg: 1.2 });
  const cvOk = vpCv && vpCv.inliers.length >= (tipIn.minInliers ?? 8);
  const vp = cvOk ? [vpCv.point[0] / W, vpCv.point[1] / H] : tipIn.vpHint;
  console.log(`  VP RANSAC ${vpCv ? vpCv.point.map((v, i) => (v / (i ? H : W)).toFixed(3)).join(', ') : '–'} (${vpCv?.inliers.length ?? 0} inliers) → using ${cvOk ? 'RANSAC' : 'hint'} ${vp.map((v) => v.toFixed(3)).join(', ')}`);

  // 2) back wall: snap the rough rectangle to Hough edges
  const bwRef = refineBackWall(segs, region, 0.025 * H);
  const backWall = [bwRef.rect.x0 / W, bwRef.rect.y0 / H, bwRef.rect.x1 / W, bwRef.rect.y1 / H];
  console.log('  back wall', backWall.map((v) => v.toFixed(3)).join(', '), JSON.stringify(bwRef.support));
  const tip = { vp, backWall, depth: tipIn.depth, margin: 0.08 };

  // 3) rectify planes, fill holes in rectified space, plate from planes
  const [rect, msRect] = await timed('tip: rectify + fill', () => rectifyPlanes(cv, rgb, fig, tip, { w, h, D }));
  await mkdir(join(OUT, 'tip'), { recursive: true });
  const planes = {};
  for (const [name, p] of Object.entries(rect.planes)) {
    const file = `tip/${name}.jpg`;
    await save(file, p.mat, TIP_OPS.slice(0, 4), { known: +p.known.toFixed(3) }, { quality: 88 });
    planes[name] = { file, corners2d: p.corners2d, texSize: p.texSize, known: +p.known.toFixed(3), ...(p.fallback ? { fill: p.fallback } : {}) };
    p.mat.delete();
  }
  // the TIP plate replaces the image-space inpainting for the multiplane plate too
  await writePlateComparison(rect.plate);
  await save('background.jpg', rect.plate, ['TIP planes filled in rectified space', ...TIP_OPS.slice(-1)], {}, { quality: 92 });
  rect.plate.delete();

  // 4) billboards: per-figure mattes + floor contact points
  const figs = cutFigures(cv, rgb, labels, motifs);
  const figures = [];
  for (const f of figs) {
    const file = `tip/fig_${f.id}.png`;
    await save(file, f.mat, TIP_OPS.slice(4, 5));
    const fv = tipIn.floor_v?.[f.id];
    figures.push({ id: f.id, layer: f.layer, file, bbox: f.bbox, contact: fv ? [f.contact[0], fv] : f.contact, contact_auto: f.contact });
    f.mat.delete();
  }
  const out = {
    vp, vp_ransac: vpCv ? [vpCv.point[0] / W, vpCv.point[1] / H] : null, vp_inliers: vpCv?.inliers.length ?? 0,
    vp_source: cvOk ? 'ransac' : 'hint', vp_hint: tipIn.vpHint, backWall, backWall_hint: bwIn, backWall_support: bwRef.support,
    depth: tip.depth, margin: tip.margin, planes, figures, ms: { segments: msSeg, rectify: msRect },
  };
  await writeFile(join(OUT, 'tip/tip.json'), JSON.stringify(out, null, 1));
  manifest.tip = 'tip/tip.json';
  await writeVpOverlay(segs, obl, vpCv, out);
  labels.delete(); fig.delete();
}

/** docs/img/vp-overlay.jpg: Hough segments, RANSAC inliers, VP (cv + hint), back wall. */
async function writeVpOverlay(segs, obl, vpCv, t) {
  const s = [`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">`];
  for (const g of segs) s.push(`<line x1="${g[0]}" y1="${g[1]}" x2="${g[2]}" y2="${g[3]}" stroke="#9aa" stroke-width="2" opacity="0.7"/>`);
  for (const g of obl) s.push(`<line x1="${g[0]}" y1="${g[1]}" x2="${g[2]}" y2="${g[3]}" stroke="#fa0" stroke-width="4"/>`);
  if (vpCv) {
    for (const g of vpCv.inliers) s.push(`<line x1="${(g[0] + g[2]) / 2}" y1="${(g[1] + g[3]) / 2}" x2="${vpCv.point[0]}" y2="${vpCv.point[1]}" stroke="#3f3" stroke-width="2" stroke-dasharray="10 8"/>`);
    s.push(`<circle cx="${vpCv.point[0]}" cy="${vpCv.point[1]}" r="18" fill="none" stroke="#3f3" stroke-width="5"/>`);
  }
  const [hx, hy] = [t.vp_hint[0] * W, t.vp_hint[1] * H];
  s.push(`<circle cx="${hx}" cy="${hy}" r="18" fill="none" stroke="#f3f" stroke-width="5"/>`);
  const [u0, v0, u1, v1] = t.backWall;
  s.push(`<rect x="${u0 * W}" y="${v0 * H}" width="${(u1 - u0) * W}" height="${(v1 - v0) * H}" fill="none" stroke="#0ff" stroke-width="5"/>`);
  // the box edges: VP rays through the back-wall corners
  for (const [u, v] of [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]) {
    const dx = u - t.vp[0], dy = v - t.vp[1], k = 6;
    s.push(`<line x1="${u * W}" y1="${v * H}" x2="${(u + dx * k) * W}" y2="${(v + dy * k) * H}" stroke="#0ff" stroke-width="3" stroke-dasharray="14 10"/>`);
  }
  s.push(`<text x="24" y="${H - 70}" font-size="44" fill="#fff" stroke="#000" stroke-width="2" font-family="sans-serif">green: RANSAC VP (${t.vp_inliers} inliers) · magenta: hint · cyan: back wall + box edges (using ${t.vp_source})</text>`);
  s.push('</svg>');
  const comp = await sharp(Buffer.from(rgb.data), { raw: { width: W, height: H, channels: 3 } })
    .composite([{ input: Buffer.from(s.join('')) }]).png().toBuffer();
  await sharp(comp).resize(1100).jpeg({ quality: 85 }).toFile(join(ROOT, 'docs/img/vp-overlay.jpg'));
  console.log('  wrote docs/img/vp-overlay.jpg');
}

/** docs/img/plate-before-after-<id>.jpg: previous image-space plate vs the new one. */
async function writePlateComparison(newPlate) {
  let before;
  try { before = await sharp(join(OUT, 'background.jpg')).resize(W, H).removeAlpha().raw().toBuffer(); } catch { return; }
  const a = await sharp(before, { raw: { width: W, height: H, channels: 3 } }).resize(700).jpeg().toBuffer();
  const b = await sharp(Buffer.from(newPlate.data), { raw: { width: W, height: H, channels: 3 } }).resize(700).jpeg().toBuffer();
  const hh = Math.round(700 * H / W);
  await sharp({ create: { width: 1400, height: hh, channels: 3, background: '#000' } })
    .composite([{ input: a, left: 0, top: 0 }, { input: b, left: 700, top: 0 }]).jpeg({ quality: 85 })
    .toFile(join(ROOT, `docs/img/plate-before-after-${ART}.jpg`));
  console.log(`  wrote docs/img/plate-before-after-${ART}.jpg`);
}
console.log('manifest ->', manifestPath);

/** Colour-coded mask overlay with contours (cv.findContours/drawContours) for visual checks. */
async function writeOverlay(labels, motifs) {
  const palette = [[230, 57, 70], [42, 157, 143], [233, 196, 106], [69, 123, 157], [244, 162, 97],
    [131, 56, 236], [58, 134, 255], [255, 0, 110], [6, 214, 160], [255, 190, 11], [200, 200, 200]];
  const out = scope((track, keep) => {
    const vis = keep(cloneMat(rgb));
    const tint = track(cloneMat(rgb));
    for (let i = 0; i < motifs.length; i++) {
      const m = track(new cv.Mat());
      cv.threshold(labels, m, i + 0.5, 255, cv.THRESH_BINARY);          // label >  i
      const above = track(new cv.Mat());
      cv.threshold(labels, above, i + 1.5, 255, cv.THRESH_BINARY);      // label >  i+1
      cv.subtract(m, above, m);                                         // label == i+1
      const c = palette[i % palette.length];
      setMasked(tint, c, m);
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
