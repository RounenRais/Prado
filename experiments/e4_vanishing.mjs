// E4: vanishing-point estimation, RANSAC vs a plain least-squares fit, on synthetic one-point-perspective
// line sets with KNOWN ground truth (the app's painting, Las Meninas, has none). Segments through the true VP
// get angular noise and random lengths; a growing share of random outlier segments (furniture edges, brush
// strokes, frames) is added. Error = distance to the true VP in image-width units; "success" = error < 0.02.
// Also reports the real Las Meninas run (segments from Canny + HoughLinesP): inliers found vs the 8 needed.
import { readFile } from 'node:fs/promises';
import { ROOT, loadRgb, loadLabels, median, mean, round } from './lib.mjs';
import { matFromBuffer } from '../src/cv/matUtils.js';
import { ransacVanishingPoint, refineLeastSquares, obliqueSegments, detectSegments, angularError } from '../src/vision/vanishingPoint.js';

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

function makeScene(r, nIn, nOut, noiseDeg) {
  const vp = [0.3 + 0.4 * r(), 0.3 + 0.4 * r()];
  const segs = [];
  for (let i = 0; i < nIn; i++) {
    const ang = r() * Math.PI * 2, d0 = 0.15 + 0.5 * r(), len = 0.05 + 0.2 * r();
    const nz = gauss(r) * noiseDeg * Math.PI / 180;
    const ux = Math.cos(ang), uy = Math.sin(ang);
    const x1 = vp[0] + ux * d0, y1 = vp[1] + uy * d0;
    const a2 = ang + nz;
    const sg = r() < 0.5 ? -1 : 1;
    const x2 = x1 + Math.cos(a2) * len * sg, y2 = y1 + Math.sin(a2) * len * sg;
    segs.push([x1, y1, x2, y2]);
  }
  for (let i = 0; i < nOut; i++) {
    const x = r(), y = r(), a = r() * Math.PI, l = 0.05 + 0.2 * r();
    segs.push([x, y, x + Math.cos(a) * l, y + Math.sin(a) * l]);
  }
  return { vp, segs };
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export async function run(cv) {
  const TRIALS = 200, NIN = 25, NOISE = 0.4;
  const OUT = [0, 25, 75, 150];
  const table = {};
  for (const nOut of OUT) {
    const r = rng(1234 + nOut);
    const errs = { lsq: [], ransac: [] };
    for (let t = 0; t < TRIALS; t++) {
      const { vp, segs } = makeScene(r, NIN, nOut, NOISE);
      // (a) plain least squares on all segments
      errs.lsq.push(dist(refineLeastSquares(segs, [0.5, 0.5]), vp));
      // (b) RANSAC + least-squares refinement of the inliers (what the app does)
      const rs = ransacVanishingPoint(segs, { iters: 1500, tolDeg: 1.5, seed: 7 + t });
      errs.ransac.push(rs ? dist(rs.point, vp) : 9);
    }
    table[nOut] = Object.fromEntries(Object.entries(errs).map(([k, v]) => [k, { median: round(median(v), 4), success: round(v.filter((e) => e < 0.02).length / v.length, 3) }]));
    table[nOut].outlierShare = round(nOut / (nOut + NIN), 2);
  }
  // the real painting: same settings as tools/build-derived.mjs (figures excluded, eroded; region = rough back wall)
  let real = null;
  try {
    const doc = JSON.parse(await readFile(`${ROOT}assets/artworks/las-meninas/motifs.json`, 'utf8'));
    const rgb = await loadRgb(cv, 'las-meninas');
    const W = rgb.cols, H = rgb.rows;
    const lab = await loadLabels('las-meninas', W, H);
    const allowBuf = new Uint8Array(lab.length);
    for (let i = 0; i < lab.length; i++) { const m = doc.motifs[lab[i] - 1]; allowBuf[i] = m && (m.layer ?? 2) <= 1 ? 0 : 255; }
    const allow = matFromBuffer(cv, allowBuf, W, H, 1);
    const ke = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(41, 41)); cv.erode(allow, allow, ke); ke.delete();
    const segs = detectSegments(cv, rgb, { allow, canny: [25, 75], thresh: 35, minLen: 0.04 });
    allow.delete();
    const obl = obliqueSegments(segs);
    const bw = doc.tip.backWall;
    const region = { x0: bw[0] * W, y0: bw[1] * H, x1: bw[2] * W, y1: bw[3] * H };
    const rs = ransacVanishingPoint(obl, { region, tolDeg: 1.2 });
    const vp = rs ? [rs.point[0] / W, rs.point[1] / H] : null;
    const hint = doc.tip.vpHint;
    real = {
      segments: segs.length, obliqueSegments: obl.length, inliers: rs?.inliers.length ?? 0, neededInliers: doc.tip.minInliers ?? 8,
      accepted: (rs?.inliers.length ?? 0) >= (doc.tip.minInliers ?? 8),
      ransacVP: vp ? vp.map((v) => round(v, 3)) : null, handPlacedHint: hint,
      distanceToHint: vp ? round(dist(vp, hint), 3) : null,
    };
    rgb.delete();
  } catch (e) { real = { error: String(e.message ?? e) }; }
  return { metric: 'distance of the estimate to the true VP (image-width units); success = < 0.02', trials: TRIALS, inlierSegments: NIN, angularNoiseDeg: NOISE, table, real, summary: { table, real } };
}
