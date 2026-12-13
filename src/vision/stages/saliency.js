// "Where does the eye go?": a classical, model-free saliency map.
//
// Itti–Koch–Niebur style centre–surround contrast, simplified to what plain
// OpenCV can do: for each Lab channel, |G(σ_centre) − G(σ_surround)| over a few
// scale pairs, every map normalised by (max − mean)² so that a map with one
// strong peak counts more than one with many equal ones, summed, blurred.
// No learning, no training data, no generated image: the result is computed from
// the painting alone and is a *proxy* for attention, not a measured gaze.
import { scope, fitLongSide } from '../../cv/matUtils.js';

export const SALIENCY_OPS = [
  'resize (INTER_AREA) → 384 px', 'cvtColor(RGB→Lab)', 'convertTo(CV_32F)', 'split',
  'GaussianBlur (σ 1.5, 3 vs 8, 16, 32)', 'absdiff', 'minMaxLoc + mean (map weight (max−mean)²)',
  'add / addWeighted', 'GaussianBlur', 'normalize → 8 bit',
];

/** Centre and surround σ (pixels of the 384 px working image). */
export const SALIENCY_SCALES = { centre: [1.5, 3], surround: [8, 16, 32] };

/**
 * @param cv OpenCV.js module
 * @param rgb CV_8UC3 RGB Mat
 * @returns new CV_8UC1 Mat (0..255, 255 = most salient), long side `side` px (caller deletes)
 */
export function saliencyMap(cv, rgb, { side = 384, colourWeight = 1.0, scales = SALIENCY_SCALES, smooth: smoothFrac = 0.02 } = {}) {
  return scope((track, keep) => {
    const small = track(fitLongSide(cv, rgb, side, cv.INTER_AREA));
    const lab = track(new cv.Mat());
    cv.cvtColor(small, lab, cv.COLOR_RGB2Lab);
    const f = track(new cv.Mat());
    lab.convertTo(f, cv.CV_32FC3, 1 / 255);
    const ch = track(new cv.MatVector());
    cv.split(f, ch);

    const total = track(cv.Mat.zeros(small.rows, small.cols, cv.CV_32FC1));
    const blur = (m, s) => { const o = track(new cv.Mat()); cv.GaussianBlur(m, o, new cv.Size(0, 0), s); return o; };

    for (let c = 0; c < 3; c++) {
      const plane = track(ch.get(c));
      const w = c === 0 ? 1.0 : colourWeight;      // lightness, then the two colour axes
      for (const sc of scales.centre) {
        const centre = blur(plane, sc);
        for (const ss of scales.surround) {
          const surround = blur(plane, ss);
          const d = track(new cv.Mat());
          cv.absdiff(centre, surround, d);
          const mm = cv.minMaxLoc(d);
          if (mm.maxVal < 1e-6) continue;
          const mean = cv.mean(d)[0];
          const weight = ((mm.maxVal - mean) / mm.maxVal) ** 2 * w;   // N(): promote maps with a single strong peak
          cv.addWeighted(total, 1, d, weight / mm.maxVal, 0, total);
        }
      }
    }
    const smooth = blur(total, Math.max(side * smoothFrac, 3));
    const out = keep(new cv.Mat());
    cv.normalize(smooth, smooth, 0, 255, cv.NORM_MINMAX);
    smooth.convertTo(out, cv.CV_8UC1);
    return out;
  });
}

/**
 * How well does the map concentrate on the picture's subject?
 *  enrichment = (share of saliency mass inside the figure masks) / (share of the area they cover)
 * 1.0 = no better than uniform; > 1 = attention gravitates to the figures.
 * Pure: works on plain arrays so it is unit-testable and runs in Node and the browser.
 * @param {Uint8Array} sal   saliency, w*h
 * @param {Uint8Array} inFigure  1 where a figure (layer 0/1 motif) is, w*h
 */
export function saliencyStats(sal, inFigure, w, h) {
  let mass = 0, massIn = 0, area = 0, peak = -1, px = 0, py = 0;
  const hist = new Uint32Array(256);
  for (let i = 0; i < sal.length; i++) {
    const s = sal[i];
    mass += s; hist[s]++;
    if (inFigure[i]) { massIn += s; area++; }
    if (s > peak) { peak = s; px = i % w; py = (i / w) | 0; }
  }
  // threshold of the top 5 % of pixels
  let acc = 0, thr = 255;
  for (; thr > 0; thr--) { acc += hist[thr]; if (acc >= 0.05 * sal.length) break; }
  let topN = 0, topIn = 0, cx = 0, cy = 0;
  for (let i = 0; i < sal.length; i++) {
    if (sal[i] >= thr) { topN++; cx += i % w; cy += (i / w) | 0; if (inFigure[i]) topIn++; }
  }
  const areaFrac = area / sal.length;
  return {
    figureAreaFraction: +areaFrac.toFixed(4),
    massFractionInFigures: +(massIn / mass).toFixed(4),
    enrichment: areaFrac > 0 ? +((massIn / mass) / areaFrac).toFixed(3) : null,
    top5InFigures: +(topIn / Math.max(1, topN)).toFixed(4),
    peak: [+(px / w).toFixed(3), +(py / h).toFixed(3)],
    peakInFigure: !!inFigure[py * w + px],
    top5Centroid: [+(cx / Math.max(1, topN) / w).toFixed(3), +(cy / Math.max(1, topN) / h).toFixed(3)],
  };
}

/** Centre-bias baseline: a Gaussian blob in the middle (σ = 0.25 of the size), the classic "no model" saliency prior. */
export function centreBiasMap(w, h, sigma = 0.25) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (x / w - 0.5) / sigma, dy = (y / h - 0.5) / sigma;
    out[y * w + x] = Math.round(255 * Math.exp(-0.5 * (dx * dx + dy * dy)));
  }
  return out;
}
