// Stage 3 — "underdrawing": an edge sketch computed from the painting, whose
// strokes are drawn progressively in an order derived from cv.findContours.
import { scope, ellipse } from '../../cv/matUtils.js';

export const SKETCH_OPS = [
  'cvtColor(RGB→GRAY)', 'CLAHE(2.0, 8×8)', 'bilateralFilter',
  'Canny (auto thresholds from median)', 'Sobel |∇| + keep strongest 6 %',
  'Zhang–Suen thinning (morphological skeleton)', 'connectedComponentsWithStats (remove specks)',
  'findContours(RETR_LIST, CHAIN_APPROX_NONE) → stroke order', 'dilate (time propagation)', 'GaussianBlur (anti-aliased line)',
];

/**
 * Canny thresholds from the median grey level (a common heuristic):
 * lower = max(0, (1-σ)·median), upper = min(255, (1+σ)·median). Pure function.
 */
export function autoCannyThresholds(gray, sigma = 0.33) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  let acc = 0, med = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= gray.length / 2) { med = v; break; } }
  return [Math.max(0, Math.round((1 - sigma) * med)), Math.min(255, Math.round((1 + sigma) * med))];
}

/**
 * Zhang–Suen thinning (1984) on a binary image (non-zero = foreground).
 * Iteratively peels boundary pixels until only a 1-px skeleton remains.
 * Operates in place on a Uint8Array of size w*h; returns the same array (0/255).
 * Pure function — OpenCV.js 4.x has no ximgproc.thinning, so we implement it.
 */
export function zhangSuenThin(img, w, h) {
  for (let i = 0; i < img.length; i++) img[i] = img[i] ? 1 : 0;
  const toDel = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      toDel.length = 0;
      for (let y = 1; y < h - 1; y++) {
        const r = y * w;
        for (let x = 1; x < w - 1; x++) {
          const i = r + x;
          if (!img[i]) continue;
          // neighbours P2..P9, clockwise from north
          const p2 = img[i - w], p3 = img[i - w + 1], p4 = img[i + 1], p5 = img[i + w + 1];
          const p6 = img[i + w], p7 = img[i + w - 1], p8 = img[i - 1], p9 = img[i - w - 1];
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;
          const A = (!p2 && p3) + (!p3 && p4) + (!p4 && p5) + (!p5 && p6)
                  + (!p6 && p7) + (!p7 && p8) + (!p8 && p9) + (!p9 && p2);
          if (A !== 1) continue;
          if (pass === 0 ? (p2 * p4 * p6 || p4 * p6 * p8) : (p2 * p4 * p8 || p2 * p6 * p8)) continue;
          toDel.push(i);
        }
      }
      for (const i of toDel) img[i] = 0;
      if (toDel.length) changed = true;
    }
  }
  for (let i = 0; i < img.length; i++) img[i] = img[i] ? 255 : 0;
  return img;
}

/**
 * Stroke schedule: each contour gets a time slot proportional to sqrt(length)
 * (long outlines are drawn first and take longer, but tiny strokes still get
 * a visible share). Within a contour, time advances along its points.
 * Pure function. contours: array of point arrays [[x,y],...]
 * Returns array of { order, start, dur } aligned with input indices.
 */
export function strokeSchedule(lengths) {
  const idx = lengths.map((L, i) => i).sort((a, b) => lengths[b] - lengths[a]);
  const weights = lengths.map((L) => Math.sqrt(Math.max(1, L)));
  const total = weights.reduce((s, x) => s + x, 0) || 1;
  const out = new Array(lengths.length);
  let acc = 0;
  idx.forEach((i, order) => {
    out[i] = { order, start: acc / total, dur: weights[i] / total };
    acc += weights[i];
  });
  return out;
}

/**
 * Build the underdrawing.
 * @param cv OpenCV.js
 * @param rgb CV_8UC3 Mat
 * @returns {{ edges: Mat (8UC1, 255 = line), strokes: Mat (8UC3: R=time, G=coverage, B=0), stats }}
 */
export function sketchStage(cv, rgb, { minComponent = 40, sobelKeep = 0.06, spread = 4, border = 8 } = {}) {
  return scope((track, keep) => {
    const W = rgb.cols, H = rgb.rows;
    const gray = track(new cv.Mat());
    cv.cvtColor(rgb, gray, cv.COLOR_RGB2GRAY);
    const clahe = track(new cv.CLAHE(2.0, new cv.Size(8, 8)));
    const eq = track(new cv.Mat());
    clahe.apply(gray, eq);
    const smooth = track(new cv.Mat());
    cv.bilateralFilter(eq, smooth, 9, 60, 9, cv.BORDER_DEFAULT);

    // (a) Canny with thresholds from the median
    const [lo, hi] = autoCannyThresholds(smooth.data);
    const canny = track(new cv.Mat());
    cv.Canny(smooth, canny, lo, hi, 3, true);

    // (b) Sobel gradient magnitude, keep the strongest `sobelKeep` fraction,
    //     then thin the thick ridges to 1-px lines (Zhang–Suen).
    const gx = track(new cv.Mat()), gy = track(new cv.Mat()), mag = track(new cv.Mat());
    cv.Sobel(smooth, gx, cv.CV_32F, 1, 0, 3);
    cv.Sobel(smooth, gy, cv.CV_32F, 0, 1, 3);
    cv.magnitude(gx, gy, mag);
    const mag8 = track(new cv.Mat());
    cv.normalize(mag, mag8, 0, 255, cv.NORM_MINMAX, cv.CV_8U);
    const thr = topFractionThreshold(mag8.data, sobelKeep);
    const strong = track(new cv.Mat());
    cv.threshold(mag8, strong, thr, 255, cv.THRESH_BINARY);
    zhangSuenThin(strong.data, W, H);

    // (c) combine, keep only components that are big enough to be "strokes"
    const k3 = track(ellipse(cv, 3));
    const merged = track(new cv.Mat());
    cv.bitwise_or(canny, strong, merged);           // Canny edges ∪ thinned Sobel ridges
    const labels = track(new cv.Mat()), stats = track(new cv.Mat()), cents = track(new cv.Mat());
    const n = cv.connectedComponentsWithStats(merged, labels, stats, cents, 8, cv.CV_32S);
    const keepComp = new Uint8Array(n);
    for (let i = 1; i < n; i++) keepComp[i] = stats.intAt(i, cv.CC_STAT_AREA) >= minComponent ? 1 : 0;
    const edges = keep(new cv.Mat(H, W, cv.CV_8UC1));
    const lab = labels.data32S;
    for (let i = 0; i < lab.length; i++) edges.data[i] = keepComp[lab[i]] ? 255 : 0;
    // the image border (photo edge / stretcher) is not part of the drawing
    const m = border;
    cv.rectangle(edges, new cv.Point(0, 0), new cv.Point(W - 1, H - 1), new cv.Scalar(0), 2 * m);

    // (d) stroke order from contours
    const contours = track(new cv.MatVector()), hier = track(new cv.Mat());
    cv.findContours(edges, contours, hier, cv.RETR_LIST, cv.CHAIN_APPROX_NONE);
    const lengths = [];
    for (let i = 0; i < contours.size(); i++) lengths.push(contours.get(i).rows);
    const sched = strokeSchedule(lengths);

    // time map: 255 = never drawn; drawn pixels get 1..254 (min over contours)
    const time = new Uint8Array(W * H).fill(255);
    for (let i = 0; i < contours.size(); i++) {
      const c = contours.get(i);
      const pts = c.data32S;
      const L = c.rows;
      const { start, dur } = sched[i];
      for (let j = 0; j < L; j++) {
        const x = pts[2 * j], y = pts[2 * j + 1];
        const t = 1 + Math.floor(253 * Math.min(1, start + dur * (j / L)));
        const p = y * W + x;
        if (t < time[p]) time[p] = t;
      }
      c.delete();
    }

    // Propagate each line's time to its neighbourhood (grey erosion = min
    // filter) so mip-mapped / bilinear sampling of the time map stays valid.
    const timeM = track(new cv.Mat(H, W, cv.CV_8UC1));
    timeM.data.set(time);
    const kSpread = track(ellipse(cv, 2 * spread + 1));
    const timeSpread = track(new cv.Mat());
    cv.erode(timeM, timeSpread, kSpread, new cv.Point(-1, -1), 2);

    // Coverage: the line itself, slightly thickened and anti-aliased.
    const thick = track(new cv.Mat());
    cv.dilate(edges, thick, k3);
    const cov = track(new cv.Mat());
    cv.GaussianBlur(thick, cov, new cv.Size(3, 3), 0.8);

    const zero = track(cv.Mat.zeros(H, W, cv.CV_8UC1));
    const vec = track(new cv.MatVector());
    vec.push_back(timeSpread); vec.push_back(cov); vec.push_back(zero);
    const strokes = keep(new cv.Mat());
    cv.merge(vec, strokes);

    return {
      edges, strokes,
      stats: { canny: [lo, hi], sobelThreshold: thr, components: n - 1, contours: lengths.length },
    };
  });
}

/** Value v such that `frac` of the pixels are >= v (pure function). */
export function topFractionThreshold(data, frac) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i++) hist[data[i]]++;
  let acc = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= frac * data.length) return v; }
  return 0;
}
