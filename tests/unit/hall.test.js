import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { HALL, clampToHall } from '../../src/gallery/room.js';
import { ceilingAt } from '../../src/gallery/lights.js';
import { wallNormal } from '../../src/gallery/registry.js';

const { artworks } = JSON.parse(readFileSync('assets/artworks.json', 'utf8'));

describe('hall floor plan', () => {
  it('keeps walkable points unchanged', () => {
    expect(clampToHall(0, 0)).toEqual({ x: 0, z: 0 });
    expect(clampToHall(0, 12)).toEqual({ x: 0, z: 12 }); // inside the alcove
  });
  it('clamps to the walls with a margin', () => {
    expect(clampToHall(10, 0)).toEqual({ x: 4, z: 0 });
    expect(clampToHall(0, -20)).toEqual({ x: 0, z: -9.5 });
  });
  it('the alcove is reachable through its opening but not through the entrance wall', () => {
    // walking from the hall straight into the alcove: no clamping at z = 10
    expect(clampToHall(0.2, 10.0)).toEqual({ x: 0.2, z: 10 });
    // beside the opening, beyond the entrance wall → pushed back into the hall
    expect(clampToHall(3.5, 11)).toEqual({ x: 3.5, z: 9.5 });
  });
  it('the alcove has the lower ceiling', () => {
    expect(ceilingAt(0, 12)).toBe(3.2);
    expect(ceilingAt(0, 0)).toBe(HALL.height);
  });
});

describe('artwork slots', () => {
  const inside = (x, z) => HALL.rooms.some((r) => x >= r.x0 - 1e-6 && x <= r.x1 + 1e-6 && z >= r.z0 - 1e-6 && z <= r.z1 + 1e-6);
  for (const a of artworks) {
    it(`${a.id} hangs just in front of a wall, facing into a room`, () => {
      const [x, y, z] = a.wall.position;
      expect(inside(x, z)).toBe(true);
      const n = wallNormal(a.wall.yaw);
      // 10 cm behind the canvas is a wall: outside the artwork's own room (maybe in the next room)
      const room = HALL.rooms.find((r) => x >= r.x0 - 1e-6 && x <= r.x1 + 1e-6 && z >= r.z0 - 1e-6 && z <= r.z1 + 1e-6);
      const bx = x - n.x * 0.1, bz = z - n.z * 0.1;
      expect(bx >= room.x0 && bx <= room.x1 && bz >= room.z0 && bz <= room.z1).toBe(false);
      // bottom edge of the canvas above the dado rail, top below the ceiling
      const h = a.size_cm.h / 100;
      expect(y - h / 2).toBeGreaterThan(0.75);
      expect(y + h / 2).toBeLessThan(ceilingAt(x, z) - 0.4);
    });
  }
});
