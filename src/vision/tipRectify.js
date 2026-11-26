// Offline half of "Tour Into the Picture": rectify every box plane out of the
// painting (getPerspectiveTransform + warpPerspective), fill the holes the
// figures and the image border leave IN RECTIFIED SPACE (stationary wall /
// floor textures fill far better there), cut the figures into billboards and
// rebuild a clean background plate by warping the filled planes back.
import { scope, copyMasked, cloneMat } from '../cv/matUtils.js';
import { inpaintBackground } from './layers.js';
import { tipGeometry } from './tip.js';

export const TIP_OPS = ['getPerspectiveTransform (image quad → plane rectangle)', 'warpPerspective (rectify)',
  'warpPerspective (figure + out-of-image masks)', 'pushPull + mirrored detail + inpaint(TELEA) in rectified space',
  'compare (label == id) + boundingRect + erode/GaussianBlur (billboard mattes)', 'warpPerspective(WARP_INVERSE_MAP) (plate from planes)'];

const quadPx = (c2, W, H) => c2.map(([u, v]) => [u * W, v * H]);
const matQuad = (cv, pts) => cv.matFromArray(4, 1, cv.CV_32FC2, pts.flat());

/**
 * @param rgb analysis image (CV_8UC3), @param figMask CV_8UC1 255 = figure (layers 0/1)
 * @returns {planes: {name: {mat CV_8UC3, corners2d, size, texSize}}, plate: CV_8UC3}
 */
export function rectifyPlanes(cv, rgb, figMask, tip, { w, h, D, density = 260, maxSide = 1600 } = {}) {
  const W = rgb.cols, H = rgb.rows;
  const geom = tipGeometry(tip, w, h, D);
  return scope((track, keep) => {
    const valid = track(new cv.Mat(H, W, cv.CV_8UC1, new cv.Scalar(255)));
    const holesImg = track(new cv.Mat());
    const k = track(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(15, 15)));
    cv.dilate(figMask, holesImg, k);                       // cover feathered edges + halos
    const out = { planes: {}, geom };
    const plate = keep(cloneMat(rgb));
    for (const [name, pl] of Object.entries(geom.planes)) {
      const s = Math.min(1, maxSide / (Math.max(...pl.size) * density));
      const tw = Math.max(64, Math.round(pl.size[0] * density * s)), th = Math.max(64, Math.round(pl.size[1] * density * s));
      const src = track(matQuad(cv, quadPx(pl.corners2d, W, H)));
      const dst = track(matQuad(cv, [[0, 0], [tw, 0], [tw, th], [0, th]]));
      const M = track(cv.getPerspectiveTransform(src, dst));
      const tex = track(new cv.Mat());
      cv.warpPerspective(rgb, tex, M, new cv.Size(tw, th), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(0, 0, 0));
      const inImg = track(new cv.Mat()), fig = track(new cv.Mat()), holes = track(new cv.Mat());
      cv.warpPerspective(valid, inImg, M, new cv.Size(tw, th), cv.INTER_NEAREST, cv.BORDER_CONSTANT, new cv.Scalar(0));
      cv.warpPerspective(holesImg, fig, M, new cv.Size(tw, th), cv.INTER_NEAREST, cv.BORDER_CONSTANT, new cv.Scalar(0));
      cv.bitwise_not(inImg, holes);
      cv.bitwise_or(holes, fig, holes);
      const known = (tw * th - cv.countNonZero(holes)) / (tw * th);
      const filled = keep(cv.countNonZero(holes) > 0 ? inpaintBackground(cv, tex, holes) : cloneMat(tex));
      out.planes[name] = { mat: filled, corners2d: pl.corners2d, size: pl.size, texSize: [tw, th], known };

      // warp the filled plane back into the image: a clean plate where figures were
      const back = track(new cv.Mat());
      cv.warpPerspective(filled, back, M, new cv.Size(W, H), cv.INTER_LINEAR | cv.WARP_INVERSE_MAP, cv.BORDER_CONSTANT, new cv.Scalar(0, 0, 0));
      const region = track(cv.Mat.zeros(H, W, cv.CV_8UC1));
      const poly = track(cv.matFromArray(4, 1, cv.CV_32SC2, quadPx(pl.corners2d, W, H).flat().map(Math.round)));
      const pv = track(new cv.MatVector()); pv.push_back(poly);
      cv.fillPoly(region, pv, new cv.Scalar(255));
      copyMasked(back, plate, region);
    }
    // A plane the painting hardly shows (the left wall, hidden behind the big
    // canvas) has nothing to fill from: use the opposite wall, mirrored and
    // darkened (art-directed; it is only seen in slivers behind the canvas).
    for (const [a, b] of [['left', 'right'], ['right', 'left']]) {
      const pa = out.planes[a], pb = out.planes[b];
      if (pa.known >= 0.15 || pb.known < 0.15) continue;
      const m = track(new cv.Mat());
      cv.resize(pb.mat, m, new cv.Size(pa.texSize[0], pa.texSize[1]), 0, 0, cv.INTER_AREA);
      cv.flip(m, m, 1);
      m.convertTo(m, -1, 0.62, 0);
      pa.mat.delete();
      pa.mat = keep(cloneMat(m));
      pa.fallback = `mirrored ${b} wall`;
      const back = track(new cv.Mat());
      const pl = geom.planes[a];
      const src = track(matQuad(cv, quadPx(pl.corners2d, W, H)));
      const dst = track(matQuad(cv, [[0, 0], [pa.texSize[0], 0], [pa.texSize[0], pa.texSize[1]], [0, pa.texSize[1]]]));
      const M = track(cv.getPerspectiveTransform(src, dst));
      cv.warpPerspective(pa.mat, back, M, new cv.Size(W, H), cv.INTER_LINEAR | cv.WARP_INVERSE_MAP, cv.BORDER_CONSTANT, new cv.Scalar(0, 0, 0));
      const region = track(cv.Mat.zeros(H, W, cv.CV_8UC1));
      const poly = track(cv.matFromArray(4, 1, cv.CV_32SC2, quadPx(pl.corners2d, W, H).flat().map(Math.round)));
      const pv = track(new cv.MatVector()); pv.push_back(poly);
      cv.fillPoly(region, pv, new cv.Scalar(255));
      copyMasked(back, plate, region);
    }
    out.plate = plate;
    return out;
  });
}

/**
 * Billboard mattes: one RGBA crop per figure motif from its label mask.
 * @returns [{id, layer, bbox [u0,v0,u1,v1], contact [u,v], mat CV_8UC4}]
 */
export function cutFigures(cv, rgb, labels, motifs) {
  const W = rgb.cols, H = rgb.rows;
  return scope((track, keep) => {
    const out = [];
    motifs.forEach((m, i) => {
      if ((m.layer ?? 2) > 1) return;
      const lo = track(new cv.Mat(H, W, cv.CV_8UC1, new cv.Scalar(i + 1)));
      const mask = track(new cv.Mat());
      cv.compare(labels, lo, mask, cv.CMP_EQ);
      if (cv.countNonZero(mask) < 50) return;
      const r = cv.boundingRect(mask);
      const pad = 4;
      const x0 = Math.max(0, r.x - pad), y0 = Math.max(0, r.y - pad);
      const x1 = Math.min(W, r.x + r.width + pad), y1 = Math.min(H, r.y + r.height + pad);
      const rect = new cv.Rect(x0, y0, x1 - x0, y1 - y0);
      // contact point: mean x of the mask in its lowest 1.5 % of rows
      const md = mask.data;
      const yBottom = r.y + r.height - 1, band = Math.max(2, Math.round(r.height * 0.015));
      let sx = 0, n = 0;
      for (let y = yBottom - band; y <= yBottom; y++) for (let x = r.x; x < r.x + r.width; x++) if (md[y * W + x]) { sx += x; n++; }
      const alpha = track(new cv.Mat());
      const ke = track(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(3, 3)));
      cv.erode(mask, alpha, ke);
      cv.GaussianBlur(alpha, alpha, new cv.Size(5, 5), 1.5);
      const crgb = track(rgb.roi(rect)), ca = track(alpha.roi(rect));
      const ch = track(new cv.MatVector());
      cv.split(crgb, ch); ch.push_back(ca);
      const rgba = keep(new cv.Mat());
      cv.merge(ch, rgba);
      const d = rgba.data;
      for (let j = 3; j < d.length; j += 4) if (d[j] === 0) { d[j - 3] = 0; d[j - 2] = 0; d[j - 1] = 0; }
      out.push({
        id: m.id, layer: m.layer, mat: rgba,
        bbox: [x0 / W, y0 / H, x1 / W, y1 / H],
        contact: [n ? sx / n / W : (r.x + r.width / 2) / W, (yBottom + 1) / H],
      });
    });
    return out;
  });
}
