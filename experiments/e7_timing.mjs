// E7: cost of every pipeline stage, read from each artwork's derived/manifest.json (Node + OpenCV.js WASM, offline stage)
// plus an in-process re-measurement of the two live stages (today, restore) that run in the browser at load time.
import { readFile } from 'node:fs/promises';
import { IDS, ROOT, loadRgb, mean, round } from './lib.mjs';
import { todayStage, restoreStage } from '../src/vision/stages/restore.js';
import { saliencyMap } from '../src/vision/stages/saliency.js';

export async function run(cv) {
  const rows = [];
  for (const id of IDS) {
    const man = JSON.parse(await readFile(`${ROOT}assets/artworks/${id}/derived/manifest.json`, 'utf8'));
    const ms = (f) => man.files?.[f]?.ms ?? null;
    const rgb = await loadRgb(cv, id);
    const time = (fn) => { const t0 = performance.now(); const r = fn(); r?.delete?.(); return Math.round(performance.now() - t0); };
    const t_today = time(() => todayStage(cv, rgb));
    const t_restore = time(() => { const r = restoreStage(cv, rgb); r.mat.delete(); return null; });
    const t_sal = time(() => saliencyMap(cv, rgb));
    rgb.delete();
    rows.push({
      id, today: t_today, restore: t_restore, saliency: t_sal,
      kmeans64: ms('kmeans_64.jpg'), kmeans4: ms('kmeans_4.jpg'), sketch: ms('strokes.png'), layers: ms('layer_front.png'),
      light: man.light?.ms ?? null,
    });
  }
  const keys = ['today', 'restore', 'saliency', 'kmeans64', 'kmeans4', 'sketch', 'layers', 'light'];
  const summary = Object.fromEntries(keys.map((k) => [k, { mean: round(mean(rows.map((r) => r[k]).filter((x) => x != null)), 0) }]));
  return { metric: 'milliseconds per stage, one run each (2048 px analysis image)', rows, summary };
}
