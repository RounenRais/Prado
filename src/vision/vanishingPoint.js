// Vanishing point of a one-point-perspective room, classical CV only:
//   gray -> CLAHE -> Canny -> HoughLinesP -> drop near-horizontal/vertical
//   segments (those are parallel to the picture plane) -> RANSAC: the point
//   most segments converge to (angular test), refined by weighted least squares.
// Also refines a rough back-wall rectangle by snapping each edge to the
// strongest nearby horizontal / vertical Hough segment.
import { scope } from '../cv/matUtils.js';

export const VP_OPS = ['cvtColor(RGB→GRAY)', 'CLAHE', 'GaussianBlur', 'Canny', 'HoughLinesP',
  'angle filter (drop |θ| < 12° and > 78°)', 'RANSAC vanishing point (angular inliers)', 'weighted least squares refinement'];

/**
 * Line segments [x1, y1, x2, y2] (pixels of `rgb`), optionally only where
 * `allow` (CV_8UC1, same size) is non-zero (e.g. not on figures).
 */
export function detectSegments(cv, rgb, { allow = null, canny = [40, 120], minLen = 0.035, maxGap = 0.006, thresh = 40, clip = 2.5, tiles = 8 } = {}) {
  return scope((track) => {
    const gray = track(new cv.Mat());
    cv.cvtColor(rgb, gray, cv.COLOR_RGB2GRAY);
    const clahe = track(new cv.CLAHE(clip, new cv.Size(tiles, tiles)));
    clahe.apply(gray, gray);
    cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 1.2);
    const edges = track(new cv.Mat());
    cv.Canny(gray, edges, canny[0], canny[1]);
    if (allow) {
      cv.bitwise_and(edges, allow, edges);   // no edges on figures
    }
    const lines = track(new cv.Mat());
    const L = Math.max(rgb.cols, rgb.rows);
    cv.HoughLinesP(edges, lines, 1, Math.PI / 360, thresh, minLen * L, maxGap * L);
    const out = [];
    for (let i = 0; i < lines.rows; i++) {
      const d = lines.data32S.subarray(4 * i, 4 * i + 4);
      out.push([d[0], d[1], d[2], d[3]]);
    }
    return out;
  });
}

const segAngle = ([x1, y1, x2, y2]) => Math.atan2(y2 - y1, x2 - x1);
const segLen = ([x1, y1, x2, y2]) => Math.hypot(x2 - x1, y2 - y1);

/** Keep oblique segments only (receding edges); drop near-horizontal/vertical ones. Pure. */
export function obliqueSegments(segs, minDeg = 12, maxDeg = 78) {
  return segs.filter((s) => {
    let a = Math.abs(segAngle(s) * 180 / Math.PI) % 180;
    if (a > 90) a = 180 - a;
    return a >= minDeg && a <= maxDeg;
  });
}

/** Intersection of the infinite lines through two segments (null if parallel). Pure. */
export function intersect(a, b) {
  const [x1, y1, x2, y2] = a, [x3, y3, x4, y4] = b;
  const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(den) < 1e-9) return null;
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
  return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
}

/** Angle (rad) between a segment's direction and the direction from its midpoint to p. Pure. */
export function angularError(s, p) {
  const mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2;
  const a = segAngle(s), b = Math.atan2(p[1] - my, p[0] - mx);
  let d = Math.abs(a - b) % Math.PI;
  if (d > Math.PI / 2) d = Math.PI - d;
  return d;
}

/** Deterministic RNG for reproducible RANSAC. */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/**
 * RANSAC vanishing point: hypotheses = intersections of random segment
 * pairs, score = summed length of segments pointing at the hypothesis within
 * `tolDeg`. Only hypotheses inside `region` {x0, y0, x1, y1} are considered
 * (in a one-point-perspective box the VP lies on the back wall). Pure.
 */
export function ransacVanishingPoint(segs, { iters = 4000, tolDeg = 1.5, region = null, seed = 1 } = {}) {
  const tol = tolDeg * Math.PI / 180;
  const r = rng(seed);
  let best = null, bestScore = -1;
  if (segs.length < 2) return null;
  for (let it = 0; it < iters; it++) {
    const a = segs[Math.floor(r() * segs.length)], b = segs[Math.floor(r() * segs.length)];
    if (a === b) continue;
    const p = intersect(a, b);
    if (!p) continue;
    if (region && (p[0] < region.x0 || p[0] > region.x1 || p[1] < region.y0 || p[1] > region.y1)) continue;
    let score = 0;
    for (const s of segs) if (angularError(s, p) < tol) score += segLen(s);
    if (score > bestScore) { bestScore = score; best = p; }
  }
  if (!best) return null;
  const inliers = segs.filter((s) => angularError(s, best) < tol);
  return { point: refineLeastSquares(inliers, best), inliers, score: bestScore };
}

/**
 * Point minimising the length-weighted squared distances to the inlier lines
 * (2×2 normal equations). Falls back to `guess` if degenerate. Pure.
 */
export function refineLeastSquares(segs, guess) {
  let a11 = 0, a12 = 0, a22 = 0, b1 = 0, b2 = 0;
  for (const s of segs) {
    const [x1, y1, x2, y2] = s;
    const L = segLen(s);
    const nx = -(y2 - y1) / L, ny = (x2 - x1) / L;      // unit normal
    const c = nx * x1 + ny * y1;
    a11 += L * nx * nx; a12 += L * nx * ny; a22 += L * ny * ny;
    b1 += L * nx * c; b2 += L * ny * c;
  }
  const det = a11 * a22 - a12 * a12;
  if (Math.abs(det) < 1e-9) return guess;
  return [(b1 * a22 - b2 * a12) / det, (a11 * b2 - a12 * b1) / det];
}

/**
 * Snap the edges of a rough back-wall rectangle {x0, y0, x1, y1} (pixels) to
 * the strongest near-horizontal (top/bottom) and near-vertical (left/right)
 * segments within `band` pixels. Edges without support stay where they were. Pure.
 */
export function refineBackWall(segs, rect, band) {
  const hor = [], ver = [];
  for (const s of segs) {
    let a = Math.abs(segAngle(s) * 180 / Math.PI) % 180;
    if (a > 90) a = 180 - a;
    if (a < 4) hor.push(s); else if (a > 86) ver.push(s);
  }
  const snap = (list, value, pos, lo, hi, coord) => {
    const votes = new Map();
    for (const s of list) {
      const c = coord === 'y' ? (s[1] + s[3]) / 2 : (s[0] + s[2]) / 2;
      const span = coord === 'y' ? [Math.min(s[0], s[2]), Math.max(s[0], s[2])] : [Math.min(s[1], s[3]), Math.max(s[1], s[3])];
      if (Math.abs(c - value) > band) continue;
      const overlap = Math.min(span[1], hi) - Math.max(span[0], lo);
      if (overlap <= 0) continue;
      const k = Math.round(c / 2) * 2;               // 2-px bins
      votes.set(k, (votes.get(k) ?? 0) + overlap);
    }
    let best = null, bv = 0;
    for (const [k, v] of votes) if (v > bv) { bv = v; best = k; }
    return best == null ? { value, support: 0 } : { value: best, support: bv };
  };
  const top = snap(hor, rect.y0, 'top', rect.x0, rect.x1, 'y');
  const bottom = snap(hor, rect.y1, 'bottom', rect.x0, rect.x1, 'y');
  const left = snap(ver, rect.x0, 'left', rect.y0, rect.y1, 'x');
  const right = snap(ver, rect.x1, 'right', rect.y0, rect.y1, 'x');
  return {
    rect: { x0: left.value, y0: top.value, x1: right.value, y1: bottom.value },
    support: { top: top.support, bottom: bottom.support, left: left.support, right: right.support },
  };
}
