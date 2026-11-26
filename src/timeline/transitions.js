// Pure functions that map the continuous time value t ∈ [0, 1] to stages.
// t = 0 → "today", t = 1 → "1656, the painting's world". Five key stages sit
// at t = 0, 0.25, 0.5, 0.75 and 1; between them the shader cross-fades.

export const STAGES = [
  { id: 'today', t: 0 },
  { id: 'restore', t: 0.25 },
  { id: 'reverse', t: 0.5 },
  { id: 'sketch', t: 0.75 },
  { id: 'scene1656', t: 1 },
];

export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const smoothstep = (a, b, x) => { const u = clamp01((x - a) / (b - a)); return u * u * (3 - 2 * u); };

/**
 * Which transition segment t is in.
 * @returns {{ seg: 0|1|2|3, u: number, nearest: 0..4 }}
 *   seg 0: today→restore, 1: restore→k-means (un-painting), 2: k-means→underdrawing,
 *   3: underdrawing→1656 layers. u is the 0..1 progress inside the segment.
 */
export function segmentAt(t) {
  const s = clamp01(t) * 4;
  const seg = Math.min(3, Math.floor(s));
  return { seg, u: s - seg, nearest: Math.round(s) };
}

/**
 * Inside segment 1 the picture "un-paints" through the k-means levels.
 * Images: [restore, k64, k16, k8, k4]; returns the pair to blend and the mix.
 */
export function kmeansBlend(u) {
  const p = clamp01(u) * 4;
  const i = Math.min(3, Math.floor(p));
  return { from: i, to: i + 1, mix: smoothstep(0, 1, p - i) };
}

/**
 * Segment 2: colour masses fade to bare canvas while strokes are drawn.
 * Returns { paint: 0..1 (how much k-means colour remains), draw: 0..~1.02
 * (stroke-time threshold; a stroke whose time < draw is visible) }.
 */
export function sketchProgress(u) {
  return {
    paint: 1 - smoothstep(0.0, 0.45, u),
    draw: smoothstep(0.1, 1, u) * 1.02,
  };
}

/** Segment 3: how much of the layered 1656 scene shows, and the layer separation. */
export function sceneProgress(u) {
  return { mix: smoothstep(0, 0.5, u), separation: smoothstep(0.2, 1, u) };
}
