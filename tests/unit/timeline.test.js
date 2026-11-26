import { describe, it, expect } from 'vitest';
import { segmentAt, kmeansBlend, sketchProgress, sceneProgress, smoothstep } from '../../src/timeline/transitions.js';
import { TimeValue, smoothTowards } from '../../src/timeline/timeValue.js';
import { compensatedSize } from '../../src/gallery/layerPortal.js';

describe('segmentAt', () => {
  it('maps t to segments and nearest stage', () => {
    expect(segmentAt(0)).toEqual({ seg: 0, u: 0, nearest: 0 });
    expect(segmentAt(0.25)).toMatchObject({ seg: 1, nearest: 1 });
    expect(segmentAt(0.6).seg).toBe(2);
    expect(segmentAt(1)).toEqual({ seg: 3, u: 1, nearest: 4 });
    expect(segmentAt(1.5)).toEqual({ seg: 3, u: 1, nearest: 4 });   // clamped
    expect(segmentAt(-1)).toEqual({ seg: 0, u: 0, nearest: 0 });
  });
});

describe('stage blends', () => {
  it('kmeansBlend walks restore→k64→k16→k8→k4', () => {
    expect(kmeansBlend(0)).toEqual({ from: 0, to: 1, mix: 0 });
    expect(kmeansBlend(0.5)).toEqual({ from: 2, to: 3, mix: 0 });
    expect(kmeansBlend(1)).toEqual({ from: 3, to: 4, mix: 1 });
  });
  it('sketchProgress: paint fades out, strokes complete', () => {
    expect(sketchProgress(0)).toEqual({ paint: 1, draw: 0 });
    const end = sketchProgress(1);
    expect(end.paint).toBe(0);
    expect(end.draw).toBeGreaterThan(1); // every stroke time (≤ 254/255) is drawn
  });
  it('sceneProgress reaches full separation at u = 1', () => {
    expect(sceneProgress(0)).toEqual({ mix: 0, separation: 0 });
    expect(sceneProgress(1)).toEqual({ mix: 1, separation: 1 });
  });
  it('smoothstep is monotone and clamped', () => {
    let prev = -1;
    for (let x = -0.5; x <= 1.5; x += 0.1) { const y = smoothstep(0, 1, x); expect(y).toBeGreaterThanOrEqual(prev); prev = y; }
    expect(smoothstep(0, 1, 2)).toBe(1);
  });
});

describe('TimeValue', () => {
  it('halves the gap every half-life, independent of frame rate', () => {
    expect(smoothTowards(0, 1, 0.2, 0.2)).toBeCloseTo(0.5, 10);
    let a = 0; for (let i = 0; i < 10; i++) a = smoothTowards(a, 1, 0.02, 0.2);
    expect(a).toBeCloseTo(0.5, 10);
  });
  it('clamps targets and converges', () => {
    const tv = new TimeValue({ halfLife: 0.1 });
    tv.set(2);
    expect(tv.target).toBe(1);
    for (let i = 0; i < 200; i++) tv.update(1 / 60);
    expect(tv.value).toBe(1);
    tv.nudge(-0.3);
    expect(tv.target).toBeCloseTo(0.7, 10);
  });
});

describe('layer portal geometry', () => {
  it('a plane at depth d projects onto the painting from the reference eye', () => {
    const D = 4, d = 2;
    const [w] = compensatedSize(2.76, 3.18, D, d);
    // similar triangles: half-width / distance must match
    expect((w / 2) / (D + d)).toBeCloseTo((2.76 / 2) / D, 10);
    expect(compensatedSize(1, 1, D, 0)).toEqual([1, 1]);
  });
});
