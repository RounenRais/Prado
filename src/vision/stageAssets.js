// Loads/computes every stage image once at start-up.
//  - Stage 0 (today) and Stage 1 (restoration SIMULATION) are computed live
//    in the browser with OpenCV.js from the painting.
//  - Stages 2–4 (k-means, underdrawing, layers) are precomputed by
//    tools/build-derived.mjs with the same code and loaded as images.
// Every entry carries the list of OpenCV operations used (shown in the HUD).
import { scope } from '../cv/matUtils.js';
import { todayStage, restoreStage, TODAY_OPS, RESTORE_OPS } from './stages/restore.js';
import { KMEANS_LEVELS } from './stages/kmeans.js';

export const ANALYSIS_SIDE = 2048;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`missing ${url} — run "npm run build:all"`));
    img.src = url;
  });
}

/** Draw an image into a canvas whose long side is `side` px. */
export function imageToCanvas(img, side = ANALYSIS_SIDE) {
  const s = Math.min(1, side / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}

function matToCanvas(cv, mat) {
  const c = document.createElement('canvas');
  cv.imshow(c, mat);
  return c;
}

/**
 * @param cv OpenCV.js module
 * @param paintingImg HTMLImageElement of the painting
 * @param onProgress (fraction, i18nKey)
 * @param derivedUrl base URL of the artwork's precomputed images (…/derived/)
 * @returns {{ stages: Record<string, {image, ops, ms?, caption}>, manifest }}
 */
export async function loadStageAssets(cv, paintingImg, onProgress = () => {}, derivedUrl = '/assets/artworks/las-meninas/derived/') {
  const DERIVED = derivedUrl;
  const stages = {};
  const yieldFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

  const analysis = imageToCanvas(paintingImg);
  stages.original = { image: analysis, ops: ['resize (INTER_AREA) → 2048 px'], caption: 'original' };

  // --- live stages (OpenCV.js in the browser) ---
  onProgress(0.1, 'load.today');
  await yieldFrame();
  scope((track) => {
    const rgba = track(cv.imread(analysis));
    const rgb = track(new cv.Mat());
    cv.cvtColor(rgba, rgb, cv.COLOR_RGBA2RGB);

    let t0 = performance.now();
    const today = track(todayStage(cv, rgb));
    stages.today = { image: matToCanvas(cv, today), ops: TODAY_OPS, ms: Math.round(performance.now() - t0), caption: 'today' };

    t0 = performance.now();
    const r = restoreStage(cv, rgb);
    track(r.mat);
    stages.restore = { image: matToCanvas(cv, r.mat), ops: RESTORE_OPS, ms: Math.round(performance.now() - t0), caption: 'restore', stats: r.stats };
  });

  // --- precomputed stages ---
  onProgress(0.4, 'load.derived');
  let manifest = { files: {} };
  try { manifest = await (await fetch(`${DERIVED}manifest.json`)).json(); } catch { /* shown as missing */ }
  // "Painting in reverse": the stroke-based build-up (tools/build-strokes.mjs) when its images exist,
  // otherwise the k-means quantisation (the same stage keys, so nothing downstream changes).
  const hasStrokes = !!manifest.files?.['strokes_4.jpg'];
  const files = [
    ...KMEANS_LEVELS.map((l) => [`kmeans${l.k}`, hasStrokes ? `strokes_${l.k}.jpg` : `kmeans_${l.k}.jpg`]),
    ['edges', 'edges.png'], ['strokes', 'strokes.png'],
    ['front', 'layer_front.png'], ['mid', 'layer_mid.png'], ['background', 'background.jpg'],
    ['labels', 'labels.png'], ['saliency', 'saliency.png'],
    ...(manifest.files?.['depth.png'] ? [['depth', 'depth.png']] : []),
  ];
  let done = 0;
  await Promise.all(files.map(async ([key, file]) => {
    const image = await loadImage(DERIVED + file);
    const m = manifest.files[file] ?? {};
    stages[key] = { image, ops: m.ops ?? [], ms: m.ms, caption: key, file };
    onProgress(0.4 + 0.55 * (++done / files.length), 'load.derived');
  }));
  return { stages, manifest };
}
