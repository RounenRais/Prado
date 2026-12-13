// Painterly re-construction of a painting from its own pixels: stroke-based rendering after
// Hertzmann (1998), "Painterly rendering with curved brush strokes of multiple sizes".
// Classical image processing only: structure tensor (Sobel + Gaussian), blurred reference images,
// error-driven stroke placement, curved strokes that follow the local brush direction.
// Every colour comes from the real painting; nothing is generated. Stroke order = coarse to fine,
// so playing it backwards "un-paints" the picture the way a painter built it up.
import { scope } from '../../cv/matUtils.js';

export const STROKE_OPS = [
  'cvtColor(RGB→GRAY)', 'GaussianBlur (reference image per brush size)', 'Sobel x/y', 'GaussianBlur of the tensor (structure tensor)',
  'dominant gradient angle ½·atan2(2Jxy, Jxx−Jyy), stroke ⟂ gradient', 'error-driven stroke placement (Hertzmann)',
  'bristle stamping + height map', 'Sobel on the height map (impasto lighting)',
];

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

/** Dominant stroke direction per pixel: angle (rad) along the isophote and coherence 0..1. Float32 arrays. */
export function orientationField(cv, rgb, sigma) {
  return scope((track) => {
    const gray = track(new cv.Mat()); cv.cvtColor(rgb, gray, cv.COLOR_RGB2GRAY);
    const g = track(new cv.Mat()); gray.convertTo(g, cv.CV_32F, 1 / 255);
    const gx = track(new cv.Mat()), gy = track(new cv.Mat());
    cv.Sobel(g, gx, cv.CV_32F, 1, 0, 3); cv.Sobel(g, gy, cv.CV_32F, 0, 1, 3);
    const xx = track(new cv.Mat()), yy = track(new cv.Mat()), xy = track(new cv.Mat());
    cv.multiply(gx, gx, xx); cv.multiply(gy, gy, yy); cv.multiply(gx, gy, xy);
    for (const m of [xx, yy, xy]) cv.GaussianBlur(m, m, new cv.Size(0, 0), sigma);
    const n = gray.rows * gray.cols, ang = new Float32Array(n), coh = new Float32Array(n);
    const a = xx.data32F, b = yy.data32F, c = xy.data32F;
    for (let i = 0; i < n; i++) {
      const jxx = a[i], jyy = b[i], jxy = c[i];
      const th = 0.5 * Math.atan2(2 * jxy, jxx - jyy);          // direction of the gradient
      ang[i] = th + Math.PI / 2;                                  // stroke runs along the edge
      const d = Math.hypot(jxx - jyy, 2 * jxy), s = jxx + jyy;
      coh[i] = s > 1e-9 ? d / s : 0;
    }
    return { ang, coh, w: gray.cols, h: gray.rows };
  });
}

/**
 * @param rgb CV_8UC3 RGB Mat
 * @param opts.radii brush radii in px, coarse → fine
 * @param opts.onLayer (layerIndex, canvasRGBA Uint8ClampedArray, stats) called after every layer
 * @returns { canvas: Uint8Array RGB, height: Float32Array, layers: [{radius, strokes, psnr}] }
 */
export function paintStrokes(cv, rgb, { radii = [24, 12, 6, 3], threshold = [34, 24, 16, 10], fSigma = 0.5, maxLen = [22, 20, 18, 16], minLen = 4, bristle = true, seed = 7, onLayer = null } = {}) {
  const W = rgb.cols, H = rgb.rows, N = W * H;
  const src = rgb.data;
  const rand = rng(seed);
  const canvas = new Float32Array(N * 3), height = new Float32Array(N);
  // the "ébauche": a heavily blurred version of the picture, as a painter's first wash of colour
  scope((track) => {
    const o = track(new cv.Mat()); cv.GaussianBlur(rgb, o, new cv.Size(0, 0), Math.max(4, radii[0] * 1.4));
    for (let i = 0; i < N * 3; i++) canvas[i] = o.data[i];
  });
  if (onLayer) onLayer(-1, canvas, height, { W, H, radius: 0, strokes: 0, psnr: 0 });
  const layers = [];
  let strokeSerial = 0;

  for (let L = 0; L < radii.length; L++) {
    const R = radii[L];
    const ref = scope((track) => { const o = track(new cv.Mat()); cv.GaussianBlur(rgb, o, new cv.Size(0, 0), Math.max(0.3, fSigma * R)); return Uint8Array.from(o.data); });
    const { ang, coh } = orientationField(cv, rgb, Math.max(2, R * 0.55));
    const grid = Math.max(2, Math.round(R * 0.9));
    const strokes = [];
    const diffAt = (i) => { const r = ref[3 * i] - canvas[3 * i], g = ref[3 * i + 1] - canvas[3 * i + 1], b = ref[3 * i + 2] - canvas[3 * i + 2]; return Math.sqrt(r * r + g * g + b * b); };
    for (let gy = 0; gy < H; gy += grid) for (let gx = 0; gx < W; gx += grid) {
      let sum = 0, cnt = 0, best = -1, bx = gx, by = gy;
      for (let y = gy; y < Math.min(H, gy + grid); y++) for (let x = gx; x < Math.min(W, gx + grid); x++) {
        const d = diffAt(y * W + x); sum += d; cnt++;
        if (d > best) { best = d; bx = x; by = y; }
      }
      if (sum / cnt < threshold[L]) continue;
      // curved stroke: follow the field from the point of largest error
      const i0 = by * W + bx;
      const col = [ref[3 * i0], ref[3 * i0 + 1], ref[3 * i0 + 2]];
      const pts = [[bx, by]];
      let x = bx, y = by, lastDx = 0, lastDy = 0;
      for (let s = 1; s <= maxLen[L]; s++) {
        const xi = Math.max(0, Math.min(W - 1, Math.round(x))), yi = Math.max(0, Math.min(H - 1, Math.round(y))), ii = yi * W + xi;
        if (s > minLen) {
          const dc = Math.hypot(ref[3 * ii] - canvas[3 * ii], ref[3 * ii + 1] - canvas[3 * ii + 1], ref[3 * ii + 2] - canvas[3 * ii + 2]);
          const ds = Math.hypot(ref[3 * ii] - col[0], ref[3 * ii + 1] - col[1], ref[3 * ii + 2] - col[2]);
          if (dc < ds) break;                                      // the stroke colour no longer helps here
        }
        let dx = Math.cos(ang[ii]), dy = Math.sin(ang[ii]);
        if (lastDx * dx + lastDy * dy < 0) { dx = -dx; dy = -dy; }  // keep a consistent heading
        if (s > 1) {
          // Hertzmann's curvature filter: blend the new direction with the previous one (fc = 0.55);
          // where the field has no clear direction the stroke simply goes straight
          const fc = coh[ii] < 0.04 ? 0 : 0.55;
          dx = fc * dx + (1 - fc) * lastDx; dy = fc * dy + (1 - fc) * lastDy;
          const nl = Math.hypot(dx, dy) || 1; dx /= nl; dy /= nl;
        }
        x += dx * R * 0.35; y += dy * R * 0.35; lastDx = dx; lastDy = dy;
        if (x < 0 || y < 0 || x >= W || y >= H) break;
        pts.push([x, y]);
      }
      strokes.push({ pts, col });
    }
    // random order, as a human hand would not sweep a grid
    for (let i = strokes.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [strokes[i], strokes[j]] = [strokes[j], strokes[i]]; }
    for (const st of strokes) stamp(st, R, canvas, height, W, H, rand, bristle, ++strokeSerial);
    let se = 0;
    for (let i = 0; i < N * 3; i++) { const d = src[i] - canvas[i]; se += d * d; }
    const psnr = 10 * Math.log10(255 * 255 / Math.max(1e-9, se / (N * 3)));
    layers.push({ radius: R, strokes: strokes.length, psnr: +psnr.toFixed(2) });
    onLayer?.(L, canvas, height, { W, H, radius: R, strokes: strokes.length, psnr });
  }
  return { canvas, height, layers, W, H };
}

/** Paint one stroke as a bundle of bristles (parallel thin trails with a little colour jitter) and write its height. */
function stamp(st, R, canvas, height, W, H, rand, bristle, serial) {
  const pts = st.pts;
  if (pts.length < 2) pts.push([pts[0][0] + 0.01, pts[0][1] + 0.01]);
  // resample the polyline at ~0.6 px
  const path = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const [x0, y0] = pts[k], [x1, y1] = pts[k + 1];
    const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(len / 0.6));
    for (let s = 0; s < n; s++) path.push([x0 + (x1 - x0) * s / n, y0 + (y1 - y0) * s / n]);
  }
  path.push(pts[pts.length - 1]);
  const tone = bristle ? (rand() - 0.5) * 8 : 0;
  st.col = [st.col[0] + tone, st.col[1] + tone, st.col[2] + tone];
  const nb = bristle ? Math.max(1, Math.round(R * 1.0)) : 1;           // bristles across the stroke
  const bw = bristle ? Math.max(0.9, (R * 2) / nb * 0.9) : R;          // each bristle's width
  const baseH = 0.2 + 0.0 * serial;
  for (let b = 0; b < nb; b++) {
    const off = nb === 1 ? 0 : (b / (nb - 1) - 0.5) * 2 * R * 0.85;
    const j = bristle ? (rand() - 0.5) * 9 : 0, hj = bristle ? rand() * 0.22 : 0;
    const s0 = bristle ? Math.floor(rand() * path.length * 0.12) : 0, s1 = path.length - (bristle ? Math.floor(rand() * path.length * 0.12) : 0);
    for (let s = s0; s < s1; s++) {
      const p = path[s], q = path[Math.min(path.length - 1, s + 1)];
      let tx = q[0] - p[0], ty = q[1] - p[1];
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      const cx = p[0] - ty * off, cy = p[1] + tx * off;
      disc(cx, cy, bw / 2, st.col, j, canvas, height, W, H, baseH + hj);
    }
  }
}

function disc(cx, cy, r, col, jit, canvas, height, W, H, h) {
  const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r));
  const r2 = r * r;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d2 = (x - cx) ** 2 + (y - cy) ** 2;
    if (d2 > r2) continue;
    const i = y * W + x;
    canvas[3 * i] = col[0] + jit; canvas[3 * i + 1] = col[1] + jit; canvas[3 * i + 2] = col[2] + jit;
    height[i] = h + 0.18 * (1 - d2 / r2);
  }
}

/** Impasto lighting: shade the canvas with a raking light over the stroke height map (Sobel normals). Returns Uint8 RGB. */
export function relight(cv, canvas, height, W, H, { light = [-0.6, -0.7, 0.5], strength = 0.3 } = {}) {
  return scope((track) => {
    const hm = track(new cv.Mat(H, W, cv.CV_32FC1)); hm.data32F.set(height);
    cv.GaussianBlur(hm, hm, new cv.Size(0, 0), 1.1);
    const gx = track(new cv.Mat()), gy = track(new cv.Mat());
    cv.Sobel(hm, gx, cv.CV_32F, 1, 0, 3); cv.Sobel(hm, gy, cv.CV_32F, 0, 1, 3);
    const out = new Uint8Array(W * H * 3);
    const L = light, ln = Math.hypot(...L), lx = L[0] / ln, ly = L[1] / ln, lz = L[2] / ln;
    const a = gx.data32F, b = gy.data32F;
    for (let i = 0; i < W * H; i++) {
      const nx = -a[i] * 1.2, ny = -b[i] * 1.2, nz = 1, nl = Math.hypot(nx, ny, nz);
      const sh = (nx * lx + ny * ly + nz * lz) / nl / lz;              // 1 on a flat surface
      const k = 1 + strength * (Math.max(0.2, Math.min(1.8, sh)) - 1);
      for (let c = 0; c < 3; c++) { const v = canvas[3 * i + c] * k; out[3 * i + c] = v < 0 ? 0 : v > 255 ? 255 : v; }
    }
    return out;
  });
}
