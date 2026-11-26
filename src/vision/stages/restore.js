// Stage 0 ("today") and Stage 1 ("original colours — SIMULATION").
// Both run in the browser at load time on the ~2048 px analysis image.
import { scope } from '../../cv/matUtils.js';

export const TODAY_OPS = ['cvtColor(RGB→Lab)', 'CLAHE(clip 1.6, 8×8) on L', 'GaussianBlur', 'addWeighted (unsharp / high-pass)'];
export const RESTORE_OPS = ['cvtColor(RGB→Lab)', 'mean (gray-world a*, b*)', 'per-channel gain/offset (convertTo)', 'percentile stretch of L', 'cvtColor(Lab→RGB)'];

/**
 * Stage 0 — "today": emphasise surface texture (brush marks, craquelure)
 * by applying CLAHE to the lightness channel only and adding a high-pass
 * (unsharp-mask) component. Colours (a*, b*) are untouched.
 * @param cv OpenCV.js module
 * @param rgb CV_8UC3 RGB Mat
 * @returns new CV_8UC3 RGB Mat (caller deletes)
 */
export function todayStage(cv, rgb, { clip = 1.6, highpass = 0.55, sigma = 2.2 } = {}) {
  return scope((track, keep) => {
    const lab = track(new cv.Mat());
    cv.cvtColor(rgb, lab, cv.COLOR_RGB2Lab);
    const ch = track(new cv.MatVector());
    cv.split(lab, ch);
    const L = track(ch.get(0));

    const clahe = track(new cv.CLAHE(clip, new cv.Size(8, 8)));
    const Lc = track(new cv.Mat());
    clahe.apply(L, Lc);

    // high-pass = Lc - blur(Lc); result = Lc + highpass * (Lc - blur)
    const blur = track(new cv.Mat());
    cv.GaussianBlur(Lc, blur, new cv.Size(0, 0), sigma);
    const sharp = track(new cv.Mat());
    cv.addWeighted(Lc, 1 + highpass, blur, -highpass, 0, sharp);

    // Blend back toward the original L so the effect stays "subtle".
    const Lout = track(new cv.Mat());
    cv.addWeighted(sharp, 0.7, L, 0.3, 0, Lout);

    const merged = track(new cv.MatVector());
    merged.push_back(Lout); merged.push_back(track(ch.get(1))); merged.push_back(track(ch.get(2)));
    const lab2 = track(new cv.Mat());
    cv.merge(merged, lab2);
    const out = keep(new cv.Mat());
    cv.cvtColor(lab2, out, cv.COLOR_Lab2RGB);
    return out;
  });
}

/**
 * Stage 1 — SIMULATED removal of yellowed varnish.
 * Aged varnish shifts the image toward yellow/brown (positive b*, slightly
 * positive a*) and compresses contrast. We (1) apply a partial gray-world
 * correction in Lab: shift the mean a* and b* toward neutral (128 in 8-bit Lab),
 * (2) give a* and b* a small gain to recover chroma, (3) stretch L between its
 * 0.5 % and 99.5 % percentiles. This is a plausible illustration, NOT a
 * reconstruction of the real original colours.
 * @returns { mat, stats } — mat is CV_8UC3 RGB (caller deletes)
 */
export function restoreStage(cv, rgb, { strength = 0.75, chroma = 1.12, lowPct = 0.005, highPct = 0.995 } = {}) {
  return scope((track, keep) => {
    const lab = track(new cv.Mat());
    cv.cvtColor(rgb, lab, cv.COLOR_RGB2Lab);
    const ch = track(new cv.MatVector());
    cv.split(lab, ch);
    const L = track(ch.get(0)), A = track(ch.get(1)), B = track(ch.get(2));

    const meanA = cv.mean(A)[0], meanB = cv.mean(B)[0];
    // out = chroma * (x - 128) + 128 - strength * chroma * (mean - 128)
    const shiftA = 128 - chroma * 128 - strength * chroma * (meanA - 128);
    const shiftB = 128 - chroma * 128 - strength * chroma * (meanB - 128);
    const A2 = track(new cv.Mat()), B2 = track(new cv.Mat());
    A.convertTo(A2, -1, chroma, shiftA);
    B.convertTo(B2, -1, chroma, shiftB);

    const [lo, hi] = percentiles(L.data, lowPct, highPct);
    const gain = 255 / Math.max(1, hi - lo);
    const L2 = track(new cv.Mat());
    L.convertTo(L2, -1, gain, -lo * gain);

    const merged = track(new cv.MatVector());
    merged.push_back(L2); merged.push_back(A2); merged.push_back(B2);
    const lab2 = track(new cv.Mat());
    cv.merge(merged, lab2);
    const out = keep(new cv.Mat());
    cv.cvtColor(lab2, out, cv.COLOR_Lab2RGB);
    return { mat: out, stats: { meanA, meanB, lo, hi } };
  });
}

/** Percentiles of 8-bit data via a 256-bin histogram. Pure function. */
export function percentiles(data, lowPct, highPct) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i++) hist[data[i]]++;
  const n = data.length;
  let acc = 0, lo = 0, hi = 255;
  let foundLo = false;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (!foundLo && acc >= lowPct * n) { lo = v; foundLo = true; }
    if (acc >= highPct * n) { hi = v; break; }
  }
  return [lo, hi];
}
