// Runs the experiments and writes results/<name>.json.
//   node experiments/run.mjs            # all
//   node experiments/run.mjs e1 e3      # a subset
import { writeFile, mkdir } from 'node:fs/promises';
import { cvPromise, ROOT } from './lib.mjs';

const ALL = { e1: './e1_saliency.mjs', e2: './e2_segmentation.mjs', e3: './e3_holes.mjs', e4: './e4_vanishing.mjs', e6: './e6_kmeans.mjs', e7: './e7_timing.mjs', e8: './e8_strokes.mjs', e9: './e9_depth.mjs', e5: './e5_tracker.mjs' };
const want = process.argv.slice(2).filter((a) => ALL[a]);
const todo = want.length ? want : Object.keys(ALL);
const cv = await cvPromise;
await mkdir(`${ROOT}results`, { recursive: true });
for (const k of todo) {
  let mod;
  try { mod = await import(ALL[k]); } catch (e) { if (e.code === 'ERR_MODULE_NOT_FOUND') { console.log(`${k}: not written yet`); continue; } throw e; }
  const t0 = performance.now();
  const res = await mod.run(cv);
  res.runMs = Math.round(performance.now() - t0);
  res.node = process.version;
  await writeFile(`${ROOT}results/${k}.json`, JSON.stringify(res, null, 1) + '\n');
  console.log(`${k}: done in ${res.runMs} ms`, JSON.stringify(res.summary ?? {}).slice(0, 600));
}
