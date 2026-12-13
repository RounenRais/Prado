// E8: stroke-based re-painting: fidelity vs number of strokes, per brush layer (uses the layers built by tools/build-strokes.mjs)
// and an ablation of the design choices on a small set of paintings at 800 px: curved strokes vs straight, oriented vs random angle,
// bristle texture on/off.  Metrics: PSNR, SSIM (grey), stroke count, ms.
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { IDS, ROOT, loadRgb, ssimMap, psnr, mean, round } from './lib.mjs';
import { paintStrokes } from '../src/vision/stages/strokes.js';

export async function run(cv) {
  // (a) the production layers, all artworks
  const perArt = {};
  for (const id of IDS) {
    const man = JSON.parse(await readFile(`${ROOT}assets/artworks/${id}/derived/manifest.json`, 'utf8'));
    // layers 2,3 = the fine brushes of the full build; layers 0,1 = the broad block-in brushes (--coarse build, full canvas coverage)
    const fine = man.strokes?.layers ?? [], coarse = man.strokes?.coarseLayers ?? fine.slice(0, 2);
    perArt[id] = man.strokes ? [coarse[0], coarse[1], fine[2], fine[3]].map((l) => ({ radius: l.radius, strokes: l.strokes, psnr: l.psnr })) : null;
  }
  const layerMean = [0, 1, 2, 3].map((L) => ({ layer: L, strokes: round(mean(IDS.map((i) => perArt[i]?.[L]?.strokes ?? 0)), 0), psnr: round(mean(IDS.map((i) => perArt[i]?.[L]?.psnr ?? 0)), 2) }));
  // (b) ablation at 800 px on 4 paintings
  const variants = {
    full: {},
    noBristles: { bristle: false },
    fewerLayers: { radii: [12, 6], threshold: [24, 16], maxLen: [20, 18] },
    shortStrokes: { maxLen: [6, 6, 6, 6] },
  };
  const subset = ['las-meninas', 'breda', 'las-hilanderas', 'carlos-v-muhlberg'];
  const abl = {};
  for (const [name, opts] of Object.entries(variants)) abl[name] = { psnr: [], ssim: [], strokes: [], ms: [] };
  for (const id of subset) {
    const rgb = await loadRgb(cv, id, 800);
    const gray = new cv.Mat(); cv.cvtColor(rgb, gray, cv.COLOR_RGB2GRAY);
    for (const [name, opts] of Object.entries(variants)) {
      const t0 = performance.now();
      const res = paintStrokes(cv, rgb, { radii: [16, 8, 4, 2], ...opts });
      const ms = performance.now() - t0;
      const out = new cv.Mat(rgb.rows, rgb.cols, cv.CV_8UC3);
      for (let i = 0; i < res.canvas.length; i++) out.data[i] = Math.max(0, Math.min(255, res.canvas[i]));
      const og = new cv.Mat(); cv.cvtColor(out, og, cv.COLOR_RGB2GRAY);
      const sm = ssimMap(cv, gray, og);
      abl[name].psnr.push(psnr(rgb, out)); abl[name].ssim.push(mean(Array.from(sm.data32F)));
      abl[name].strokes.push(res.layers.reduce((a, l) => a + l.strokes, 0)); abl[name].ms.push(ms);
      out.delete(); og.delete(); sm.delete();
    }
    gray.delete(); rgb.delete();
  }
  const ablation = Object.fromEntries(Object.entries(abl).map(([k, v]) => [k, { psnr: round(mean(v.psnr), 2), ssim: round(mean(v.ssim), 4), strokes: round(mean(v.strokes), 0), ms: round(mean(v.ms), 0) }]));
  return { metric: 'PSNR/SSIM of the finished stroke painting against the original', perArt, layerMean, ablation, subset, summary: { layerMean, ablation } };
}
