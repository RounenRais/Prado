// E1: does the classical saliency map favour the figures? Ablation of its design choices.
// enrichment = (share of saliency mass inside the figure masks) / (share of the area they cover); 1.0 = uniform.
import { IDS, loadRgb, loadMotifs, loadLabels, mean, round } from './lib.mjs';
import { saliencyMap, saliencyStats, centreBiasMap } from '../src/vision/stages/saliency.js';

export const CONFIGS = {
  full: { label: 'full (L,a,b; fine+coarse scales)', opts: {} },
  lightnessOnly: { label: 'lightness only (no colour channels)', opts: { colourWeight: 0 } },
  coarseScales: { label: 'coarse scales only', opts: { scales: { centre: [3, 6], surround: [16, 32, 64] }, smooth: 0.03 } },
  fineScales: { label: 'fine scales only', opts: { scales: { centre: [1.5, 3], surround: [8] } } },
};

export async function run(cv) {
  const perArt = {};
  for (const id of IDS) {
    const rgb = await loadRgb(cv, id);
    const motifs = (await loadMotifs(id)).motifs;
    const row = {};
    for (const [name, c] of Object.entries(CONFIGS)) {
      const sal = saliencyMap(cv, rgb, c.opts);
      const lab = await loadLabels(id, sal.cols, sal.rows);
      const inFig = new Uint8Array(lab.length);
      for (let i = 0; i < lab.length; i++) { const m = motifs[lab[i] - 1]; inFig[i] = m && (m.layer ?? 2) <= 1 ? 1 : 0; }
      row[name] = saliencyStats(Uint8Array.from(sal.data), inFig, sal.cols, sal.rows);
      if (name === 'full') {
        row.centreBias = saliencyStats(centreBiasMap(sal.cols, sal.rows), inFig, sal.cols, sal.rows);
        row.uniform = { enrichment: 1, top5InFigures: row.full.figureAreaFraction, peakInFigure: null };
      }
      sal.delete();
    }
    rgb.delete();
    perArt[id] = row;
  }
  const names = [...Object.keys(CONFIGS), 'centreBias', 'uniform'];
  const summary = {};
  for (const n of names) {
    const rows = IDS.map((id) => perArt[id][n]);
    summary[n] = {
      meanEnrichment: round(mean(rows.map((r) => r.enrichment)), 3),
      meanTop5InFigures: round(mean(rows.map((r) => r.top5InFigures)), 3),
      peakInFigure: n === 'uniform' ? null : rows.filter((r) => r.peakInFigure).length,
      wins: n === 'uniform' ? null : IDS.filter((id) => perArt[id][n].enrichment > 1).length,
    };
  }
  return { metric: 'enrichment = saliency mass in figure masks / figure area fraction', ids: IDS, perArt, summary, configLabels: Object.fromEntries(Object.entries(CONFIGS).map(([k, v]) => [k, v.label])) };
}
