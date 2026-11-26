import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { motifAt, Dwell } from '../../src/vision/motifs.js';
import { polygonArea } from '../../src/vision/layers.js';

describe('motifAt', () => {
  const lookup = { width: 4, height: 2, labels: new Uint8Array([0, 1, 1, 0, 0, 0, 2, 2]) };
  it('maps three.js UVs (v up) to label rows (y down)', () => {
    expect(motifAt(lookup, 0.3, 0.9)).toBe(0);  // top row, x=1 -> label 1 -> index 0
    expect(motifAt(lookup, 0.8, 0.1)).toBe(1);  // bottom row, x=3 -> label 2 -> index 1
    expect(motifAt(lookup, 0.1, 0.1)).toBe(-1);
    expect(motifAt(lookup, 1.2, 0.5)).toBe(-1);
  });
});

describe('Dwell', () => {
  it('activates after resting ~1 s and tolerates brief flicker', () => {
    const d = new Dwell({ dwell: 1, grace: 0.25 });
    let s;
    for (let i = 0; i < 9; i++) s = d.update(3, 0.1);
    expect(s.active).toBe(-1);
    s = d.update(-1, 0.1);           // flicker off the mask edge
    expect(s.hover).toBe(3);
    for (let i = 0; i < 3; i++) s = d.update(3, 0.1);
    expect(s.active).toBe(3);
    for (let i = 0; i < 4; i++) s = d.update(-1, 0.1);
    expect(s.active).toBe(-1);
  });
});

describe('motif data', () => {
  const data = JSON.parse(readFileSync('assets/artworks/las-meninas/motifs.json', 'utf8'));
  it('every motif has the required fields and a sane polygon', () => {
    const ids = new Set();
    for (const m of data.motifs) {
      for (const k of ['id', 'name_tr', 'name_en', 'polygon', 'blurb_tr', 'blurb_en']) expect(m[k], `${m.id}.${k}`).toBeTruthy();
      expect(ids.has(m.id)).toBe(false); ids.add(m.id);
      expect(m.polygon.length).toBeGreaterThanOrEqual(3);
      for (const [x, y] of m.polygon) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(1); expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(1); }
      expect(polygonArea(m.polygon)).toBeGreaterThan(0.001);
    }
  });
  it('covers the required subjects', () => {
    const ids = data.motifs.map((m) => m.id);
    for (const id of ['mirror', 'velazquez', 'infanta', 'agustina', 'isabel', 'maribarbola', 'nicolasito', 'mastiff', 'nieto', 'canvas', 'marcela']) {
      expect(ids).toContain(id);
    }
  });
});
