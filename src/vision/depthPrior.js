// Classical single-image depth for a painting, with NO learning: geometric priors fused and then made edge-aware.
//
//   1. ground-plane law: below the horizon row v_h, the depth of the floor at image row v is z ∝ 1/(v − v_h)
//      (camera at height h above a flat floor; Horry et al. 1997 and the same law the Tour-Into-the-Picture room uses);
//   2. figures stand on that floor: each figure mask (GrabCut) gets the depth of its lowest contact row, as a billboard;
//   3. everything at or above the horizon (sky, back wall) is far;
//   4. the fused map is snapped to the picture's real edges with the guided filter (He, Sun, Tang, TPAMI 2013),
//      guided by the painting's luminance, so depth steps coincide with figure outlines instead of cutting through them.
// Output depth is normalised 0 = nearest … 1 = farthest. It is a plausible 2.5D relief, not a measurement.
import { scope } from '../cv/matUtils.js';

export const DEPTH_OPS = [
  'ground-plane law z ∝ 1/(v − v_h)', 'figure masks (GrabCut labels) → contact-row depth', 'Gaussian-weighted fusion',
  'boxFilter ×(mean I, mean p, corr, var) → guided filter (r, ε)', 'normalize → 8 bit',
];

/** Normalised depth (0 near … 1 far) of the floor at image row v ∈ [0,1], horizon at vh. Pure. */
export function floorDepth(v, vh, { nearV = 1.0, farMargin = 0.025 } = {}) {
  if (v <= vh + farMargin) return 1;
  const z = 1 / (v - vh), zNear = 1 / (nearV - vh), zFar = 1 / farMargin;
  return Math.min(1, Math.max(0, Math.log(z / zNear) / Math.log(zFar / zNear)));
}

/** Guided filter (gray guide I, input p; both CV_32FC1 in [0,1]). Returns a new CV_32FC1 Mat. */
export function guidedFilter(cv, I, p, r, eps) {
  return scope((track, keep) => {
    const k = new cv.Size(2 * r + 1, 2 * r + 1), mean = (m) => { const o = track(new cv.Mat()); cv.boxFilter(m, o, -1, k, new cv.Point(-1, -1), true, cv.BORDER_REFLECT); return o; };
    const mul = (a, b) => { const o = track(new cv.Mat()); cv.multiply(a, b, o); return o; };
    const sub = (a, b) => { const o = track(new cv.Mat()); cv.subtract(a, b, o); return o; };
    const mI = mean(I), mp = mean(p), mIp = mean(mul(I, p)), mII = mean(mul(I, I));
    const covIp = sub(mIp, mul(mI, mp)), varI = sub(mII, mul(mI, mI));
    const den = track(new cv.Mat()); varI.convertTo(den, -1, 1, eps);
    const a = track(new cv.Mat()); cv.divide(covIp, den, a);
    const b = sub(mp, mul(a, mI));
    const ma = mean(a), mb = mean(b);
    const out = keep(new cv.Mat());
    const t = mul(ma, I); cv.add(t, mb, out);
    return out;
  });
}

/**
 * @param rgb CV_8UC3 (any size; work happens at this size)
 * @param labels Uint8Array w*h, motif index+1 (0 none) at the SAME size as rgb
 * @param motifs the artwork's motifs (layer 0/1 are figures)
 * @param opts.horizon v of the horizon (0..1) or null (no ground plane: the picture is shallow)
 * @returns { depth: CV_32FC1 Mat (0..1), stats }
 */
export function estimateDepth(cv, rgb, labels, motifs, { horizon = null, figureFloor = true, flatBase = 0.75, r = 10, eps = 2e-3, nearV = 1.0 } = {}) {
  const W = rgb.cols, H = rgb.rows, N = W * H;
  const base = new Float32Array(N);
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    const d = horizon == null ? flatBase : floorDepth(v, horizon, { nearV });
    for (let x = 0; x < W; x++) base[y * W + x] = d;
  }
  // figures: contact-row depth per motif (layer 0/1)
  const figs = [];
  motifs.forEach((m, k) => {
    if ((m.layer ?? 2) > 1) return;
    const id = k + 1;
    let ymax = -1, n = 0; const rows = new Uint32Array(H);
    for (let i = 0; i < N; i++) if (labels[i] === id) { rows[(i / W) | 0]++; n++; }
    if (n < 30) return;
    // lowest row holding a meaningful share of the mask (ignores stray pixels): 99th percentile of rows
    let acc = 0; for (let y = 0; y < H; y++) { acc += rows[y]; if (acc >= 0.985 * n) { ymax = y; break; } }
    const vFoot = (ymax + 0.5) / H;
    const d = horizon == null ? Math.max(0.05, flatBase - 0.35 - 0.1 * (m.layer === 0 ? 1 : 0)) : floorDepth(Math.min(1, vFoot + 0.02), horizon, { nearV });
    figs.push({ id: m.id, vFoot: +vFoot.toFixed(3), depth: +d.toFixed(3), layer: m.layer, depthFrom: m.depthFrom ?? null, _k: k });
  });
  // a figure that sits ON another (a rider on his horse) takes the depth of the thing it rests on (motif.depthFrom)
  for (const f of figs) { if (f.depthFrom) { const o = figs.find((q) => q.id === f.depthFrom); if (o) f.depth = Math.min(f.depth, o.depth); } }
  for (const f of figs) {
    const id = f._k + 1, add = f.layer === 1 ? 0.04 : 0;
    for (let i = 0; i < N; i++) if (labels[i] === id) base[i] = Math.min(base[i], f.depth + add);
    delete f._k;
  }
  const p = new cv.Mat(H, W, cv.CV_32FC1); p.data32F.set(base);
  const gray = new cv.Mat(); cv.cvtColor(rgb, gray, cv.COLOR_RGB2GRAY);
  const I = new cv.Mat(); gray.convertTo(I, cv.CV_32F, 1 / 255);
  const pre = new cv.Mat(); cv.GaussianBlur(p, pre, new cv.Size(0, 0), 1.5);      // tame the 1-px steps before filtering
  const depth = guidedFilter(cv, I, pre, r, eps);
  const d = depth.data32F; let lo = 1, hi = 0;
  for (let i = 0; i < N; i++) { if (d[i] < 0) d[i] = 0; else if (d[i] > 1) d[i] = 1; if (d[i] < lo) lo = d[i]; if (d[i] > hi) hi = d[i]; }
  p.delete(); gray.delete(); I.delete(); pre.delete();
  return { depth, stats: { horizon, figures: figs, min: +lo.toFixed(3), max: +hi.toFixed(3) } };
}
