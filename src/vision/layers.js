// Stage 4 — layer extraction without ML.
// For every motif: rough polygon -> cv.grabCut (mask initialisation) -> cleaned
// binary mask. Masks are grouped into foreground / middle-ground layers,
// feathered, and the holes they leave in the background are filled with a
// push-pull pyramid fill plus cv.inpaint (Telea) along the seams.
import { scope, polygonMask, ellipse, copyMasked, setMasked, cloneMat } from '../cv/matUtils.js';

export const LAYER_OPS = [
  'fillPoly (polygon → trimap)', 'distanceTransform + seed circles (sure foreground)',
  'grabCut(GC_INIT_WITH_MASK, 5 iter)', 'morphologyEx(OPEN/CLOSE)',
  'connectedComponentsWithStats (keep main blobs)', 'GaussianBlur (feather)',
  'pyrDown/pyrUp push-pull fill + inpaint(INPAINT_TELEA) seam band',
];

/** Bounding box of a normalised polygon, expanded by `pad` (fraction of size), in pixels. */
export function polygonBBox(polygon, W, H, pad = 0.08) {
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const [x, y] of polygon) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const px = (x1 - x0) * pad, py = (y1 - y0) * pad;
  const left = Math.max(0, Math.floor((x0 - px) * W)), top = Math.max(0, Math.floor((y0 - py) * H));
  const right = Math.min(W, Math.ceil((x1 + px) * W)), bottom = Math.min(H, Math.ceil((y1 + py) * H));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Polygon area (shoelace) in normalised units. Pure function. */
export function polygonArea(polygon) {
  let a = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    a += (polygon[j][0] + polygon[i][0]) * (polygon[j][1] - polygon[i][1]);
  }
  return Math.abs(a / 2);
}

/**
 * Segment one motif with GrabCut.
 * Trimap: outside the polygon dilated by a band = definite background;
 * the band = probable background; inside polygon = probable foreground;
 * the polygon's deep interior (distance-transform core) = definite foreground.
 * GrabCut runs on a downscaled ROI (≤ work px) for speed; the mask is then
 * upscaled back. Returns a full-size CV_8UC1 mask (0/255) — caller deletes.
 */
export function grabCutMotif(cv, rgb, polygon, { seeds = [], work = 640, iters = 5, minKeep = 0.35 } = {}) {
  const W = rgb.cols, H = rgb.rows;
  return scope((track, keep) => {
    const box = polygonBBox(polygon, W, H, 0.1);
    const roi = track(rgb.roi(new cv.Rect(box.x, box.y, box.width, box.height)));
    const s = Math.min(1, work / Math.max(box.width, box.height));
    const w = Math.max(8, Math.round(box.width * s)), h = Math.max(8, Math.round(box.height * s));
    const small = track(new cv.Mat());
    cv.resize(roi, small, new cv.Size(w, h), 0, 0, cv.INTER_AREA);

    // polygon in ROI-local normalised coords
    const local = polygon.map(([x, y]) => [(x * W - box.x) / box.width, (y * H - box.y) / box.height]);
    const poly = track(polygonMask(cv, local, w, h, 255));

    const band = Math.max(3, Math.round(0.035 * Math.max(w, h)));
    const kBand = track(ellipse(cv, 2 * band + 1));
    const outer = track(new cv.Mat());
    cv.dilate(poly, outer, kBand);

    const dist = track(new cv.Mat());
    cv.distanceTransform(poly, dist, cv.DIST_L2, 5);
    const maxDist = cv.minMaxLoc(dist).maxVal;

    const mask = track(new cv.Mat(h, w, cv.CV_8UC1, new cv.Scalar(cv.GC_BGD)));
    const pd = poly.data, od = outer.data, dd = dist.data32F, md = mask.data;
    for (let i = 0; i < md.length; i++) {
      if (dd[i] > 0.45 * maxDist) md[i] = cv.GC_FGD;
      else if (pd[i]) md[i] = cv.GC_PR_FGD;
      else if (od[i]) md[i] = cv.GC_PR_BGD;
    }
    // User "scribbles": sure-foreground circles (e.g. on heads, which are thin
    // protrusions of the polygon and never reach the distance-transform core).
    for (const [sx, sy, sr] of seeds) {
      const cx = Math.round((sx * W - box.x) * s), cy = Math.round((sy * H - box.y) * s);
      cv.circle(mask, new cv.Point(cx, cy), Math.max(2, Math.round(sr * W * s)), new cv.Scalar(cv.GC_FGD), -1);
    }

    const bgd = track(new cv.Mat()), fgd = track(new cv.Mat());
    cv.grabCut(small, mask, new cv.Rect(0, 0, w, h), bgd, fgd, iters, cv.GC_INIT_WITH_MASK);

    const fg = track(new cv.Mat(h, w, cv.CV_8UC1));
    for (let i = 0; i < md.length; i++) fg.data[i] = (md[i] === cv.GC_FGD || md[i] === cv.GC_PR_FGD) ? 255 : 0;

    // clean up: open removes specks, close fills small gaps
    const k5 = track(ellipse(cv, 5));
    cv.morphologyEx(fg, fg, cv.MORPH_OPEN, k5);
    cv.morphologyEx(fg, fg, cv.MORPH_CLOSE, k5);
    keepLargeComponents(cv, fg, 0.04);
    fillHoles(cv, fg);

    // GrabCut can fail on very dark figures (e.g. against a dark wall):
    // if it kept too little of the polygon, fall back to the polygon itself.
    const kept = cv.countNonZero(fg) / Math.max(1, cv.countNonZero(poly));
    const used = kept < minKeep ? poly : fg;

    const up = track(new cv.Mat());
    cv.resize(used, up, new cv.Size(box.width, box.height), 0, 0, cv.INTER_LINEAR);
    cv.threshold(up, up, 127, 255, cv.THRESH_BINARY);
    const full = keep(cv.Mat.zeros(H, W, cv.CV_8UC1));
    const dstRoi = track(full.roi(new cv.Rect(box.x, box.y, box.width, box.height)));
    up.copyTo(dstRoi);
    full.fallback = kept < minKeep;
    full.keptRatio = kept;
    return full;
  });
}

/** Remove connected components smaller than `frac` of the largest (in place). */
export function keepLargeComponents(cv, bin, frac) {
  scope((track) => {
    const labels = track(new cv.Mat()), stats = track(new cv.Mat()), c = track(new cv.Mat());
    const n = cv.connectedComponentsWithStats(bin, labels, stats, c, 8, cv.CV_32S);
    let maxA = 0;
    for (let i = 1; i < n; i++) maxA = Math.max(maxA, stats.intAt(i, cv.CC_STAT_AREA));
    const ok = new Uint8Array(n);
    for (let i = 1; i < n; i++) ok[i] = stats.intAt(i, cv.CC_STAT_AREA) >= frac * maxA ? 1 : 0;
    const L = labels.data32S, d = bin.data;
    for (let i = 0; i < d.length; i++) d[i] = ok[L[i]] ? 255 : 0;
  });
}

/** Fill interior holes: flood-fill the background from the border, invert, OR. */
export function fillHoles(cv, bin) {
  scope((track) => {
    const padded = track(new cv.Mat());
    cv.copyMakeBorder(bin, padded, 1, 1, 1, 1, cv.BORDER_CONSTANT, new cv.Scalar(0));
    const ffMask = track(cv.Mat.zeros(padded.rows + 2, padded.cols + 2, cv.CV_8UC1));
    cv.floodFill(padded, ffMask, new cv.Point(0, 0), new cv.Scalar(255));
    const inner = track(padded.roi(new cv.Rect(1, 1, bin.cols, bin.rows)));
    const holes = track(new cv.Mat());
    cv.bitwise_not(inner, holes);
    cv.bitwise_or(bin, holes, bin);
  });
}

/**
 * Feather a binary mask into a soft alpha matte: slight erosion (so no halo of
 * background colour is carried into the layer) followed by a Gaussian blur.
 */
export function featherMask(cv, bin, radius = 3) {
  return scope((track, keep) => {
    const k = track(ellipse(cv, 2 * Math.max(1, Math.round(radius / 2)) + 1));
    const er = track(new cv.Mat());
    cv.erode(bin, er, k);
    const out = keep(new cv.Mat());
    const d = 2 * radius + 1;
    cv.GaussianBlur(er, out, new cv.Size(d, d), 0);
    return out;
  });
}

/**
 * Push-pull hole filling (normalised convolution on a Gaussian pyramid).
 * "Push": repeatedly pyrDown the premultiplied colour (img·w) and the weight w
 * (1 = known pixel, 0 = hole). "Pull": from the coarsest level upward, each
 * level keeps its own known colour where it has enough weight and takes the
 * pyrUp-ed coarser estimate elsewhere. Big holes get smooth, plausible fills
 * without the streaks of a single fast-marching pass.
 * @returns CV_32FC3 Mat (caller deletes)
 */
export function pushPullFill(cv, rgb, holeMask, levels = 12) {
  return scope((track, keep) => {
    const img = track(new cv.Mat());
    rgb.convertTo(img, cv.CV_32FC3, 1 / 255);
    const w1 = track(new cv.Mat());
    cv.bitwise_not(holeMask, w1);
    const w = track(new cv.Mat());
    w1.convertTo(w, cv.CV_32F, 1 / 255);
    const w3 = track(new cv.Mat());
    const v = track(new cv.MatVector()); v.push_back(w); v.push_back(w); v.push_back(w);
    cv.merge(v, w3);
    const pre = track(new cv.Mat());
    cv.multiply(img, w3, pre);

    // push
    const P = [pre], Wt = [w3];
    for (let l = 1; l < levels && Math.min(P[l - 1].rows, P[l - 1].cols) > 4; l++) {
      const p = track(new cv.Mat()), q = track(new cv.Mat());
      cv.pyrDown(P[l - 1], p); cv.pyrDown(Wt[l - 1], q);
      P.push(p); Wt.push(q);
    }
    // pull — at the coarsest level, pixels with (almost) no support take the
    // weighted global mean so no black seeds propagate back up the pyramid.
    const eps = 1e-4;
    const top = P.length - 1;
    let est = track(new cv.Mat(P[top].rows, P[top].cols, cv.CV_32FC3));
    {
      const p = P[top].data32F, w = Wt[top].data32F, e = est.data32F;
      const sp = [0, 0, 0], sw = [0, 0, 0];
      for (let i = 0; i < p.length; i++) { sp[i % 3] += p[i]; sw[i % 3] += w[i]; }
      const meanC = sp.map((v, c) => v / Math.max(eps, sw[c]));
      for (let i = 0; i < e.length; i++) e[i] = w[i] > 1e-3 ? p[i] / w[i] : meanC[i % 3];
    }
    for (let l = top - 1; l >= 0; l--) {
      const up = track(new cv.Mat());
      cv.pyrUp(est, up, new cv.Size(P[l].cols, P[l].rows));
      // alpha = min(1, 2·w): trust the level's own data where it is well supported
      const a = track(new cv.Mat());
      Wt[l].convertTo(a, -1, 2, 0);
      cv.threshold(a, a, 1, 1, cv.THRESH_TRUNC);
      const wl = track(new cv.Mat()), own = track(new cv.Mat());
      cv.max(Wt[l], new cv.Mat(Wt[l].rows, Wt[l].cols, cv.CV_32FC3, new cv.Scalar(eps, eps, eps)), wl);
      cv.divide(P[l], wl, own);
      const oneMinus = track(new cv.Mat());
      a.convertTo(oneMinus, -1, -1, 1);
      const t1 = track(new cv.Mat()), t2 = track(new cv.Mat()), next = track(new cv.Mat());
      cv.multiply(own, a, t1);
      cv.multiply(up, oneMinus, t2);
      cv.add(t1, t2, next);
      est = next;
    }
    return keep(cloneMat(est));
  });
}

/**
 * Fill `holeMask` (255 = hole) in `rgb`: push-pull fill for the interior of
 * the holes, then cv.inpaint (Telea) in a narrow band around the hole border
 * so the seam continues the surrounding texture.
 * @returns CV_8UC3 Mat (caller deletes)
 */
export function inpaintBackground(cv, rgb, holeMask, { texture = true } = {}) {
  return scope((track, keep) => {
    const filledF = track(pushPullFill(cv, rgb, holeMask));
    const filled = track(new cv.Mat());
    filledF.convertTo(filled, cv.CV_8UC3, 255);
    // the push-pull fill is smooth (it reads as a blob): put the surrounding
    // texture back by mirroring the detail band across the hole border
    if (texture) mirrorDetail(cv, rgb, filled, holeMask);
    const out = keep(cloneMat(rgb));
    copyMasked(filled, out, holeMask);

    const kb = track(ellipse(cv, 11));
    const dil = track(new cv.Mat()), ero = track(new cv.Mat()), band = track(new cv.Mat());
    cv.dilate(holeMask, dil, kb);
    cv.erode(holeMask, ero, kb);
    cv.subtract(dil, ero, band);
    const fine = track(new cv.Mat());
    cv.inpaint(out, band, fine, 4, cv.INPAINT_TELEA);
    copyMasked(fine, out, band);
    return out;
  });
}

export const MIRROR_DETAIL_OPS = ['GaussianBlur (σ 2.5) → detail = I − blur', 'distanceTransformWithLabels (nearest known pixel q)',
  'detail(2q − p) mirrored across the hole border, faded with distance'];

/**
 * Texture re-injection for a smooth fill: every hole pixel p gets the
 * high-frequency detail (I − GaussianBlur(I)) of the known pixel mirrored
 * across the nearest hole border point q (2q − p), or of q itself if the
 * mirror lands in another hole. Like the locally reflected padding used at
 * image borders, it continues brush texture, craquelure and grain into the
 * hole instead of leaving a flat blob. Modifies `filled` (CV_8UC3) in place.
 */
export function mirrorDetail(cv, rgb, filled, holeMask, { sigma = 2.5, fade = 90, gain = 0.9 } = {}) {
  scope((track) => {
    const W = rgb.cols, H = rgb.rows;
    const blur = track(new cv.Mat());
    cv.GaussianBlur(rgb, blur, new cv.Size(0, 0), sigma);
    const dist = track(new cv.Mat()), lab = track(new cv.Mat());
    cv.distanceTransformWithLabels(holeMask, dist, lab, cv.DIST_L2, 5, cv.DIST_LABEL_PIXEL);
    const hm = holeMask.data, L = lab.data32S, D = dist.data32F;
    // coordinates of each known pixel's label
    const lx = new Int32Array(W * H + 1), ly = new Int32Array(W * H + 1);
    for (let i = 0; i < W * H; i++) if (!hm[i]) { const l = L[i]; lx[l] = i % W; ly[l] = (i / W) | 0; }
    const src = rgb.data, bl = blur.data, out = filled.data;
    for (let i = 0; i < W * H; i++) {
      if (!hm[i]) continue;
      const px = i % W, py = (i / W) | 0, l = L[i];
      const qx = lx[l], qy = ly[l];
      let rx = 2 * qx - px, ry = 2 * qy - py;
      if (rx < 0 || ry < 0 || rx >= W || ry >= H || hm[ry * W + rx]) { rx = qx; ry = qy; }
      const j = 3 * (ry * W + rx), k = 3 * i;
      const f = gain * Math.exp(-D[i] / fade);
      for (let c = 0; c < 3; c++) {
        const v = out[k + c] + f * (src[j + c] - bl[j + c]);
        out[k + c] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
  });
}

/**
 * Replace an m-pixel border by a reflection of the image interior
 * (crop + copyMakeBorder(BORDER_REFLECT_101)). Returns a new Mat.
 */
export function reflectBorder(cv, src, m) {
  const inner = src.roi(new cv.Rect(m, m, src.cols - 2 * m, src.rows - 2 * m));
  const out = new cv.Mat();
  cv.copyMakeBorder(inner, out, m, m, m, m, cv.BORDER_REFLECT_101);
  inner.delete();
  return out;
}

/**
 * Full layer pipeline.
 * @param motifs array from las-meninas.json
 * @param onProgress optional (fraction, message)
 * @returns { front: Mat 8UC4, mid: Mat 8UC4, background: Mat 8UC3, labels: Mat 8UC1, report: [] }
 */
export function extractLayers(cv, rgb, motifs, onProgress = () => {}) {
  const W = rgb.cols, H = rgb.rows;
  return scope((track, keep) => {
    const layerMasks = [track(cv.Mat.zeros(H, W, cv.CV_8UC1)), track(cv.Mat.zeros(H, W, cv.CV_8UC1))];
    const labels = keep(cv.Mat.zeros(H, W, cv.CV_8UC1));
    const report = [];

    // Paint labels back-to-front so foreground figures win where they overlap.
    const order = motifs.map((m, i) => i).sort((a, b) => (motifs[b].layer ?? 2) - (motifs[a].layer ?? 2));
    order.forEach((i, step) => {
      const m = motifs[i];
      onProgress(step / motifs.length, m.id);
      let mask;
      if ((m.layer ?? 2) <= 1) {
        mask = track(grabCutMotif(cv, rgb, m.polygon, { seeds: m.seeds ?? [] }));
        report.push({ id: m.id, layer: m.layer, method: mask.fallback ? 'polygon (grabCut fallback)' : 'grabCut', keptRatio: +mask.keptRatio.toFixed(3) });
        cv.bitwise_or(layerMasks[m.layer], mask, layerMasks[m.layer]);
      } else {
        // background motifs (mirror, doorway) are flat regions: polygon is enough
        mask = track(polygonMask(cv, m.polygon, W, H, 255));
        report.push({ id: m.id, layer: 2, method: 'polygon' });
      }
      setMasked(labels, [i + 1], mask);
    });

    // Middle layer must not contain pixels that belong to the foreground.
    const notFront = track(new cv.Mat());
    cv.bitwise_not(layerMasks[0], notFront);
    cv.bitwise_and(layerMasks[1], notFront, layerMasks[1]);

    const rgba = (alpha) => {
      const ch = track(new cv.MatVector());
      cv.split(rgb, ch);
      ch.push_back(alpha);
      const out = keep(new cv.Mat());
      cv.merge(ch, out);
      // fully transparent pixels carry no colour -> much smaller PNGs
      const d = out.data;
      for (let i = 3; i < d.length; i += 4) if (d[i] === 0) { d[i - 3] = 0; d[i - 2] = 0; d[i - 1] = 0; }
      return out;
    };
    const front = rgba(track(featherMask(cv, layerMasks[0], 3)));
    const mid = rgba(track(featherMask(cv, layerMasks[1], 3)));

    onProgress(0.95, 'inpaint');
    const holes = track(new cv.Mat());
    cv.bitwise_or(layerMasks[0], layerMasks[1], holes);
    const kd = track(ellipse(cv, 21));
    cv.dilate(holes, holes, kd); // cover feathered edges + colour halos
    const filled = track(inpaintBackground(cv, rgb, holes));
    // The plate is shown with mirrored overscan inside the dive: replace the
    // outermost pixels (scan edge, frame shadow) by a reflection of the
    // interior so the mirror seam is invisible.
    const background = keep(reflectBorder(cv, filled, Math.max(2, Math.round(0.004 * Math.max(W, H)))));

    onProgress(1, 'done');
    return { front, mid, background, labels, report };
  });
}
