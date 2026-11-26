// Pure helpers + small end-to-end checks of the OpenCV stages on synthetic images.
import { describe, it, expect, beforeAll } from 'vitest';
import { loadCvNode } from '../../tools/cv-node.mjs';
import { percentiles, restoreStage, todayStage } from '../../src/vision/stages/restore.js';
import { assignNearest, quantize } from '../../src/vision/stages/kmeans.js';
import { polygonArea, polygonBBox, pushPullFill, featherMask } from '../../src/vision/layers.js';
import { polygonMask, scope } from '../../src/cv/matUtils.js';

let cv;
beforeAll(async () => { cv = await loadCvNode(); });

describe('pure helpers', () => {
  it('percentiles of a ramp', () => {
    const d = new Uint8Array(256).map((_, i) => i);
    expect(percentiles(d, 0.1, 0.9)).toEqual([25, 230]);
  });
  it('assignNearest labels each pixel with the closest centre', () => {
    const src = new Uint8Array([0, 0, 0, 250, 250, 250, 90, 100, 110]);
    const labels = new Uint8Array(3);
    assignNearest(src, labels, [[10, 10, 10], [240, 240, 240], [100, 100, 100]]);
    expect([...labels]).toEqual([0, 1, 2]);
  });
  it('polygonArea / polygonBBox', () => {
    const sq = [[0.2, 0.2], [0.6, 0.2], [0.6, 0.6], [0.2, 0.6]];
    expect(polygonArea(sq)).toBeCloseTo(0.16, 10);
    expect(polygonBBox(sq, 100, 100, 0)).toEqual({ x: 20, y: 20, width: 40, height: 40 });
  });
});

describe('OpenCV stages (synthetic images)', () => {
  const makeImg = (w, h, f) => {
    const m = new cv.Mat(h, w, cv.CV_8UC3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m.data.set(f(x, y), (y * w + x) * 3);
    return m;
  };

  it('polygonMask rasterises the expected area', () => {
    scope((track) => {
      const m = track(polygonMask(cv, [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]], 100, 100));
      const n = cv.countNonZero(m);
      expect(n).toBeGreaterThan(2400);
      expect(n).toBeLessThan(2700);
    });
  });

  it('restoreStage removes a yellow cast (b* moves toward neutral)', () => {
    scope((track) => {
      const img = track(makeImg(64, 64, (x, y) => [150 + (x % 30), 130 + (y % 30), 60]));
      const { mat, stats } = restoreStage(cv, img);
      track(mat);
      const lab = track(new cv.Mat());
      cv.cvtColor(mat, lab, cv.COLOR_RGB2Lab);
      const ch = track(new cv.MatVector()); cv.split(lab, ch);
      const bAfter = cv.mean(track(ch.get(2)))[0];
      expect(stats.meanB).toBeGreaterThan(150);          // strongly yellow before
      expect(Math.abs(bAfter - 128)).toBeLessThan(Math.abs(stats.meanB - 128) * 0.5);
    });
  });

  it('todayStage keeps size and type', () => {
    scope((track) => {
      const img = track(makeImg(40, 30, (x, y) => [x * 5, y * 6, 100]));
      const out = track(todayStage(cv, img));
      expect([out.cols, out.rows, out.type()]).toEqual([40, 30, cv.CV_8UC3]);
    });
  });

  it('quantize produces at most k colours', () => {
    scope((track) => {
      const img = track(makeImg(64, 64, (x, y) => [x * 4, y * 4, (x + y) * 2]));
      const { mat } = quantize(cv, img, { k: 4, bilateralPasses: 1, median: 3 });
      track(mat);
      const colours = new Set();
      for (let i = 0; i < mat.data.length; i += 3) colours.add(`${mat.data[i]},${mat.data[i + 1]},${mat.data[i + 2]}`);
      expect(colours.size).toBeLessThanOrEqual(4);
    });
  });

  it('pushPullFill fills a hole with the surrounding colour', () => {
    scope((track) => {
      const img = track(makeImg(64, 64, () => [200, 100, 50]));
      const hole = track(cv.Mat.zeros(64, 64, cv.CV_8UC1));
      cv.rectangle(hole, new cv.Point(16, 16), new cv.Point(48, 48), new cv.Scalar(255), -1);
      // scribble garbage into the hole: it must be ignored
      cv.rectangle(img, new cv.Point(16, 16), new cv.Point(48, 48), new cv.Scalar(0, 255, 0), -1);
      const f = track(pushPullFill(cv, img, hole));
      const v = f.floatPtr(32, 32);
      expect(v[0] * 255).toBeCloseTo(200, -1);
      expect(v[1] * 255).toBeCloseTo(100, -1);
    });
  });

  it('featherMask produces a soft edge', () => {
    scope((track) => {
      const m = track(cv.Mat.zeros(40, 40, cv.CV_8UC1));
      cv.rectangle(m, new cv.Point(10, 10), new cv.Point(30, 30), new cv.Scalar(255), -1);
      const f = track(featherMask(cv, m, 3));
      const row = [...Array(40).keys()].map((x) => f.ucharAt(20, x));
      expect(row.some((v) => v > 0 && v < 255)).toBe(true);
      expect(f.ucharAt(20, 20)).toBe(255);
      expect(f.ucharAt(20, 2)).toBe(0);
    });
  });
});

describe('Mat helpers (OpenCV.js 4.12 quirks)', () => {
  it('cloneMat makes a real copy (Mat.clone() shares the buffer in this build)', async () => {
    const { cloneMat, copyMasked } = await import('../../src/cv/matUtils.js');
    const a = new cv.Mat(4, 4, cv.CV_8UC3, new cv.Scalar(10, 20, 30));
    const b = cloneMat(a);
    b.data[0] = 99;
    expect(a.data[0]).toBe(10);
    const mask = new cv.Mat(4, 4, cv.CV_8UC1, new cv.Scalar(0));
    mask.data[5] = 255;
    const src = new cv.Mat(4, 4, cv.CV_8UC3, new cv.Scalar(1, 2, 3));
    copyMasked(src, b, mask);
    expect([...b.data.subarray(15, 18)]).toEqual([1, 2, 3]);
    expect([...b.data.subarray(12, 15)]).toEqual([10, 20, 30]);
    expect(a.data[15]).toBe(10);                       // the original is untouched
    [a, b, mask, src].forEach((m) => m.delete());
  });
});
