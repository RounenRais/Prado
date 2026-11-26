import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadCvNode } from '../../tools/cv-node.mjs';
import { contentRect } from '../../src/vision/margins.js';
import { polygonArea } from '../../src/vision/layers.js';

let cv;
beforeAll(async () => { cv = await loadCvNode(); });

const synth = (w, h, rect, value = 120) => {
  const m = new cv.Mat(h, w, cv.CV_8UC3, new cv.Scalar(3, 3, 3));
  m.roi(new cv.Rect(rect.x, rect.y, rect.width, rect.height)).setTo(new cv.Scalar(value, value * 0.8, value * 0.6));
  return m;
};

describe('black margin detection (threshold + boundingRect)', () => {
  it('finds the content inside black margins', () => {
    const m = synth(200, 150, { x: 12, y: 7, width: 170, height: 130 });
    m.data.set([255, 255, 255], (2 * 200 + 3) * 3); // a lone white speck in the margin is ignored
    expect(contentRect(cv, m)).toEqual({ x: 12, y: 7, width: 170, height: 130, trimmed: true });
    m.delete();
  });
  it('leaves an image without margins untouched', () => {
    const m = synth(100, 80, { x: 0, y: 0, width: 100, height: 80 });
    expect(contentRect(cv, m)).toEqual({ x: 0, y: 0, width: 100, height: 80, trimmed: false });
    m.delete();
  });
});

describe('motif files of every artwork', () => {
  const { artworks } = JSON.parse(readFileSync('assets/artworks.json', 'utf8'));
  for (const a of artworks) {
    it(`${a.id}: motifs are well-formed and bilingual`, () => {
      const { motifs } = JSON.parse(readFileSync(`assets/artworks/${a.id}/motifs.json`, 'utf8'));
      expect(motifs.length).toBeGreaterThanOrEqual(2);
      expect(motifs.length).toBeLessThanOrEqual(254); // label map is 8-bit
      const ids = new Set();
      for (const m of motifs) {
        expect(ids.has(m.id)).toBe(false); ids.add(m.id);
        for (const k of ['name_tr', 'name_en', 'blurb_tr', 'blurb_en']) expect(m[k], `${m.id}.${k}`).toBeTruthy();
        expect([0, 1, 2]).toContain(m.layer);
        expect(m.polygon.length).toBeGreaterThanOrEqual(3);
        for (const [x, y] of m.polygon) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(1); expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(1); }
        expect(Math.abs(polygonArea(m.polygon))).toBeGreaterThan(0.001);
        if (m.verify === true) expect(m.verify_note).toBeTruthy();
      }
    });
  }
});
