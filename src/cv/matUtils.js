// Helpers that keep OpenCV.js memory under control and convert between
// Mats and plain pixel buffers. Every Mat created inside `scope()` is freed
// automatically when the callback returns (or throws) unless it is `keep()`-ed.

/**
 * Run fn(track, keep) and delete every tracked Mat/MatVector afterwards.
 *   track(m) -> m   registers an object for deletion
 *   keep(m)  -> m   un-registers it (ownership passes to the caller)
 */
export function scope(fn) {
  const owned = new Set();
  const track = (m) => { owned.add(m); return m; };
  const keep = (m) => { owned.delete(m); return m; };
  try {
    const out = fn(track, keep);
    if (out && typeof out.then === 'function') {
      return out.finally(() => owned.forEach(safeDelete));
    }
    owned.forEach(safeDelete);
    return out;
  } catch (e) {
    owned.forEach(safeDelete);
    throw e;
  }
}

export function safeDelete(m) {
  try { if (m && !m.isDeleted?.()) m.delete(); } catch { /* already freed */ }
}

/** Wrap an interleaved 8-bit buffer (RGB or RGBA or gray) into a new Mat. */
export function matFromBuffer(cv, data, width, height, channels) {
  const type = channels === 1 ? cv.CV_8UC1 : channels === 3 ? cv.CV_8UC3 : cv.CV_8UC4;
  const m = new cv.Mat(height, width, type);
  m.data.set(data);
  return m;
}

/**
 * Deep copy of a Mat. In this OpenCV.js build (4.12) `Mat.clone()` is bound to
 * the C++ copy constructor and returns a header that SHARES the pixel buffer;
 * writing to such a "clone" changes the original. `mat_clone()` (or copyTo
 * into a new Mat) really copies, so all code uses this helper.
 */
export function cloneMat(m) {
  if (typeof m.mat_clone === 'function') return m.mat_clone();
  const out = new m.constructor();
  m.copyTo(out);
  return out;
}

/**
 * dst[p] = src[p] where mask[p] != 0 (8-bit Mats, same size and channels).
 * Done in JS on purpose: in this OpenCV.js build Mat.copyTo(dst, mask) and
 * Mat.setTo(value, mask) were found to corrupt neighbouring heap memory
 * (an unrelated Mat changed), so masked writes never go through them.
 */
export function copyMasked(src, dst, mask) {
  const s = src.data, d = dst.data, m = mask.data, ch = src.channels();
  if (src.rows !== dst.rows || src.cols !== dst.cols || ch !== dst.channels() || m.length !== src.rows * src.cols) {
    throw new Error('copyMasked: size/channel mismatch');
  }
  for (let i = 0; i < m.length; i++) if (m[i]) for (let c = 0; c < ch; c++) d[i * ch + c] = s[i * ch + c];
}

/** dst[p] = value (array, one entry per channel) where mask[p] != 0. See copyMasked. */
export function setMasked(dst, value, mask) {
  const d = dst.data, m = mask.data, ch = dst.channels();
  for (let i = 0; i < m.length; i++) if (m[i]) for (let c = 0; c < ch; c++) d[i * ch + c] = value[c];
}

/** Convert any 8-bit Mat (1, 3 or 4 channels) into RGBA ImageData-compatible bytes. */
export function matToRGBA(cv, mat) {
  return scope((track) => {
    if (mat.channels() === 4) return new Uint8ClampedArray(mat.data);
    const rgba = track(new cv.Mat());
    cv.cvtColor(mat, rgba, mat.channels() === 1 ? cv.COLOR_GRAY2RGBA : cv.COLOR_RGB2RGBA);
    return new Uint8ClampedArray(rgba.data);
  });
}

/** Resize so the longest side is `maxSide` (no upscaling). Returns a new Mat. */
export function fitLongSide(cv, src, maxSide, interp) {
  const s = Math.min(1, maxSide / Math.max(src.cols, src.rows));
  const dst = new cv.Mat();
  if (s === 1) { src.copyTo(dst); return dst; }
  cv.resize(src, dst, new cv.Size(Math.round(src.cols * s), Math.round(src.rows * s)), 0, 0,
    interp ?? cv.INTER_AREA);
  return dst;
}

/**
 * Rasterise a polygon given in normalised [0..1] image coordinates into an
 * 8-bit mask (value `fill`) of size width×height. Uses cv.fillPoly.
 */
export function polygonMask(cv, polygon, width, height, fill = 255, into = null) {
  const mask = into ?? cv.Mat.zeros(height, width, cv.CV_8UC1);
  scope((track) => {
    const pts = track(cv.matFromArray(polygon.length, 1, cv.CV_32SC2,
      polygon.flatMap(([x, y]) => [Math.round(x * width), Math.round(y * height)])));
    const vec = track(new cv.MatVector());
    vec.push_back(pts);
    cv.fillPoly(mask, vec, new cv.Scalar(fill));
  });
  return mask;
}

/** Elliptical structuring element of the given diameter. Caller must delete. */
export function ellipse(cv, d) {
  return cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(d, d));
}
