import { describe, it, expect, beforeAll } from 'vitest';
import {
  insideFov, switchDistance, diveState, fillFactor, diveDepths, mixDepths, trDative,
} from '../../src/dive/diveMath.js';
import { DiveValue } from '../../src/dive/diveValue.js';
import { AutoJourney, JOURNEY } from '../../src/dive/autoJourney.js';
import { candle } from '../../src/dive/atmosphere.js';
import { compensatedSize } from '../../src/gallery/layerPortal.js';
import { loadCvNode } from '../../tools/cv-node.mjs';
import { findLightSource, quantile8 } from '../../src/vision/lightSource.js';

const tan = (deg) => Math.tan((deg * Math.PI) / 360);
// Las Meninas in the hall: h 3.18 m, w ≈ 2.76 m, focus distance at fov 50
const h = 3.18, w = 2.763, D = (h * 1.42) / 2 / tan(50);
const depths = diveDepths(h);
const P = { D, w, dMid: depths.mid, aspect: 1.6, F: fillFactor(1.6, w / h), galleryFov: 50 };

describe('dive geometry', () => {
  it('inside fov keeps the mid layer framed: visible width at the mid layer = F × its width', () => {
    for (const e of [D, 2, 1]) {
      const fov = insideFov({ e, ...P });
      const visibleHalfW = (e + P.dMid) * tan(fov) * P.aspect;
      const [midW] = compensatedSize(w, h, D, P.dMid);
      expect(visibleHalfW).toBeCloseTo(P.F * midW / 2, 6);
    }
  });
  it('at the switch distance the canvas exactly fills the screen width', () => {
    const eS = switchDistance(P);
    const fov = insideFov({ e: eS, ...P });
    expect(eS * tan(fov) * P.aspect).toBeCloseTo(w / 2, 6);
  });
  it('is continuous: starts at the focus pose with the gallery fov, crosses at 0.5, ends inside', () => {
    const s0 = diveState(0, P), s5 = diveState(0.5, P), s1 = diveState(1, P);
    expect(s0.e).toBeCloseTo(D, 6);
    expect(s0.fov).toBeCloseTo(50, 6);
    expect(s0.inside).toBe(false);
    expect(s5.inside).toBe(true);
    expect(s1.e).toBeLessThan(s5.e);
    expect(s5.flash).toBeCloseTo(1, 6);
    expect(s1.lightsDim).toBe(0);
    // no jumps along the path
    let prev = diveState(0, P);
    for (let d = 0.01; d <= 1.0001; d += 0.01) {
      const s = diveState(d, P);
      expect(Math.abs(s.e - prev.e)).toBeLessThan(0.25);
      expect(Math.abs(s.fov - prev.fov)).toBeLessThan(3);
      prev = s;
    }
  });
  it('before crossing, the canvas covers the whole view from the moment the scene is drawn directly', () => {
    const s = diveState(0.5, P);
    expect(s.e * tan(s.fov) * P.aspect).toBeLessThanOrEqual(w / 2 + 1e-9);
    expect(s.e * tan(s.fov)).toBeLessThanOrEqual(h / 2);
  });
  it('the foreground layer stays in front of the camera at the end', () => {
    expect(diveState(1, P).e + depths.front).toBeGreaterThan(0.5);
  });
  it('depths scale with picture size and can be mixed', () => {
    expect(diveDepths(1.435).background).toBeLessThan(diveDepths(3.18).background);
    expect(mixDepths({ a: 0, b: 2 }, { a: 4, b: 2 }, 0.5)).toEqual({ a: 2, b: 2 });
  });
});

describe('dive value', () => {
  it('plays forward in ~duration, can reverse midway', () => {
    const v = new DiveValue({ duration: 6 });
    v.play(1);
    for (let i = 0; i < 30; i++) v.update(0.1);
    expect(v.raw).toBeCloseTo(0.5, 6);
    v.play(0);
    for (let i = 0; i < 31; i++) v.update(0.1);
    expect(v.raw).toBe(0);
    expect(v.active).toBe(false);
  });
});

describe('auto journey', () => {
  it('walks t through all stages with holds, then asks for the dive', () => {
    const j = new AutoJourney();
    const caps = []; let end = null;
    j.addEventListener('caption', (e) => caps.push(e.detail));
    j.addEventListener('end', (e) => { end = e.detail; });
    j.start();
    let t = 0, steps = 0;
    while (j.active && steps < 1000) { t = j.update(0.05) ?? t; steps++; }
    expect(caps).toEqual([0, 1, 2, 3, 4]);
    expect(end).toBe('dive');
    expect(t).toBe(1);
    expect(steps * 0.05).toBeCloseTo(4 * (JOURNEY.move + JOURNEY.hold) + JOURNEY.hold, 0);
  });
  it('space skips ahead', () => {
    const j = new AutoJourney();
    j.start();
    j.skip(); j.update(0.01);         // leave the "today" hold at once
    expect(j.phase).toBe('move');
  });
});

describe('Turkish dative for years', () => {
  it('follows vowel harmony', () => {
    expect(trDative(1656)).toBe("1656'ya");
    expect(trDative(1808)).toBe("1808'e");
    expect(trDative(1625)).toBe("1625'e");
    expect(trDative(1823)).toBe("1823'e");
    expect(trDative(1630)).toBe("1630'a");
    expect(trDative(1600)).toBe("1600'e");
  });
});

describe('candle flicker', () => {
  it('stays within ±7 % exposure', () => {
    for (let t = 0; t < 30; t += 0.37) {
      const c = candle(t);
      expect(Math.abs(c.exposure - 1)).toBeLessThanOrEqual(0.07 + 1e-9);
      expect(c.warmth).toBeGreaterThanOrEqual(0); expect(c.warmth).toBeLessThanOrEqual(1);
    }
  });
});

describe('light source (threshold + connected components + moments)', () => {
  let cv;
  beforeAll(async () => { cv = await loadCvNode(); });
  it('quantile8', () => {
    expect(quantile8(new Uint8Array([0, 10, 20, 30, 40, 50, 60, 70, 80, 90]), 0.5)).toBe(40);
  });
  it('finds the centroid of the brightest region, skipping excluded pixels', () => {
    const m = new cv.Mat(200, 300, cv.CV_8UC3, new cv.Scalar(40, 35, 30));
    cv.circle(m, new cv.Point(225, 60), 14, new cv.Scalar(250, 240, 220), -1);  // a lamp
    cv.circle(m, new cv.Point(80, 140), 20, new cv.Scalar(255, 255, 255), -1);  // a white shirt (excluded)
    const allow = new cv.Mat(200, 300, cv.CV_8UC1, new cv.Scalar(255));
    cv.circle(allow, new cv.Point(80, 140), 30, new cv.Scalar(0), -1);
    const L = findLightSource(cv, m, { allow, top: 0.02 });
    expect(L.x).toBeCloseTo(225 / 300, 1);
    expect(L.y).toBeCloseTo(60 / 200, 1);
    const L2 = findLightSource(cv, m, { top: 0.02 });                        // without the mask: the shirt wins
    expect(L2.x).toBeCloseTo(80 / 300, 1);
    m.delete(); allow.delete();
  });
});

describe('plate coverage', () => {
  it('the scaled plate covers the end view (no mirrored overscan visible)', async () => {
    const { plateCover } = await import('../../src/dive/diveMath.js');
    const p = { D, w, h, dMid: depths.mid, aspect: 1.6, F: 1, galleryFov: 50 };
    const g = plateCover(p, depths.background, [0, -0.38], [0.08, 0.06]);
    expect(g).toBeGreaterThanOrEqual(1);
    expect(g).toBeLessThan(1.45);                     // a modest growth, not a zoom
    const end = diveState(1, p);
    const T = tan(end.fov);
    const s = (D + depths.background) / D * g;
    expect((end.e + depths.background) * T * 1.6 + 0.08).toBeLessThanOrEqual((w / 2) * s);
    expect((end.e + depths.background) * T + 0.38 + 0.06).toBeLessThanOrEqual((h / 2) * s);
  });
});
