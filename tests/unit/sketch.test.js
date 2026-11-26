import { describe, it, expect } from 'vitest';
import { zhangSuenThin, autoCannyThresholds, strokeSchedule, topFractionThreshold } from '../../src/vision/stages/sketch.js';

describe('zhangSuenThin', () => {
  it('thins a 5-px thick horizontal bar to a 1-px line', () => {
    const w = 30, h = 11;
    const img = new Uint8Array(w * h);
    for (let y = 3; y <= 7; y++) for (let x = 3; x < 27; x++) img[y * w + x] = 255;
    zhangSuenThin(img, w, h);
    // every interior column has exactly one foreground pixel
    for (let x = 6; x < 24; x++) {
      let n = 0;
      for (let y = 0; y < h; y++) n += img[y * w + x] ? 1 : 0;
      expect(n).toBe(1);
    }
  });
  it('keeps the skeleton connected', () => {
    const w = 20, h = 20;
    const img = new Uint8Array(w * h);
    for (let y = 4; y < 16; y++) for (let x = 4; x < 16; x++) img[y * w + x] = 255;
    zhangSuenThin(img, w, h);
    const fg = [...img].filter(Boolean).length;
    expect(fg).toBeGreaterThan(0);
    expect(fg).toBeLessThan(30);
  });
});

describe('autoCannyThresholds', () => {
  it('derives thresholds around the median', () => {
    const gray = new Uint8Array(1001).map((_, i) => (i < 500 ? 50 : 150));
    gray[500] = 100;
    expect(autoCannyThresholds(gray, 0.33)).toEqual([67, 133]);
  });
});

describe('strokeSchedule', () => {
  it('orders long strokes first and covers [0,1] without gaps', () => {
    const s = strokeSchedule([4, 100, 25]);
    expect(s[1].order).toBe(0);
    expect(s[2].order).toBe(1);
    expect(s[0].order).toBe(2);
    expect(s[1].start).toBe(0);
    const end = Math.max(...s.map((x) => x.start + x.dur));
    expect(end).toBeCloseTo(1, 10);
    // slots are sqrt(length)-proportional: 10 : 5 : 2
    expect(s[1].dur / s[2].dur).toBeCloseTo(2, 10);
  });
});

describe('topFractionThreshold', () => {
  it('returns the value that keeps the top fraction', () => {
    const d = new Uint8Array(100).map((_, i) => i);
    expect(topFractionThreshold(d, 0.1)).toBe(90);
  });
});
