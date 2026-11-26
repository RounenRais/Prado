// "Tour Into the Picture" (Horry, Anjyo & Arai, SIGGRAPH 1997) geometry for
// a one-point-perspective painting. Pure functions (no OpenCV, no three.js):
// shared by the offline builder (rectification) and the browser (3D room).
//
// Frame: the artwork's local frame — the canvas is the plane z = 0, centred at
// the origin, w × h metres, x right, y up; the eye E = (0, 0, D) is the focus
// pose. Image coordinates (u, v) ∈ [0, 1]² have v pointing down.
//
// The back wall is an inner rectangle of the image; its plane is parallel to
// the canvas at depth (λ_b − 1)·D, so its corners are E + λ_b·(C − E). The
// floor, ceiling and side walls each contain one back-wall edge and the
// receding direction r = (P_vp − E)/|P_vp − E| (lines through the vanishing
// point are images of lines parallel to r). Everything therefore reprojects
// exactly onto the painting from E; only λ_b (the room depth) is a free,
// art-directed parameter: the room is plausible, not metric.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => mul(a, 1 / Math.hypot(...a));
const len = (a) => Math.hypot(...a);

/** Canvas point (metres, z = 0) of image coordinates (u, v). Pure. */
export const canvasPoint = (u, v, w, h) => [(u - 0.5) * w, (0.5 - v) * h, 0];

/** Image coordinates of a 3D point seen from E (central projection onto z = 0). Pure. */
export function project(P, E, w, h) {
  const t = E[2] / (E[2] - P[2]);             // E + t·(P − E) has z = 0
  const x = E[0] + t * (P[0] - E[0]), y = E[1] + t * (P[1] - E[1]);
  return [x / w + 0.5, 0.5 - y / h];
}

/** Point where the line from a to b (image coords) reaches u = U or v = V. Pure. */
function extendTo(a, b, { u, v }) {
  const du = b[0] - a[0], dv = b[1] - a[1];
  const t = u !== undefined ? (u - a[0]) / du : (v - a[1]) / dv;
  return [a[0] + t * du, a[1] + t * dv];
}

/** λ of the ray E + λ(C − E) hitting the plane through Q with normal n. Pure. */
function rayPlane(E, C, Q, n) {
  const d = sub(C, E);
  return dot(sub(Q, E), n) / dot(d, n);
}

/**
 * Build the box.
 * @param tip {vp: [u, v], backWall: [u0, v0, u1, v1], depth: λ_b, margin}
 * @returns {E, r, planes: {back, floor, ceiling, left, right}} each plane:
 *   {corners3d: [4 × [x,y,z]] (texture order: 0 = (0,0) top-left, 1 = (1,0),
 *   2 = (1,1), 3 = (0,1)), corners2d: same in image coords, size: [width, height] m,
 *   normal}
 */
export function tipGeometry(tip, w, h, D) {
  const E = [0, 0, D];
  const [u0, v0, u1, v1] = tip.backWall;
  const vp = tip.vp;
  const lb = tip.depth;
  const m = tip.margin ?? 0.08;                       // reach a little beyond the image edge
  const P = (u, v) => canvasPoint(u, v, w, h);
  const B = (u, v) => add(E, mul(sub(P(u, v), E), lb));
  const r = norm(sub(P(vp[0], vp[1]), E));
  const tl = [u0, v0], tr = [u1, v0], br = [u1, v1], bl = [u0, v1];
  const B3 = { tl: B(u0, v0), tr: B(u1, v0), br: B(u1, v1), bl: B(u0, v1) };

  // a plane through two back corners, containing r; near edge where its
  // VP rays leave the image (+margin)
  const side = (c1, c2, k1, k2, edge) => {
    const n = norm(cross(sub(B3[k2], B3[k1]), r));
    const n1 = extendTo(vp, c1, edge), n2 = extendTo(vp, c2, edge);
    const N1 = add(E, mul(sub(P(...n1), E), rayPlane(E, P(...n1), B3[k1], n)));
    const N2 = add(E, mul(sub(P(...n2), E), rayPlane(E, P(...n2), B3[k1], n)));
    return { n, n1, n2, N1, N2 };
  };
  const quad = (c3, c2, normal) => ({
    corners3d: c3, corners2d: c2, normal,
    size: [len(sub(c3[1], c3[0])), len(sub(c3[3], c3[0]))],
  });

  const F = side(bl, br, 'bl', 'br', { v: 1 + m });
  const Cl = side(tl, tr, 'tl', 'tr', { v: -m });
  const R = side(tr, br, 'tr', 'br', { u: 1 + m });
  const L = side(tl, bl, 'tl', 'bl', { u: -m });
  const up = (n) => (n[1] < 0 ? mul(n, -1) : n);     // floor normal points up
  const planes = {
    back: quad([B3.tl, B3.tr, B3.br, B3.bl], [tl, tr, br, bl], [0, 0, 1]),
    // texture top = far edge (back wall), bottom = near edge
    floor: quad([B3.bl, B3.br, F.N2, F.N1], [bl, br, F.n2, F.n1], up(F.n)),
    ceiling: quad([Cl.N1, Cl.N2, B3.tr, B3.tl], [Cl.n1, Cl.n2, tr, tl], mul(up(Cl.n), -1)),
    right: quad([B3.tr, R.N1, R.N2, B3.br], [tr, R.n1, R.n2, br], R.n[0] > 0 ? mul(R.n, -1) : R.n),
    left: quad([L.N1, B3.tl, B3.bl, L.N2], [L.n1, tl, bl, L.n2], L.n[0] < 0 ? mul(L.n, -1) : L.n),
  };
  return { E, r, planes, floorPlane: { point: B3.bl, normal: F.n }, backDepth: (lb - 1) * D };
}

/**
 * Depth factor λ of a figure standing at image point (u, v) on the floor:
 * the ray E → C(u, v) meets the floor plane at E + λ(C − E). Below the
 * horizon this is the 1 / (v − v_horizon) law of a ground plane. Pure.
 */
export function floorLambda(geom, u, v, w, h) {
  const C = canvasPoint(u, v, w, h);
  return rayPlane(geom.E, C, geom.floorPlane.point, geom.floorPlane.normal);
}

/**
 * Billboard for a figure: a plane parallel to the canvas through its floor
 * contact point, spanning the figure's image bounding box (so it reprojects
 * exactly onto the figure from E). λ is clamped to [λmin, λ_back]. Pure.
 * @param bbox [u0, v0, u1, v1], @param contact [u, v]
 */
export function billboard(geom, tip, bbox, contact, w, h, lmin = 1.02) {
  let lam = floorLambda(geom, contact[0], contact[1], w, h);
  if (!(lam > 0) || contact[1] <= tip.backWall[3]) lam = tip.depth; // at/behind the back wall line
  lam = Math.min(tip.depth * 0.98, Math.max(lmin, lam));
  const E = geom.E;
  const corner = (u, v) => add(E, mul(sub(canvasPoint(u, v, w, h), E), lam));
  const [a, b, c, d] = [corner(bbox[0], bbox[1]), corner(bbox[2], bbox[1]), corner(bbox[2], bbox[3]), corner(bbox[0], bbox[3])];
  return {
    lambda: lam, depth: (lam - 1) * E[2],
    center: mul(add(a, c), 0.5), size: [len(sub(b, a)), len(sub(d, a))], corners3d: [a, b, c, d],
  };
}

/**
 * Homography (3×3, row-major) mapping 4 source points to 4 destination points
 * (direct linear solve, like cv.getPerspectiveTransform). Pure — used by tests
 * to check the rectification maps independently of OpenCV.
 */
export function homography(src, dst) {
  const A = [], bb = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [X, Y] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -X * x, -X * y]); bb.push(X);
    A.push([0, 0, 0, x, y, 1, -Y * x, -Y * y]); bb.push(Y);
  }
  // Gaussian elimination
  const n = 8;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r2 = c + 1; r2 < n; r2++) if (Math.abs(A[r2][c]) > Math.abs(A[p][c])) p = r2;
    [A[c], A[p]] = [A[p], A[c]]; [bb[c], bb[p]] = [bb[p], bb[c]];
    for (let r2 = 0; r2 < n; r2++) {
      if (r2 === c) continue;
      const f = A[r2][c] / A[c][c];
      for (let k = c; k < n; k++) A[r2][k] -= f * A[c][k];
      bb[r2] -= f * bb[c];
    }
  }
  const x = bb.map((v, i) => v / A[i][i]);
  return [x[0], x[1], x[2], x[3], x[4], x[5], x[6], x[7], 1];
}

export const applyH = (H, [x, y]) => {
  const z = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / z, (H[3] * x + H[4] * y + H[5]) / z];
};
