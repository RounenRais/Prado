// E2: GrabCut vs the hand-placed polygon alone. There is no ground-truth mask, so the metric is image-based:
// edge adherence = mean Sobel gradient magnitude (of the σ = 1.5 smoothed grey image) along the mask contour.
// A contour that sits on real edges scores higher. IoU (polygon, final mask) shows how far GrabCut moved it.
import { IDS, loadRgb, loadMotifs, loadLabels, mean, round } from './lib.mjs';
import { polygonMask, scope } from '../src/cv/matUtils.js';

function contourGradient(cv, mask, grad) {
  return scope((track) => {
    const ero = track(new cv.Mat());
    cv.erode(mask, ero, track(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3))));
    const m = mask.data, e = ero.data, g = grad.data32F;
    let s = 0, n = 0;
    for (let i = 0; i < m.length; i++) if (m[i] && !e[i]) { s += g[i]; n++; }
    return n ? s / n : NaN;
  });
}

export async function run(cv) {
  const perArt = {}, rows = [];
  for (const id of IDS) {
    const rgb = await loadRgb(cv, id, 1536);
    const W = rgb.cols, H = rgb.rows;
    const motifs = (await loadMotifs(id)).motifs;
    const lab = await loadLabels(id, W, H);
    const grad = scope((track, keep) => {
      const gray = track(new cv.Mat()); cv.cvtColor(rgb, gray, cv.COLOR_RGB2GRAY);
      const sm = track(new cv.Mat()); cv.GaussianBlur(gray, sm, new cv.Size(0, 0), 1.5);
      const gx = track(new cv.Mat()), gy = track(new cv.Mat());
      cv.Sobel(sm, gx, cv.CV_32F, 1, 0, 3); cv.Sobel(sm, gy, cv.CV_32F, 0, 1, 3);
      const mag = keep(new cv.Mat()); cv.magnitude(gx, gy, mag); return mag;
    });
    const list = [];
    motifs.forEach((m, k) => {
      if ((m.layer ?? 2) > 1) return;
      const poly = polygonMask(cv, m.polygon, W, H);
      const fin = new cv.Mat(H, W, cv.CV_8UC1);
      for (let i = 0; i < lab.length; i++) fin.data[i] = lab[i] === k + 1 ? 255 : 0;
      let inter = 0, uni = 0;
      for (let i = 0; i < lab.length; i++) { const a = poly.data[i] > 0, b = fin.data[i] > 0; if (a && b) inter++; if (a || b) uni++; }
      const gp = contourGradient(cv, poly, grad), gf = contourGradient(cv, fin, grad);
      const iou = uni ? inter / uni : NaN;
      const usedGrabCut = iou < 0.999;          // identical to the polygon = GrabCut fell back
      list.push({ motif: m.id, polygonEdge: round(gp, 2), finalEdge: round(gf, 2), iou: round(iou, 3), grabCut: usedGrabCut });
      if (usedGrabCut) rows.push({ id, gp, gf, iou });
      poly.delete(); fin.delete();
    });
    grad.delete(); rgb.delete();
    perArt[id] = list;
  }
  return {
    metric: 'mean Sobel gradient magnitude along the mask contour (higher = contour lies on real edges)',
    perArt,
    summary: {
      motifsWithGrabCut: rows.length,
      meanPolygonEdge: round(mean(rows.map((r) => r.gp)), 2),
      meanGrabCutEdge: round(mean(rows.map((r) => r.gf)), 2),
      improvedMotifs: rows.filter((r) => r.gf > r.gp).length,
      meanIoU: round(mean(rows.map((r) => r.iou)), 3),
    },
  };
}
