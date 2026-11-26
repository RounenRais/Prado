// Motifs (historical hotspots): hit-testing via the computed label map and
// highlight contours derived from each motif's mask with cv.findContours.
import { scope } from '../cv/matUtils.js';

export const MOTIF_OPS = ['compare (label == id)', 'findContours(RETR_EXTERNAL, CHAIN_APPROX_SIMPLE)', 'approxPolyDP', 'contourArea (keep main parts)'];

/**
 * Contours of every motif in normalised [0..1] image coordinates.
 * @param cv OpenCV.js
 * @param labelsImg HTMLImageElement/Canvas of labels.png (value = motif index + 1)
 * @param count number of motifs
 * @param side working resolution (long side) for contour extraction
 * @returns Array<Array<Array<[x, y]>>>  — per motif, a list of closed polylines
 */
export function motifContours(cv, labelsImg, count, side = 1024) {
  const s = Math.min(1, side / Math.max(labelsImg.width, labelsImg.height));
  const c = document.createElement('canvas');
  c.width = Math.round(labelsImg.width * s); c.height = Math.round(labelsImg.height * s);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;          // labels are categorical: no blending
  ctx.drawImage(labelsImg, 0, 0, c.width, c.height);
  return scope((track) => {
    const rgba = track(cv.imread(c));
    const gray = track(new cv.Mat());
    cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
    const out = [];
    for (let i = 0; i < count; i++) {
      const lo = track(new cv.Mat(gray.rows, gray.cols, cv.CV_8UC1, new cv.Scalar(i + 1)));
      const mask = track(new cv.Mat());
      cv.inRange(gray, lo, lo, mask);
      out.push(contoursOfMask(cv, mask, track));
    }
    return out;
  });
}

function contoursOfMask(cv, mask, track) {
  const cs = track(new cv.MatVector()), hier = track(new cv.Mat());
  cv.findContours(mask, cs, hier, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
  const items = [];
  let maxA = 0;
  for (let j = 0; j < cs.size(); j++) {
    const ct = track(cs.get(j));
    const a = cv.contourArea(ct);
    maxA = Math.max(maxA, a);
    const approx = track(new cv.Mat());
    cv.approxPolyDP(ct, approx, 1.5, true);
    const d = approx.data32S, pts = [];
    for (let k = 0; k < d.length; k += 2) pts.push([d[k] / mask.cols, d[k + 1] / mask.rows]);
    items.push({ a, pts });
  }
  return items.filter((it) => it.a >= 0.03 * maxA && it.pts.length > 2).map((it) => it.pts);
}

/** Label lookup table at reduced resolution (for fast per-frame hit tests). */
export function labelLookup(labelsImg, side = 512) {
  const s = Math.min(1, side / Math.max(labelsImg.width, labelsImg.height));
  const c = document.createElement('canvas');
  c.width = Math.round(labelsImg.width * s); c.height = Math.round(labelsImg.height * s);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(labelsImg, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const labels = new Uint8Array(c.width * c.height);
  for (let i = 0; i < labels.length; i++) labels[i] = d[4 * i];
  return { width: c.width, height: c.height, labels };
}

/**
 * Motif index under texture coordinate (u, v) — three.js UVs, v = 0 at the
 * bottom. Returns -1 for none. Pure function.
 */
export function motifAt(lookup, u, v) {
  if (u < 0 || u > 1 || v < 0 || v > 1) return -1;
  const x = Math.min(lookup.width - 1, Math.floor(u * lookup.width));
  const y = Math.min(lookup.height - 1, Math.floor((1 - v) * lookup.height));
  return lookup.labels[y * lookup.width + x] - 1;
}

/**
 * Dwell detector: reports a motif once the pointer has rested on it for
 * `dwell` seconds; tolerates brief flicker (< `grace` s) at mask edges. Pure.
 */
export class Dwell {
  constructor({ dwell = 1.0, grace = 0.25 } = {}) {
    Object.assign(this, { dwell, grace });
    this.current = -1; this.time = 0; this.away = 0; this.active = -1;
  }

  /** @returns {{ hover: number, progress: 0..1, active: number }} */
  update(id, dt) {
    if (id === this.current) {
      this.away = 0;
      if (id >= 0) this.time += dt;
    } else if (this.current >= 0 && (this.away += dt) < this.grace) {
      // ignore short flicker: keep the previous candidate
    } else {
      this.current = id; this.time = 0; this.away = 0;
    }
    if (this.current >= 0 && this.time >= this.dwell) this.active = this.current;
    if (this.current < 0) this.active = -1;
    return { hover: this.current, progress: this.current >= 0 ? Math.min(1, this.time / this.dwell) : 0, active: this.active };
  }
}
