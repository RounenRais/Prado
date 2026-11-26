import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { wallNormal, toWallFrame, focusDistance, angleDelta, artworkPath } from '../../src/gallery/registry.js';
import { labelLines, cm } from '../../src/gallery/artwork.js';

const registry = JSON.parse(readFileSync('assets/artworks.json', 'utf8')).artworks;

describe('wall geometry', () => {
  it('normal of yaw 0 is +z, yaw π/2 is +x', () => {
    expect(wallNormal(0)).toEqual({ x: 0, y: 0, z: 1 });
    const n = wallNormal(Math.PI / 2);
    expect(n.x).toBeCloseTo(1); expect(n.z).toBeCloseTo(0);
  });
  it('toWallFrame measures distance in front of and offset along any wall', () => {
    const c = { x: 0, y: 0, z: -6 };
    expect(toWallFrame({ x: 0.5, z: -2 }, c, 0)).toEqual({ along: 4, lateral: 0.5 });
    // a wall on the left side of a hall, facing +x
    const f = toWallFrame({ x: -3, z: 1 }, { x: -5, z: 0 }, Math.PI / 2);
    expect(f.along).toBeCloseTo(2);
    expect(f.lateral).toBeCloseTo(-1); // canvas right = -z
  });
  it('focus distance frames the frame (×1.42) in the vertical fov', () => {
    const d = focusDistance(3.18, 50);
    expect(Math.tan((25 * Math.PI) / 180) * d * 2).toBeCloseTo(3.18 * 1.42);
  });
  it('angleDelta takes the short way round', () => {
    expect(angleDelta(0.1, -0.1)).toBeCloseTo(-0.2);
    expect(angleDelta(3, -3)).toBeCloseTo(2 * Math.PI - 6);
  });
});

describe('artwork registry', () => {
  it('every entry has the required fields and its files exist', () => {
    const ids = new Set();
    for (const a of registry) {
      expect(ids.has(a.id)).toBe(false); ids.add(a.id);
      for (const k of ['artist', 'artist_life', 'date', 'inventory', 'source', 'wall', 'dive', 'size_cm']) expect(a[k], `${a.id}.${k}`).toBeTruthy();
      for (const l of ['es', 'tr', 'en']) { expect(a.title[l]).toBeTruthy(); expect(a.medium[l]).toBeTruthy(); }
      expect(a.size_cm.h).toBeGreaterThan(10);
      expect(['tip', 'multiplane']).toContain(a.dive.mode);
      expect(a.wall.position).toHaveLength(3);
      for (const f of ['painting.jpg', 'motifs.json', 'derived/manifest.json']) expect(existsSync(artworkPath(a.id, f)), `${a.id}/${f}`).toBe(true);
    }
  });
  it('Las Meninas plaque text is unchanged by the refactor', () => {
    const lines = labelLines(registry.find((a) => a.id === 'las-meninas')).map((l) => l.text);
    expect(lines).toEqual([
      'Diego Velázquez (1599–1660)', 'Las Meninas', 'La familia de Felipe IV',
      '1656 · Óleo sobre lienzo · 318 × 276 cm', 'Museo Nacional del Prado, P001174',
    ]);
  });
  it('formats centimetres with a decimal comma', () => expect(cm(143.5)).toBe('143,5'));
});
