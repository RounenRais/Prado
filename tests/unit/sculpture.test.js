import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { HALL, clampToHall } from '../../src/gallery/room.js';
import { parseMesh } from '../../src/gallery/sculpture.js';
import { orbitPose } from '../../src/story/sculptureTour.js';

const { sculptures } = JSON.parse(readFileSync('assets/sculptures.json', 'utf8'));
const roomOf = (x, z) => HALL.rooms.find((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);

describe('sculpture court', () => {
  it('is reached through the door in the hall\'s left wall, not through the wall', () => {
    expect(clampToHall(-4.5, 5)).toEqual({ x: -4.5, z: 5 });         // in the doorway
    expect(clampToHall(-8, 5)).toEqual({ x: -8, z: 5 });             // inside the court
    // a point in the wall between hall and Prisoners' room ends up on one side, never in the wall
    const blocked = clampToHall(-4.6, -2);
    expect(blocked.x <= -5 || blocked.x >= -4).toBe(true);
    expect(clampToHall(-9.5, 0)).toEqual({ x: -9.5, z: 0 });          // court → Prisoners doorway
  });
  for (const s of sculptures) {
    it(`${s.id} stands inside a room with space to walk around it`, () => {
      const [x, , z] = s.position;
      const court = roomOf(x, z);
      expect(x).toBeGreaterThan(court.x0 + 1.5);
      expect(x).toBeLessThan(court.x1 - 1.5);
      expect(z).toBeGreaterThan(court.z0 + 1.5);
      expect(z).toBeLessThan(court.z1 - 1.5);
      expect(s.tour.length).toBeGreaterThanOrEqual(3);
      for (const b of s.tour) for (const k of ['kicker', 'title', 'line']) { expect(b[k].tr).toBeTruthy(); expect(b[k].en).toBeTruthy(); }
    });
  }
});

describe('compact mesh format', () => {
  it('round-trips quantised positions and indices', () => {
    const meta = { vertexCount: 3, indexCount: 3, min: [0, 0, 0], max: [2, 4, 8], up: 2 };
    const json = new TextEncoder().encode(JSON.stringify(meta));
    const posBytes = 3 * 3 * 2, head = 4 + json.length, pad = (4 - ((head + posBytes) % 4)) % 4;
    const buf = new ArrayBuffer(head + posBytes + pad + 12);
    new DataView(buf).setUint32(0, json.length, true);
    new Uint8Array(buf, 4, json.length).set(json);
    const dv = new DataView(buf);
    [0, 0, 0, 65535, 65535, 65535, 32768, 0, 65535].forEach((v, i) => dv.setUint16(head + i * 2, v, true));
    [0, 1, 2].forEach((v, i) => dv.setUint32(head + posBytes + pad + i * 4, v, true));
    const { pos, idx } = parseMesh(buf);
    expect([...idx]).toEqual([0, 1, 2]);
    expect(pos[3]).toBeCloseTo(2); expect(pos[4]).toBeCloseTo(4); expect(pos[5]).toBeCloseTo(8);
    expect(pos[6]).toBeCloseTo(1, 3);
  });
});

describe('tour orbit', () => {
  const sc = { group: { position: { x: -10, y: 0, z: 5 } }, yaw: Math.PI / 2, baseY: 0.66, height: 2 };
  it('az 0 is in front of the statue, looking at it', () => {
    const p = orbitPose(sc, 0, 0.5, 3);
    expect(p.position.x).toBeCloseTo(-7);       // statue faces +x
    expect(p.position.z).toBeCloseTo(5);
    expect(p.yaw).toBeCloseTo(Math.PI / 2);     // a camera with yaw π/2 looks toward -x
    expect(p.pitch).toBeLessThan(0);            // eye slightly above the look point
  });
  it("never leaves the statue's room, even when the orbit would cross a wall", () => {
    const near = { group: { position: { x: -13.5, y: 0, z: 5 } }, yaw: Math.PI / 2, baseY: 0.66, height: 2 };
    const p = orbitPose(near, 180, 0.5, 3);      // would be at x = -16.5, behind the court's west wall
    expect(p.position.x).toBeGreaterThanOrEqual(-14.2);
  });
  it('az 180 is behind it', () => {
    const p = orbitPose(sc, 180, 0.5, 3);
    expect(p.position.x).toBeCloseTo(-13);
    expect(Math.abs(p.yaw)).toBeCloseTo(Math.PI / 2);
  });
});
