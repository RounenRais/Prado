// Virtual restoration (classical image processing; every step is labelled a SIMULATION in the UI).
//   1. craquelure: dark thin ridges found with a multi-scale Hessian line filter (Frangi-style), kept only where
//      their depth is small (cracks are subtle; drawn contours are not), hysteresis + component filtering;
//   2. the cracks are removed with cv.inpaint (Telea) on the thin mask only;
//   3. varnish: aged varnish is a yellow filter. A white-balance gain is estimated with the Shades-of-Gray
//      illuminant estimate (Minkowski p-norm, Finlayson & Trezzi 2004) on the picture, applied per channel in linear
//      RGB at partial strength. It illustrates the effect; it does NOT recover the real original colours.
import { scope, cloneMat } from '../../cv/matUtils.js';

export const RESTORE2_OPS = [
  'cvtColor(RGB→Lab) → L', 'GaussianBlur + Sobel (Hessian Ixx, Iyy, Ixy), 2 scales', 'closed-form eigenvalues → ridge/blob ratio',
  'hysteresis threshold + connectedComponentsWithStats', 'medianBlur (local depth test)', 'dilate', 'inpaint(INPAINT_TELEA)',
  'Shades-of-Gray gain in linear RGB (p = 6)',
];

/** Dark, thin, shallow lines (craquelure) as a CV_8UC1 mask (255 = crack). Caller deletes. */
export function detectCracks(cv, rgb, { sigmas = [1.0, 1.7], highPct = 0.985, lowFrac = 0.45, minArea = 18, maxDepth = 34, minDepth = 3, beta = 0.5, edgePct = 0.9, edgeGrow = 7, minResponse = 2.5 } = {}) {
  return scope((track, keep) => {
    const W = rgb.cols, H = rgb.rows, N = W * H;
    const lab = track(new cv.Mat()); cv.cvtColor(rgb, lab, cv.COLOR_RGB2Lab);
    const ch = track(new cv.MatVector()); cv.split(lab, ch);
    const L8 = track(ch.get(0));
    const Lf = track(new cv.Mat()); L8.convertTo(Lf, cv.CV_32F);
    const resp = new Float32Array(N);
    for (const s of sigmas) {
      const g = track(new cv.Mat()); cv.GaussianBlur(Lf, g, new cv.Size(0, 0), s);
      const xx = track(new cv.Mat()), yy = track(new cv.Mat()), xy = track(new cv.Mat());
      cv.Sobel(g, xx, cv.CV_32F, 2, 0, 3); cv.Sobel(g, yy, cv.CV_32F, 0, 2, 3); cv.Sobel(g, xy, cv.CV_32F, 1, 1, 3);
      const a = xx.data32F, b = yy.data32F, c = xy.data32F, s2 = s * s / 8;     // Sobel 3×3 second derivative has gain 8
      for (let i = 0; i < N; i++) {
        const dxx = a[i] * s2, dyy = b[i] * s2, dxy = c[i] * s2 / 1;            // scale-normalised
        const m = (dxx + dyy) / 2, d = Math.sqrt(((dxx - dyy) / 2) ** 2 + dxy * dxy);
        const l1 = m + d, l2 = m - d;                                            // l1 ≥ l2; dark line: l1 ≫ 0, |l2| small
        if (l1 <= 0) continue;
        const rb = Math.abs(l2) / l1;
        const r = l1 * Math.exp(-(rb * rb) / (2 * beta * beta));
        if (r > resp[i]) resp[i] = r;
      }
    }
    // depth test: a crack is only a few grey levels darker than its surroundings
    const med = track(new cv.Mat()); cv.medianBlur(L8, med, 9);
    const depth = new Float32Array(N); for (let i = 0; i < N; i++) depth[i] = med.data[i] - L8.data[i];
    // painted contours (eyes, lips, folds, figure outlines) are strong edges, craquelure is not: keep the ridge
    // response only away from the strongest 10 % of gradient magnitudes (grown by a few pixels)
    const gs = track(new cv.Mat()); cv.GaussianBlur(Lf, gs, new cv.Size(0, 0), 2.0);
    const gx = track(new cv.Mat()), gy = track(new cv.Mat()), mag = track(new cv.Mat());
    cv.Sobel(gs, gx, cv.CV_32F, 1, 0, 3); cv.Sobel(gs, gy, cv.CV_32F, 0, 1, 3); cv.magnitude(gx, gy, mag);
    const magSorted = Float32Array.from(mag.data32F).sort();
    const eThr = magSorted[Math.floor(edgePct * (N - 1))];
    const strong = track(new cv.Mat(H, W, cv.CV_8UC1));
    for (let i = 0; i < N; i++) strong.data[i] = mag.data32F[i] >= eThr ? 255 : 0;
    cv.dilate(strong, strong, track(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(edgeGrow, edgeGrow))));
    for (let i = 0; i < N; i++) if (strong.data[i]) resp[i] = 0;
    const sorted = Float32Array.from(resp).sort();
    const hi = Math.max(minResponse, sorted[Math.floor(highPct * (N - 1))]), lo = hi * lowFrac;   // absolute floor: no cracks where there are none
    const lowMask = track(new cv.Mat(H, W, cv.CV_8UC1)), highMask = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const ok = depth[i] >= minDepth && depth[i] <= maxDepth;
      lowMask.data[i] = ok && resp[i] >= lo ? 255 : 0;
      highMask[i] = ok && resp[i] >= hi ? 1 : 0;
    }
    // hysteresis via connected components of the low mask
    const labels = track(new cv.Mat()), stats = track(new cv.Mat()), cents = track(new cv.Mat());
    const n = cv.connectedComponentsWithStats(lowMask, labels, stats, cents, 8);
    const keepLab = new Uint8Array(n);
    const lab32 = labels.data32S;
    for (let i = 0; i < N; i++) if (highMask[i] && lab32[i] > 0) keepLab[lab32[i]] = 1;
    for (let k = 1; k < n; k++) if (stats.intAt(k, 4) < minArea) keepLab[k] = 0;      // CC_STAT_AREA = 4
    const out = new cv.Mat(H, W, cv.CV_8UC1);
    for (let i = 0; i < N; i++) out.data[i] = keepLab[lab32[i]] ? 255 : 0;
    const k3 = track(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(3, 3)));
    cv.dilate(out, out, k3);
    return keep(out);
  });
}

/** Remove the masked cracks (Telea inpainting on the thin mask). Returns a new CV_8UC3 Mat. */
export function removeCracks(cv, rgb, mask, radius = 3) {
  const out = new cv.Mat();
  cv.inpaint(rgb, mask, out, radius, cv.INPAINT_TELEA);
  return out;
}

/** Partial white balance by the Shades-of-Gray estimate (p-norm of linear RGB). Returns { mat, gains }. */
export function varnishCorrect(cv, rgb, { p = 6, strength = 0.6 } = {}) {
  const N = rgb.rows * rgb.cols, d = rgb.data;
  const lin = (v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  const lut = new Float32Array(256); for (let v = 0; v < 256; v++) lut[v] = lin(v);
  const acc = [0, 0, 0];
  for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) acc[c] += lut[d[3 * i + c]] ** p;
  const e = acc.map((a) => (a / N) ** (1 / p));
  const mean = (e[0] + e[1] + e[2]) / 3;
  const gains = e.map((v) => 1 + strength * (mean / Math.max(1e-6, v) - 1));
  const out = new cv.Mat(rgb.rows, rgb.cols, cv.CV_8UC3);
  const o = out.data;
  const enc = (x) => { x = x < 0 ? 0 : x > 1 ? 1 : x; return 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055); };
  // keep the overall brightness: renormalise so the mean luminance stays the same
  const gn = (gains[0] * 0.2126 + gains[1] * 0.7152 + gains[2] * 0.0722);
  for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) o[3 * i + c] = enc(lut[d[3 * i + c]] * gains[c] / gn);
  return { mat: out, gains: gains.map((g) => +(g / gn).toFixed(3)) };
}
