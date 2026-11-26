// The brightest light source of a painting, found with classical operations:
// luminance -> Gaussian blur -> threshold at a high percentile ->
// connectedComponentsWithStats -> brightest sizeable component ->
// centroid from image moments. Used as the origin of the screen-space
// god rays inside the painting.
import { scope } from '../cv/matUtils.js';

export const LIGHT_OPS = ['cvtColor(RGB→GRAY)', 'GaussianBlur(σ ≈ 0.4 % of width)', 'setTo(0, figure masks)', 'threshold(top 1.5 % luminance)',
  'morphologyEx(OPEN, CLOSE)', 'connectedComponentsWithStats', 'mean (brightest region)', 'moments (centroid)'];

/** Value at the q-quantile of an 8-bit buffer (histogram). Pure. */
export function quantile8(data, q) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i++) hist[data[i]]++;
  const target = q * data.length;
  let acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= target) return v; }
  return 255;
}

/**
 * @param cv  OpenCV.js
 * @param rgb CV_8UC3 image
 * @param opts.allow optional CV_8UC1 mask (same size as rgb): only non-zero pixels may
 *        be a light source (the figures are excluded, except motifs that emit light)
 * @returns {{x, y, area, threshold, mean, components}} x/y normalised [0..1]
 */
export function findLightSource(cv, rgb, { top = 0.015, work = 512, allow = null } = {}) {
  return scope((track) => {
    const s = Math.min(1, work / Math.max(rgb.cols, rgb.rows));
    const small = track(new cv.Mat());
    cv.resize(rgb, small, new cv.Size(Math.round(rgb.cols * s), Math.round(rgb.rows * s)), 0, 0, cv.INTER_AREA);
    const gray = track(new cv.Mat());
    cv.cvtColor(small, gray, cv.COLOR_RGB2GRAY);
    const sigma = Math.max(1, small.cols * 0.004);
    cv.GaussianBlur(gray, gray, new cv.Size(0, 0), sigma);
    if (allow) {
      const a = track(new cv.Mat());
      cv.resize(allow, a, new cv.Size(small.cols, small.rows), 0, 0, cv.INTER_NEAREST);
      const inv = track(new cv.Mat());
      cv.bitwise_not(a, inv);
      gray.setTo(new cv.Scalar(0), inv);   // excluded pixels can never pass the threshold
    }
    const vals = allow ? gray.data.filter((v) => v > 0) : gray.data;
    // high percentile, but never below 75 % of the brightest allowed value (a small
    // lamp in a dark room must not drown in a threshold set by the room itself)
    let vmax = 0;
    for (let i = 0; i < vals.length; i++) if (vals[i] > vmax) vmax = vals[i];
    const thr = Math.max(1, Math.min(254, Math.max(quantile8(vals, 1 - top), Math.round(0.75 * vmax))));
    const bin = track(new cv.Mat());
    cv.threshold(gray, bin, thr - 1, 255, cv.THRESH_BINARY);
    const k = track(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(3, 3)));
    cv.morphologyEx(bin, bin, cv.MORPH_OPEN, k);
    const k5 = track(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(7, 7)));
    cv.morphologyEx(bin, bin, cv.MORPH_CLOSE, k5);   // merge the pieces of one lamp/window
    const labels = track(new cv.Mat()), stats = track(new cv.Mat()), cents = track(new cv.Mat());
    const n = cv.connectedComponentsWithStats(bin, labels, stats, cents, 8, cv.CV_32S);
    let best = -1, bestScore = -1, bestMean = 0;
    for (let i = 1; i < n; i++) {
      const area = stats.intAt(i, cv.CC_STAT_AREA);
      const m = track(new cv.Mat());
      const lo = track(new cv.Mat(labels.rows, labels.cols, cv.CV_32SC1, new cv.Scalar(i)));
      cv.compare(labels, lo, m, cv.CMP_EQ);
      const mean = cv.mean(gray, m)[0];
      // the brightest sizeable region wins (specks below 0.05 % of the image are ignored)
      const score = area >= 0.0005 * small.cols * small.rows ? mean : -1;
      if (score > bestScore) { bestScore = score; best = i; bestMean = mean; }
    }
    if (best < 0) return { x: 0.5, y: 0.3, area: 0, threshold: thr, mean: 0, components: 0 };
    const mask = track(new cv.Mat());
    const lo = track(new cv.Mat(labels.rows, labels.cols, cv.CV_32SC1, new cv.Scalar(best)));
    cv.compare(labels, lo, mask, cv.CMP_EQ);
    const mo = cv.moments(mask, true);
    return {
      x: mo.m10 / mo.m00 / small.cols,
      y: mo.m01 / mo.m00 / small.rows,
      area: stats.intAt(best, cv.CC_STAT_AREA) / (small.cols * small.rows),
      threshold: thr, mean: bestMean, components: n - 1,
    };
  });
}
