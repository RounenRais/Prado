// Pure geometry and timing of the "dive into the painting" (no three.js).
//
// Frame: the artwork's local frame — canvas in the plane z = 0, centred at the
// origin, the viewer on +z. A layer at depth d sits at z = -d.
// The layers are static during the dive: each is scaled by (D + d) / D, where
// D is the focus distance, so from the focus pose they project exactly onto
// the painting. The camera then really moves toward and past the picture
// plane, which gives true perspective parallax (near layers grow faster).

export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const smoothstep = (a, b, x) => { const u = clamp01((x - a) / (b - a)); return u * u * (3 - 2 * u); };
export const smootherstep = (x) => { const u = clamp01(x); return u * u * u * (u * (u * 6 - 15) + 10); };
const lerp = (a, b, k) => a + (b - a) * k;

/** Default dive depths (metres behind the picture plane) for a 3.18 m tall painting. */
export const DIVE_DEPTHS = { front: 0.9, mid: 2.2, background: 3.6 };

/**
 * Depth scale for a painting of height h (m): small pictures get a shallower world.
 * Pure.
 */
export function depthScale(h) { return Math.min(1.1, Math.max(0.45, h / 3.18)); }

/** Per-artwork dive depths, scaled by size; registry `dive.dive_depths` overrides. */
export function diveDepths(h, override = {}) {
  const s = depthScale(h);
  const d = { ...DIVE_DEPTHS };
  for (const k of Object.keys(d)) d[k] *= s;
  return { ...d, ...override };
}

/**
 * How far the view may exceed the mid layer's width (1 = exactly the mid layer).
 * For a painting narrower than the screen we show a little of the (mirrored /
 * feathered) overscan rather than crop most of the picture away.
 */
export function fillFactor(screenAspect, paintingAspect, max = 1.35) {
  return Math.min(max, Math.max(1, screenAspect / paintingAspect));
}

/**
 * Vertical field of view (degrees) inside the dive for a camera at distance e
 * in front of the picture plane: the visible width at the mid layer equals
 * F × the mid layer's width (a dolly-zoom that keeps the mid ground framed).
 */
export function insideFov({ e, D, w, dMid, aspect, F }) {
  const halfW = F * (w / 2) * (D + dMid) / D;              // visible half-width at the mid layer
  const T = halfW / (aspect * (e + dMid));                   // tan(vfov / 2)
  return 2 * Math.atan(T) * 180 / Math.PI;
}

/**
 * Camera distance at which the canvas (z = 0) fills the whole screen under the
 * inside-fov rule: from here on the gallery is invisible and the layered
 * scene can be rendered directly. Infinity when it always fills. Pure.
 */
export function switchDistance({ D, dMid, F }) {
  const den = F * (D + dMid) - D;
  return den <= 0 ? Infinity : (D * dMid) / den;
}

/** Final camera distance in front of the picture plane (it has passed the frame). */
export const endDistance = (D) => 0.19 * D;

/**
 * Key timeline of the dive for an eased progress value d ∈ [0, 1].
 *   0.00–0.50  approach: lights fade, vignette grows, dolly + zoom toward the canvas
 *   0.50       the canvas fills the screen: cross the picture plane (warm flash)
 *   0.50–1.00  inside: keep moving into the scene, atmosphere comes alive
 * @returns camera distance e, fov (deg), and the effect amounts
 */
export function diveState(d, { D, w, dMid, aspect, F, galleryFov }) {
  const eS = Math.min(D * 0.92, switchDistance({ D, dMid, F }) * 0.95);
  const eE = Math.min(endDistance(D), eS * 0.8);
  let e, fov;
  if (d <= 0.5) {
    const k = smootherstep(d / 0.5);
    e = lerp(D, eS, k);
    const zoom = smoothstep(0.04, 0.46, d);
    fov = lerp(galleryFov, insideFov({ e, D, w, dMid, aspect, F }), zoom);
  } else {
    const k = smootherstep((d - 0.5) / 0.5);
    e = lerp(eS, eE, k);
    fov = insideFov({ e, D, w, dMid, aspect, F });
  }
  return {
    e, fov,
    inside: d >= 0.5 - 1e-6,                                      // render the layered scene directly
    lightsDim: 1 - smoothstep(0.0, 0.42, d),                 // gallery lights (1 = normal)
    vignette: smoothstep(0.0, 0.4, d) * 0.85 + 0.15 * smoothstep(0.5, 1, d),
    flash: Math.exp(-(((d - 0.5) / 0.045) ** 2)),            // warm bloom pulse at the crossing
    streaks: Math.exp(-(((d - 0.5) / 0.07) ** 2)),           // dust streaks (radial zoom blur)
    life: smoothstep(0.55, 0.9, d),                          // flicker, grain, drift, breathing, dust
    depthMix: smoothstep(0.02, 0.45, d),                     // time-travel depths → dive depths
    switchDistance: eS, endDistance: eE,
  };
}

/**
 * Extra scale for the background plate so that it covers the whole view at
 * the end of the dive (the deepest layer otherwise shrinks relative to the
 * view as the camera moves in, and its mirrored overscan would show).
 * The end pose is the worst case: (e + d_bg)/(e + d_mid) grows as e shrinks.
 * `pan` = [x, y] offset of the camera at the end (m), `margin` for head/drift.
 */
export function plateCover(p, dBg, pan = [0, 0], margin = [0.08, 0.06]) {
  const end = diveState(1, p);
  const T = Math.tan((end.fov * Math.PI) / 360);
  const needW = (end.e + dBg) * T * p.aspect + Math.abs(pan[0]) + margin[0];
  const needH = (end.e + dBg) * T + Math.abs(pan[1]) + margin[1];
  const s = (p.D + dBg) / p.D;
  const haveW = (p.w / 2) * s, haveH = ((p.h ?? p.w) / 2) * s;
  return Math.max(1, needW / haveW, needH / haveH) * 1.02;
}

/** Linear interpolation of a depth set (time-travel → dive). Pure. */
export function mixDepths(a, b, k) {
  const out = {};
  for (const key of Object.keys(b)) out[key] = lerp(a[key] ?? 0, b[key], k);
  return out;
}

/**
 * Turkish dative suffix for a year written in digits ("1656'ya", "1808'e"),
 * chosen by vowel harmony of the last spoken word. Pure.
 */
export function trDative(year) {
  const n = Math.abs(Math.trunc(Number(year)));
  const last = n % 10, tens = Math.floor(n / 10) % 10;
  const byDigit = ['', 'e', 'ye', 'e', 'e', 'e', 'ya', 'ye', 'e', 'a'];
  const byTens = ['', 'a', 'ye', 'a', 'a', 'ye', 'a', 'e', 'e', 'a'];
  let suf;
  if (last) suf = byDigit[last];
  else if (tens) suf = byTens[tens];
  else suf = 'e';                         // ends in "yüz" or "bin"
  return `${year}'${suf}`;
}
