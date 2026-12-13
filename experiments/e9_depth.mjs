// E9: the classical depth prior. Ablation of its three ingredients, scored by EDGE ALIGNMENT: the mean image-gradient
// magnitude at the pixels where the depth map has a strong step (a good depth map puts its discontinuities on real
// picture edges), and by the share of depth-step pixels that lie within 2 px of a Canny edge.
//   floor only        = ground-plane law alone
//   + figures         = plus contact-row depth of the GrabCut figures
//   + guided filter   = ours (edges of the depth snapped to the painting's edges)
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import { IDS, ROOT, loadRgb, loadMotifs, loadLabels, mean, round } from './lib.mjs';
import { estimateDepth } from '../src/vision/depthPrior.js';

function edgeScore(cv, rgb, depth) {
  const W = rgb.cols, H = rgb.rows;
  const gray = new cv.Mat(); cv.cvtColor(rgb, gray, cv.COLOR_RGB2GRAY);
  const g = new cv.Mat(); cv.GaussianBlur(gray, g, new cv.Size(0, 0), 1.2);
  const gx = new cv.Mat(), gy = new cv.Mat(), mag = new cv.Mat();
  cv.Sobel(g, gx, cv.CV_32F, 1, 0, 3); cv.Sobel(g, gy, cv.CV_32F, 0, 1, 3); cv.magnitude(gx, gy, mag);
  const dgx = new cv.Mat(), dgy = new cv.Mat(), dmag = new cv.Mat();
  cv.Sobel(depth, dgx, cv.CV_32F, 1, 0, 3); cv.Sobel(depth, dgy, cv.CV_32F, 0, 1, 3); cv.magnitude(dgx, dgy, dmag);
  const canny = new cv.Mat(); cv.Canny(gray, canny, 40, 110); cv.dilate(canny, canny, cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(5, 5)));
  let sum = 0, n = 0, near = 0;
  const d = dmag.data32F, m = mag.data32F, c = canny.data;
  for (let i = 0; i < W * H; i++) if (d[i] > 0.25) { sum += m[i]; n++; if (c[i]) near++; }
  [gray, g, gx, gy, mag, dgx, dgy, dmag, canny].forEach((x) => x.delete());
  return { stepPixels: n, meanGradAtSteps: n ? sum / n : 0, nearCanny: n ? near / n : 0 };
}

export async function run(cv) {
  const rows = [];
  const variants = { floorOnly: { skipFigures: true, noFilter: true }, withFigures: { noFilter: true }, guided: {} };
  for (const id of IDS) {
    const reg = JSON.parse(await readFile(`${ROOT}assets/artworks.json`, 'utf8')).artworks.find((a) => a.id === id);
    if (!reg.depth || reg.depth.horizon == null) continue;
    const rgb = await loadRgb(cv, id, 768);
    const motifs = (await loadMotifs(id)).motifs;
    const lab = await loadLabels(id, rgb.cols, rgb.rows);
    const row = { id };
    for (const [name, v] of Object.entries(variants)) {
      const ms = v.skipFigures ? motifs.map((m) => ({ ...m, layer: 2 })) : motifs;
      const { depth } = estimateDepth(cv, rgb, lab, ms, { ...reg.depth, r: v.noFilter ? 1 : 10, eps: v.noFilter ? 1e6 : 2e-3 });
      row[name] = edgeScore(cv, rgb, depth);
      depth.delete();
    }
    rows.push(row); rgb.delete();
  }
  const summary = {};
  for (const name of Object.keys(variants)) summary[name] = { meanGradAtSteps: round(mean(rows.map((r) => r[name].meanGradAtSteps)), 2), nearCanny: round(mean(rows.map((r) => r[name].nearCanny)), 3), stepPixels: round(mean(rows.map((r) => r[name].stepPixels)), 0) };
  return { metric: 'edge alignment of depth steps with picture edges (higher = better)', rows, summary };
}
