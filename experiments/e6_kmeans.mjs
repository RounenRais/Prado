// E6: colour-quantisation fidelity of the "painting in reverse" stage: PSNR, SSIM and mean CIE ΔE76 against the
// original, for k = 64, 16, 8, 4 (k-means in Lab on a 360 px sample, bilateral pre-smoothing, median on labels).
import { IDS, loadRgb, loadDerivedRgb, ssimMap, psnr, mean, round } from './lib.mjs';

const KS = [64, 16, 8, 4];
export async function run(cv) {
  const rows = [];
  for (const id of IDS) {
    const rgb = await loadRgb(cv, id, 1024);
    const gray = new cv.Mat(); cv.cvtColor(rgb, gray, cv.COLOR_RGB2GRAY);
    const labA = new cv.Mat(); cv.cvtColor(rgb, labA, cv.COLOR_RGB2Lab);
    const row = { id, k: {} };
    for (const k of KS) {
      const q = await loadDerivedRgb(cv, id, `kmeans_${k}.jpg`, rgb.cols, rgb.rows);
      const qg = new cv.Mat(); cv.cvtColor(q, qg, cv.COLOR_RGB2GRAY);
      const sm = ssimMap(cv, gray, qg);
      const labB = new cv.Mat(); cv.cvtColor(q, labB, cv.COLOR_RGB2Lab);
      let de = 0; const a = labA.data, b = labB.data, N = rgb.cols * rgb.rows;
      for (let i = 0; i < N; i++) {
        const dl = (a[3 * i] - b[3 * i]) * 100 / 255, da = a[3 * i + 1] - b[3 * i + 1], db = a[3 * i + 2] - b[3 * i + 2];
        de += Math.sqrt(dl * dl + da * da + db * db);
      }
      // distinct colours actually present (4 bits per channel buckets, to ignore JPEG noise)
      const set = new Set(); for (let i = 0; i < N; i++) set.add(((q.data[3 * i] >> 3) << 10) | ((q.data[3 * i + 1] >> 3) << 5) | (q.data[3 * i + 2] >> 3));
      row.k[k] = { psnr: round(psnr(rgb, q), 2), ssim: round(mean(Array.from(sm.data32F)), 4), deltaE: round(de / N, 2), colours: set.size };
      q.delete(); qg.delete(); sm.delete(); labB.delete();
    }
    gray.delete(); labA.delete(); rgb.delete();
    rows.push(row);
  }
  const summary = {};
  for (const k of KS) summary[k] = { psnr: round(mean(rows.map((r) => r.k[k].psnr)), 2), ssim: round(mean(rows.map((r) => r.k[k].ssim)), 4), deltaE: round(mean(rows.map((r) => r.k[k].deltaE)), 2), colours: round(mean(rows.map((r) => r.k[k].colours)), 0) };
  return { metric: 'fidelity of the quantised picture to the original (1024 px)', ks: KS, rows, summary };
}
