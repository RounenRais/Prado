import { describe, it, expect, beforeAll } from 'vitest';
import { tipGeometry, project, floorLambda, billboard, homography, applyH, canvasPoint } from '../../src/vision/tip.js';
import {
  obliqueSegments, intersect, angularError, ransacVanishingPoint, refineLeastSquares, refineBackWall,
} from '../../src/vision/vanishingPoint.js';
import { loadCvNode } from '../../tools/cv-node.mjs';

const w = 2.76, h = 3.18, D = 4.84;
const tip = { vp: [0.57, 0.565], backWall: [0.166, 0.313, 0.718, 0.7], depth: 3.5, margin: 0.08 };
const close2 = (a, b, d = 6) => { expect(a[0]).toBeCloseTo(b[0], d); expect(a[1]).toBeCloseTo(b[1], d); };

describe('Tour Into the Picture geometry', () => {
  const g = tipGeometry(tip, w, h, D);
  it('every plane corner reprojects onto its image corner from the eye', () => {
    for (const pl of Object.values(g.planes)) {
      pl.corners3d.forEach((P, i) => close2(project(P, g.E, w, h), pl.corners2d[i]));
    }
  });
  it('the back wall is parallel to the canvas at (λ − 1)·D', () => {
    for (const P of g.planes.back.corners3d) expect(P[2]).toBeCloseTo(D * (1 - tip.depth), 9);
    expect(g.backDepth).toBeCloseTo((tip.depth - 1) * D, 9);
  });
  it('box planes share their edges (floor meets back wall, right wall meets ceiling)', () => {
    close2(g.planes.floor.corners3d[0], g.planes.back.corners3d[3]);
    close2(g.planes.right.corners3d[0], g.planes.back.corners3d[1]);
    // receding edges point at the vanishing point
    const f = g.planes.floor.corners2d;
    const err = angularError([f[0][0], f[0][1], f[3][0], f[3][1]], tip.vp);
    expect(err).toBeLessThan(1e-9);
  });
  it('floor depth follows the 1 / (v − v_horizon) law (receding direction ⟂ canvas: exact)', () => {
    const t2 = { ...tip, vp: [0.5, 0.5] };                        // eye on the VP axis
    const g2 = tipGeometry(t2, w, h, D);
    const vh = 0.5, v1 = t2.backWall[3];
    for (const v of [0.75, 0.85, 0.95]) {
      expect(floorLambda(g2, 0.5, v, w, h)).toBeCloseTo(t2.depth * (v1 - vh) / (v - vh), 6);
    }
  });
  it('a billboard stands on the floor and reprojects onto the figure bounding box', () => {
    const bbox = [0.4, 0.64, 0.6, 0.93], contact = [0.5, 0.92];
    const b = billboard(g, tip, bbox, contact, w, h);
    expect(b.lambda).toBeGreaterThan(1);
    expect(b.lambda).toBeLessThan(tip.depth);
    close2(project(b.corners3d[0], g.E, w, h), [bbox[0], bbox[1]]);
    close2(project(b.corners3d[2], g.E, w, h), [bbox[2], bbox[3]]);
    // its bottom edge touches the floor plane at the contact row
    const n = g.floorPlane.normal, Q = g.floorPlane.point;
    const foot = [(b.corners3d[2][0] + b.corners3d[3][0]) / 2, b.corners3d[3][1], b.corners3d[3][2]];
    const footOnFloorAt = project(foot, g.E, w, h);
    expect(footOnFloorAt[1]).toBeCloseTo(bbox[3], 6);
    const contact3 = canvasPoint(...contact, w, h).map((c, i) => g.E[i] + b.lambda * (c - g.E[i]));
    expect(Math.abs((contact3[0] - Q[0]) * n[0] + (contact3[1] - Q[1]) * n[1] + (contact3[2] - Q[2]) * n[2])).toBeLessThan(1e-9);
  });
  it('figures nearer the bottom of the picture stand nearer the viewer', () => {
    expect(floorLambda(g, 0.5, 0.95, w, h)).toBeLessThan(floorLambda(g, 0.5, 0.8, w, h));
  });
});

describe('homography (rectification maps)', () => {
  let cv;
  beforeAll(async () => { cv = await loadCvNode(); });
  it('matches cv.getPerspectiveTransform and maps the quad corners', () => {
    const src = [[100, 120], [480, 90], [520, 400], [60, 380]], dst = [[0, 0], [300, 0], [300, 200], [0, 200]];
    const H = homography(src, dst);
    src.forEach((p, i) => close2(applyH(H, p), dst[i], 6));
    const M = cv.getPerspectiveTransform(cv.matFromArray(4, 1, cv.CV_32FC2, src.flat()), cv.matFromArray(4, 1, cv.CV_32FC2, dst.flat()));
    const m = M.data64F;
    for (let i = 0; i < 9; i++) expect(m[i] / m[8]).toBeCloseTo(H[i], 4);
    M.delete();
  });
});

describe('vanishing point (RANSAC on segments)', () => {
  // synthetic room: receding edges toward (600, 380) + horizontal/vertical clutter + outliers
  const vp = [600, 380];
  const segs = [];
  const toward = (x, y, t0, t1) => [x + (vp[0] - x) * t0, y + (vp[1] - y) * t0, x + (vp[0] - x) * t1, y + (vp[1] - y) * t1];
  for (const [x, y] of [[0, 0], [1200, 0], [0, 900], [1200, 900], [0, 300], [1200, 700], [300, 900], [900, 0]]) segs.push(toward(x, y, 0.1, 0.5));
  for (let i = 0; i < 10; i++) segs.push([100 + i * 90, 600, 160 + i * 90, 600]);   // horizontals
  for (let i = 0; i < 10; i++) segs.push([80 + i * 100, 100, 80 + i * 100, 260]);   // verticals
  segs.push([50, 50, 400, 850], [900, 820, 1100, 100], [700, 600, 1150, 650]);      // outliers
  it('drops near-horizontal/vertical segments', () => {
    // 7 receding edges (the one from (0, 300) is only 7.6° from horizontal) + 2 oblique outliers
    expect(obliqueSegments(segs).length).toBe(9);
  });
  it('finds the converging point and ignores outliers', () => {
    const r = ransacVanishingPoint(obliqueSegments(segs), { region: { x0: 300, y0: 200, x1: 900, y1: 600 } });
    expect(r.inliers.length).toBe(7);
    expect(r.point[0]).toBeCloseTo(vp[0], 3);
    expect(r.point[1]).toBeCloseTo(vp[1], 3);
  });
  it('intersection and least squares agree on exact lines', () => {
    close2(intersect([0, 0, 10, 10], [0, 10, 10, 0]), [5, 5]);
    close2(refineLeastSquares([[0, 0, 10, 10], [0, 10, 10, 0], [5, 0, 5, 10]], [0, 0]), [5, 5], 6);
  });
  it('snaps a rough back wall to nearby strong edges', () => {
    const lines = [[200, 302, 800, 302], [210, 701, 790, 701], [203, 310, 203, 690], [797, 320, 797, 680]];
    const r = refineBackWall(lines, { x0: 210, y0: 290, x1: 790, y1: 710 }, 25);
    expect(r.rect).toEqual({ x0: 204, y0: 302, x1: 798, y1: 702 });   // 2-px bins
  });
});
