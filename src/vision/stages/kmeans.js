// Stage 2 — "painting in reverse": colour quantisation with cv.kmeans.
// Lower k + stronger edge-preserving smoothing = the picture "un-paints"
// itself into flat colour masses, roughly like an early lay-in.
import { scope, fitLongSide } from '../../cv/matUtils.js';

/** The four levels shown during the transition (k, smoothing strength). */
export const KMEANS_LEVELS = [
  { k: 64, bilateralPasses: 1, sigmaColor: 20, median: 3 },
  { k: 16, bilateralPasses: 2, sigmaColor: 40, median: 5 },
  { k: 8, bilateralPasses: 3, sigmaColor: 60, median: 7 },
  { k: 4, bilateralPasses: 4, sigmaColor: 80, median: 9 },
];

export const kmeansOps = (lvl) => [
  `bilateralFilter ×${lvl.bilateralPasses} (σc=${lvl.sigmaColor})`,
  'cvtColor(RGB→Lab)',
  `kmeans(k=${lvl.k}, KMEANS_PP_CENTERS)`,
  'nearest-centre labelling',
  `medianBlur(${lvl.median}) on labels`,
];

/**
 * Quantise an RGB image to `k` colours.
 * cv.kmeans is fitted on a downscaled copy (≤ sampleSide px, for speed);
 * every full-resolution pixel is then assigned to its nearest centre in Lab.
 * @returns { mat: CV_8UC3 RGB (caller deletes), centers: number[][] (Lab) }
 */
export function quantize(cv, rgb, { k, bilateralPasses = 1, sigmaColor = 30, median = 5, sampleSide = 360, attempts = 2 }) {
  return scope((track, keep) => {
    // 1) edge-preserving smoothing (bilateral needs 8UC3, which we have)
    let smooth = track(rgb.clone());
    for (let i = 0; i < bilateralPasses; i++) {
      const tmp = track(new cv.Mat());
      cv.bilateralFilter(smooth, tmp, 9, sigmaColor, 7, cv.BORDER_DEFAULT);
      smooth = tmp;
    }
    const lab = track(new cv.Mat());
    cv.cvtColor(smooth, lab, cv.COLOR_RGB2Lab);

    // 2) fit k-means on a small sample (rows = pixels, 3 float columns)
    const small = track(fitLongSide(cv, lab, sampleSide));
    const samplesF = track(cv.matFromArray(small.rows * small.cols, 3, cv.CV_32F, Float32Array.from(small.data)));
    const labels = track(new cv.Mat());
    const centersM = track(new cv.Mat());
    const criteria = new cv.TermCriteria(cv.TermCriteria_EPS + cv.TermCriteria_MAX_ITER, 30, 0.5);
    cv.kmeans(samplesF, k, labels, criteria, attempts, cv.KMEANS_PP_CENTERS, centersM);
    const centers = [];
    for (let i = 0; i < k; i++) {
      centers.push([centersM.floatAt(i, 0), centersM.floatAt(i, 1), centersM.floatAt(i, 2)]);
    }
    // order centres by lightness so label indices are ordinal (see step 4)
    centers.sort((a, b) => a[0] - b[0]);

    // 3) label every full-resolution pixel with its nearest centre
    const lbl = track(new cv.Mat(lab.rows, lab.cols, cv.CV_8UC1));
    assignNearest(lab.data, lbl.data, centers);

    // 4) median filter on the LABEL image removes isolated speckles. Filtering
    //    labels (not the 3 colour channels separately) guarantees the output
    //    only contains the k centre colours.
    const med = track(new cv.Mat());
    cv.medianBlur(lbl, med, median);
    const q = track(new cv.Mat(lab.rows, lab.cols, cv.CV_8UC3));
    const md = med.data, qd = q.data;
    for (let i = 0, j = 0; i < md.length; i++, j += 3) {
      const c = centers[md[i]];
      qd[j] = c[0]; qd[j + 1] = c[1]; qd[j + 2] = c[2];
    }
    const out = keep(new cv.Mat());
    cv.cvtColor(q, out, cv.COLOR_Lab2RGB);
    return { mat: out, centers };
  });
}

/**
 * For each 3-channel pixel in `src`, write the index of the nearest centre
 * into `labels` (one byte per pixel). Pure function (works on any
 * Uint8Array). Uses a cache because paintings have many repeated colours.
 */
export function assignNearest(src, labels, centers) {
  const cache = new Map();
  const k = centers.length;
  for (let i = 0; i < src.length; i += 3) {
    const a = src[i], b = src[i + 1], c = src[i + 2];
    const key = (a << 16) | (b << 8) | c;
    let best = cache.get(key);
    if (best === undefined) {
      let bd = Infinity; best = 0;
      for (let j = 0; j < k; j++) {
        const ce = centers[j];
        const d = (a - ce[0]) ** 2 + (b - ce[1]) ** 2 + (c - ce[2]) ** 2;
        if (d < bd) { bd = d; best = j; }
      }
      cache.set(key, best);
    }
    labels[i / 3] = best;
  }
}
