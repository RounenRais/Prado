import { describe, it, expect } from 'vitest';
import { OneEuroFilter } from '../../src/vision/oneEuro.js';
import { Calibrator, headPose, eyeFromPose, LeanController, FACE_WIDTH_M } from '../../src/vision/calibration.js';
import { offAxisBounds } from '../../src/gallery/offAxis.js';
import { faceBoxFromBlob } from '../../src/vision/fallbackTracker.js';

describe('OneEuroFilter', () => {
  it('passes a constant through and suppresses jitter', () => {
    const f = new OneEuroFilter({ minCutoff: 1, beta: 0 });
    let out = 0, maxDev = 0;
    for (let i = 0; i < 300; i++) {
      out = f.filter(10 + (i % 2 ? 0.5 : -0.5), i / 60);   // ±0.5 jitter at 60 Hz
      if (i > 60) maxDev = Math.max(maxDev, Math.abs(out - 10));
    }
    expect(maxDev).toBeLessThan(0.1);
  });
  it('follows fast motion with less lag when beta > 0', () => {
    const slow = new OneEuroFilter({ minCutoff: 0.5, beta: 0 });
    const fast = new OneEuroFilter({ minCutoff: 0.5, beta: 1 });
    let a = 0, b = 0;
    for (let i = 0; i <= 30; i++) { const x = i * 2; a = slow.filter(x, i / 60); b = fast.filter(x, i / 60); }
    expect(60 - b).toBeLessThan(60 - a);
  });
});

describe('Calibrator', () => {
  const box = (cx, cy, w) => ({ x: cx - w / 2, y: cy - w / 2, w, h: w });
  it('stores the median baseline after 2 s of stillness', () => {
    const c = new Calibrator({ duration: 2, minSamples: 10 });
    let base = null;
    for (let i = 0; i <= 30; i++) base = c.add(box(160 + (i % 3) - 1, 120, 80 + (i % 2)), i / 15);
    expect(base).toEqual({ cx: 160, cy: 120, w: 80 });
  });
  it('restarts when the face is lost', () => {
    const c = new Calibrator({ duration: 2, minSamples: 5 });
    for (let i = 0; i < 20; i++) c.add(box(160, 120, 80), i / 15);
    c.add(null, 20 / 15);
    expect(c.calibrated).toBe(false);
    expect(c.progress(21 / 15)).toBe(0);
  });
  it('restarts when the user leans or moves during calibration', () => {
    const c = new Calibrator({ duration: 2, minSamples: 5 });
    for (let i = 0; i < 20; i++) c.add(box(160, 120, 80 + i * 2), i / 15); // leaning in
    expect(c.calibrated).toBe(false);
  });
});

describe('headPose / eyeFromPose', () => {
  const base = { cx: 160, cy: 120, w: 80 };
  it('is zero at the baseline', () => {
    const p = headPose({ x: 120, y: 80, w: 80, h: 80 }, base);
    expect(p.x).toBeCloseTo(0); expect(p.y).toBeCloseTo(0); expect(p.scale).toBe(1);
  });
  it('mirrors x (camera image) and flips y', () => {
    const p = headPose({ x: 80, y: 40, w: 80, h: 80 }, base); // face moved left & up in the image
    expect(p.x).toBeCloseTo(0.5);  // = user moved to THEIR right
    expect(p.y).toBeCloseTo(0.5);  // = up
  });
  it('converts to metres and leaning in brings the eye closer', () => {
    const e = eyeFromPose({ x: 1, y: 0, scale: 1.2 }, { viewDist: 0.6, gain: 1, gainZ: 1 });
    expect(e.x).toBeCloseTo(FACE_WIDTH_M);
    expect(e.z).toBeCloseTo(0.6 / 1.2 - 0.6);
    expect(e.z).toBeLessThan(0);
  });
});

describe('LeanController (dead-zone + hysteresis)', () => {
  it('ignores small leans, enters at the threshold and exits lower', () => {
    const l = new LeanController({ enterIn: 0.1, exitIn: 0.06 });
    expect(l.update(1.05)).toBe('neutral');
    expect(l.update(1.11)).toBe('in');
    expect(l.update(1.08)).toBe('in');      // hysteresis: still in
    expect(l.update(1.05)).toBe('neutral');
    expect(l.update(0.9)).toBe('out');
  });
  it('drives time forward when in, backward when out', () => {
    const l = new LeanController({ rateIn: 0.2, rateOut: 0.4 });
    l.update(1.3);
    expect(l.timeDelta(0.5)).toBeCloseTo(0.1);
    l.update(1.0); l.update(0.8);
    expect(l.timeDelta(0.5)).toBeCloseTo(-0.2);
  });
});

describe('offAxisBounds', () => {
  it('is symmetric for a centred eye and matches the screen at the near plane', () => {
    const b = offAxisBounds({ x: 0, y: 0, z: 0 }, 0.4, 0.3, 0.6, 0.6);
    expect(b).toEqual({ left: -0.4, right: 0.4, bottom: -0.3, top: 0.3 });
  });
  it('shifts the frustum opposite to the eye', () => {
    const b = offAxisBounds({ x: 0.1, y: 0, z: 0 }, 0.4, 0.3, 0.6, 0.6);
    expect(b.left).toBeCloseTo(-0.5); expect(b.right).toBeCloseTo(0.3);
  });
});

describe('faceBoxFromBlob', () => {
  it('trims a tall skin blob (face + neck) to a face-like aspect', () => {
    expect(faceBoxFromBlob({ x: 10, y: 20, width: 40, height: 100 })).toEqual({ x: 10, y: 20, w: 40, h: 54 });
  });
});
