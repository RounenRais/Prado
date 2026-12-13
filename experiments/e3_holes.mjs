// E3: background-plate filling (the holes the cut-out figures leave behind). Self-supervised test: the
// shapes of the real figure polygons are moved onto figure-free parts of the SAME painting, the pixels
// under them are hidden, each method fills them, and the result is compared with the hidden ground truth
// (PSNR / SSIM over the hole, and the ratio of local high-frequency energy, 1.0 = same texture as the original).
// A hole this large cannot be restored exactly; the numbers rank the methods, they do not measure "truth".
import { IDS, loadRgb, loadMotifs, loadLabels, ssimMap, psnr, mean, median, round } from './lib.mjs';
import { polygonMask, scope, cloneMat, copyMasked } from '../src/cv/matUtils.js';
import { pushPullFill, mirrorDetail, inpaintBackground } from '../src/vision/layers.js';

const SIDE = 800, HOLES_PER_ART = 3;

export const METHODS = {
  telea: 'cv.inpaint (Telea)',
  navierStokes: 'cv.inpaint (Navier–Stokes)',
  pushPull: 'push-pull (pyramid) fill',
  pushPullMirror: 'push-pull + mirrored detail',
  full: 'ours: push-pull + mirrored detail + Telea seam',
};

function fill(cv, method, rgb, hole) {
  if (method === 'telea' || method === 'navierStokes') {
    const out = new cv.Mat();
    cv.inpaint(rgb, hole, out, 5, method === 'telea' ? cv.INPAINT_TELEA : cv.INPAINT_NS);
    return out;
  }
  if (method === 'full') return inpaintBackground(cv, rgb, hole);
  return scope((track, keep) => {
    const f = track(pushPullFill(cv, rgb, hole));
    const f8 = track(new cv.Mat()); f.convertTo(f8, cv.CV_8UC3, 255);
    if (method === 'pushPullMirror') mirrorDetail(cv, rgb, f8, hole);
    const out = keep(cloneMat(rgb));
    copyMasked(f8, out, hole);
    return out;
  });
}

function hfEnergy(cv, gray, mask) {            // mean |Laplacian| inside the hole
  return scope((track) => {
    const l = track(new cv.Mat()); cv.Laplacian(gray, l, cv.CV_32F, 3);
    const d = l.data32F; let s = 0, n = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i]) { s += Math.abs(d[i]); n++; }
    return n ? s / n : 0;
  });
}

export async function run(cv) {
  const rows = [];
  for (const id of IDS) {
    const rgb = await loadRgb(cv, id, SIDE);
    const W = rgb.cols, H = rgb.rows;
    const motifs = (await loadMotifs(id)).motifs;
    const lab = await loadLabels(id, W, H);
    // figure-occupied pixels (layer 0/1 motifs), dilated, are off limits for the moved holes
    const fig = new cv.Mat(H, W, cv.CV_8UC1);
    for (let i = 0; i < lab.length; i++) { const m = motifs[lab[i] - 1]; fig.data[i] = m && (m.layer ?? 2) <= 1 ? 255 : 0; }
    const figD = new cv.Mat(); cv.dilate(fig, figD, cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(9, 9)));
    const shapes = motifs.filter((m) => (m.layer ?? 2) <= 1).sort((a, b) => b.polygon.length - a.polygon.length).slice(0, 6);
    const gray = new cv.Mat(); cv.cvtColor(rgb, gray, cv.COLOR_RGB2GRAY);
    let made = 0;
    for (const m of shapes) {
      if (made >= HOLES_PER_ART) break;
      const xs = m.polygon.map((p) => p[0]), ys = m.polygon.map((p) => p[1]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      let chosen = null;
      // scan candidate centres on a coarse grid, deterministic order
      outer: for (let gy = 0.12; gy <= 0.9; gy += 0.06) for (let gx = 0.1; gx <= 0.92; gx += 0.06) {
        const sh = m.polygon.map(([x, y]) => [x - cx + gx, y - cy + gy]);
        if (sh.some(([x, y]) => x < 0.02 || x > 0.98 || y < 0.02 || y > 0.98)) continue;
        const mask = polygonMask(cv, sh, W, H);
        let bad = 0, n = 0;
        for (let i = 0; i < mask.data.length; i++) if (mask.data[i]) { n++; if (figD.data[i]) bad++; }
        if (n > 0 && bad === 0 && n / (W * H) > 0.015) { chosen = mask; break outer; }
        mask.delete();
      }
      if (!chosen) continue;
      made++;
      const holeFrac = cv.countNonZero(chosen) / (W * H);
      const masked = new Uint8Array(chosen.data);
      const gtE = hfEnergy(cv, gray, masked);
      const row = { id, motif: m.id, holeFraction: round(holeFrac, 4), methods: {} };
      for (const meth of Object.keys(METHODS)) {
        const t0 = performance.now();
        const out = fill(cv, meth, rgb, chosen);
        const ms = performance.now() - t0;
        const og = new cv.Mat(); cv.cvtColor(out, og, cv.COLOR_RGB2GRAY);
        const sm = ssimMap(cv, gray, og);
        let s = 0, n = 0; for (let i = 0; i < masked.length; i++) if (masked[i]) { s += sm.data32F[i]; n++; }
        row.methods[meth] = {
          psnr: round(psnr(rgb, out, masked), 2), ssim: round(s / n, 4),
          textureRatio: round(hfEnergy(cv, og, masked) / gtE, 3), ms: Math.round(ms),
        };
        out.delete(); og.delete(); sm.delete();
      }
      rows.push(row);
      chosen.delete();
    }
    fig.delete(); figD.delete(); gray.delete(); rgb.delete();
  }
  const summary = {};
  for (const meth of Object.keys(METHODS)) {
    const v = (k) => rows.map((r) => r.methods[meth][k]);
    summary[meth] = {
      psnr: round(mean(v('psnr')), 2), ssim: round(mean(v('ssim')), 4),
      textureRatio: round(median(v('textureRatio')), 3), textureError: round(mean(v('textureRatio').map((x) => Math.abs(1 - x))), 3), ms: Math.round(mean(v('ms'))),
      bestPsnr: rows.filter((r) => Object.entries(r.methods).sort((a, b) => b[1].psnr - a[1].psnr)[0][0] === meth).length,
    };
  }
  return { metric: 'PSNR/SSIM over the hole vs hidden ground truth; textureRatio = HF energy filled / original', side: SIDE, holes: rows.length, methods: METHODS, rows, summary };
}
