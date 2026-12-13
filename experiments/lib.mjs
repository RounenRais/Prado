// Shared helpers for the experiments (Node + the same OpenCV.js modules as the app).
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import { loadCvNode } from '../tools/cv-node.mjs';
import { matFromBuffer, fitLongSide, scope } from '../src/cv/matUtils.js';

export const IDS = ['las-meninas', 'goya-3-mayo', 'breda', 'saturn', 'goya-dog', 'annunciation', 'las-hilanderas', 'carlos-v-muhlberg'];
import { fileURLToPath } from 'node:url';
export const ROOT = fileURLToPath(new URL('..', import.meta.url)).split(String.fromCharCode(92)).join('/');
export const cvPromise = loadCvNode();

export async function loadRgb(cv, id, side = 2048) {
  const { data, info } = await sharp(`${ROOT}assets/artworks/${id}/painting.jpg`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const full = matFromBuffer(cv, data, info.width, info.height, 3);
  const rgb = fitLongSide(cv, full, side, cv.INTER_AREA);
  full.delete();
  return rgb;
}
export const loadMotifs = async (id) => JSON.parse(await readFile(`${ROOT}assets/artworks/${id}/motifs.json`, 'utf8'));
export async function loadLabels(id, w, h) {
  return sharp(`${ROOT}assets/artworks/${id}/derived/labels.png`).resize(w, h, { kernel: 'nearest' }).extractChannel(0).raw().toBuffer();
}
export async function loadDerivedRgb(cv, id, file, w, h) {
  const { data, info } = await sharp(`${ROOT}assets/artworks/${id}/derived/${file}`).removeAlpha().resize(w, h).raw().toBuffer({ resolveWithObject: true });
  return matFromBuffer(cv, data, info.width, info.height, 3);
}

/** Gaussian-window SSIM (Wang et al. 2004; 11×11, σ 1.5) of two CV_8UC1 Mats; returns the per-pixel map (CV_32F). Caller deletes. */
export function ssimMap(cv, a8, b8) {
  return scope((track, keep) => {
    const a = track(new cv.Mat()), b = track(new cv.Mat());
    a8.convertTo(a, cv.CV_32F); b8.convertTo(b, cv.CV_32F);
    const C1 = (0.01 * 255) ** 2, C2 = (0.03 * 255) ** 2;
    const g = (m) => { const o = track(new cv.Mat()); cv.GaussianBlur(m, o, new cv.Size(11, 11), 1.5); return o; };
    const mul = (x, y) => { const o = track(new cv.Mat()); cv.multiply(x, y, o); return o; };
    const muA = g(a), muB = g(b);
    const aa = g(mul(a, a)), bb = g(mul(b, b)), ab = g(mul(a, b));
    const muA2 = mul(muA, muA), muB2 = mul(muB, muB), muAB = mul(muA, muB);
    const sA = track(new cv.Mat()), sB = track(new cv.Mat()), sAB = track(new cv.Mat());
    cv.subtract(aa, muA2, sA); cv.subtract(bb, muB2, sB); cv.subtract(ab, muAB, sAB);
    const num1 = track(new cv.Mat()), num2 = track(new cv.Mat()), den1 = track(new cv.Mat()), den2 = track(new cv.Mat());
    muAB.convertTo(num1, -1, 2, C1);
    sAB.convertTo(num2, -1, 2, C2);
    cv.add(muA2, muB2, den1); den1.convertTo(den1, -1, 1, C1);
    cv.add(sA, sB, den2); den2.convertTo(den2, -1, 1, C2);
    const num = mul(num1, num2), den = mul(den1, den2);
    const out = keep(new cv.Mat());
    cv.divide(num, den, out);
    return out;
  });
}

/** PSNR (dB) over pixels where mask != 0 (or all), two same-size 8-bit Mats (any channels). */
export function psnr(a, b, mask = null) {
  const x = a.data, y = b.data, ch = a.channels();
  let se = 0, n = 0;
  for (let i = 0; i < x.length / ch; i++) {
    if (mask && !mask[i]) continue;
    for (let c = 0; c < ch; c++) { const d = x[i * ch + c] - y[i * ch + c]; se += d * d; }
    n += ch;
  }
  const mse = se / Math.max(1, n);
  return mse < 1e-9 ? 99 : 10 * Math.log10(255 * 255 / mse);
}

export const mean = (v) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
export const median = (v) => { const s = [...v].sort((a, b) => a - b); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
export const round = (x, d = 3) => (Number.isFinite(x) ? +x.toFixed(d) : null);
