// The museum hall: a long gallery (Las Meninas on the end wall, Goya's 3rd of
// May and Velázquez's Breda facing each other on the long walls) and a small,
// darker alcove for the Black Painting (Saturn) at the opposite end.
// All geometry is built in code; all textures come from proceduralTextures.js.
import * as THREE from 'three';
import { plasterTextures, parquetTextures, darkWoodTexture } from './proceduralTextures.js';

/**
 * Floor plan in metres (x right, z toward the entrance end; y up).
 * rooms: walkable rectangles; the alcove opens into the hall through the
 * full width of its front (`opening`).
 */
export const HALL = {
  height: 5.2,
  rooms: [
    { id: 'hall', x0: -4.5, x1: 4.5, z0: -10, z1: 10, height: 5.2 },
    { id: 'alcove', x0: -1.5, x1: 1.5, z0: 10, z1: 13.4, height: 3.2 },
  ],
};

/**
 * Clamp a position to the walkable floor (union of rooms shrunk by `margin`).
 * Pure: returns the nearest walkable point (unchanged if already walkable).
 */
export function clampToHall(x, z, margin = 0.5, plan = HALL) {
  let best = null, bestD = Infinity;
  for (const [x0, x1, z0, z1] of walkableRects(plan, margin)) {
    const cx = Math.min(x1, Math.max(x0, x)), cz = Math.min(z1, Math.max(z0, z));
    const d = (cx - x) ** 2 + (cz - z) ** 2;
    if (d < bestD) { bestD = d; best = { x: cx, z: cz }; }
  }
  return best;
}

/**
 * Rooms shrunk by the margin, plus a "doorway" rectangle wherever two rooms
 * share a boundary in z (spanning the shared x range), so you can walk from
 * one into the other but not into the wall beside the opening.
 */
function walkableRects(plan, m) {
  const out = plan.rooms.map((r) => [r.x0 + m, r.x1 - m, r.z0 + m, r.z1 - m]);
  for (const a of plan.rooms) {
    for (const b of plan.rooms) {
      if (a === b || Math.abs(a.z1 - b.z0) > 1e-6) continue;
      const x0 = Math.max(a.x0, b.x0) + m, x1 = Math.min(a.x1, b.x1) - m;
      if (x1 > x0) out.push([x0, x1, a.z1 - m, a.z1 + m]);
    }
  }
  return out;
}

export function buildRoom(scene) {
  const [hall, alcove] = HALL.rooms;
  const H = hall.height, HA = alcove.height;
  const group = new THREE.Group();
  group.name = 'room';

  // --- floors ---------------------------------------------------------------
  const floorMat = (w, d) => {
    const pq = parquetTextures(1024, [w / 2.2, d / 2.2]);
    return new THREE.MeshStandardMaterial({
      map: pq.map, bumpMap: pq.bump, bumpScale: 0.6, roughnessMap: pq.roughness, roughness: 0.75, metalness: 0,
    });
  };
  for (const r of HALL.rooms) {
    const w = r.x1 - r.x0, d = r.z1 - r.z0;
    const f = new THREE.Mesh(new THREE.PlaneGeometry(w, d), floorMat(w, d));
    f.rotation.x = -Math.PI / 2;
    f.position.set((r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2);
    f.receiveShadow = true;
    f.name = `floor-${r.id}`;
    group.add(f);
  }

  // --- walls ------------------------------------------------------------------
  // Hall: deep oxblood lime plaster, like many historic picture galleries.
  // Alcove: a dark umber-grey, closer to the gloom of the Quinta del Sordo rooms.
  const pl = plasterTextures([96, 40, 37], 512, [3, 1.5]);
  const hallWall = new THREE.MeshStandardMaterial({ map: pl.map, bumpMap: pl.bump, bumpScale: 0.25, roughness: 0.92 });
  const pd = plasterTextures([44, 38, 34], 512, [1.5, 1]);
  const alcoveWall = new THREE.MeshStandardMaterial({ map: pd.map, bumpMap: pd.bump, bumpScale: 0.3, roughness: 0.95 });

  const op = { x0: alcove.x0, x1: alcove.x1, top: HA };
  // [width, height, centre x, centre z, rotationY, base y, material, trims?]
  const walls = [
    [hall.x1 - hall.x0, H, 0, hall.z0, 0, 0, hallWall, true],                       // end wall (Las Meninas)
    [hall.z1 - hall.z0, H, hall.x0, 0, Math.PI / 2, 0, hallWall, true],              // left long wall
    [hall.z1 - hall.z0, H, hall.x1, 0, -Math.PI / 2, 0, hallWall, true],             // right long wall
    [op.x0 - hall.x0, H, (hall.x0 + op.x0) / 2, hall.z1, Math.PI, 0, hallWall, true], // entrance wall, left of the alcove
    [hall.x1 - op.x1, H, (op.x1 + hall.x1) / 2, hall.z1, Math.PI, 0, hallWall, true], // … right of the alcove
    [op.x1 - op.x0, H - op.top, 0, hall.z1, Math.PI, op.top, hallWall, false],       // lintel above the opening
    [alcove.x1 - alcove.x0, HA, 0, alcove.z1, Math.PI, 0, alcoveWall, true],         // alcove back wall (Saturn)
    [alcove.z1 - alcove.z0, HA, alcove.x0, (alcove.z0 + alcove.z1) / 2, Math.PI / 2, 0, alcoveWall, true],
    [alcove.z1 - alcove.z0, HA, alcove.x1, (alcove.z0 + alcove.z1) / 2, -Math.PI / 2, 0, alcoveWall, true],
  ];
  for (const [w, h, x, z, ry, y0, mat] of walls) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y0 + h / 2, z);
    m.rotation.y = ry;
    m.receiveShadow = true;
    group.add(m);
  }

  // --- skirting, dado rail and cornice ---------------------------------------
  const wood = new THREE.MeshStandardMaterial({ map: darkWoodTexture(512, [6, 1]), roughness: 0.55 });
  const cornice = new THREE.MeshStandardMaterial({ color: 0xd9cfbd, roughness: 0.8 });
  const corniceDark = new THREE.MeshStandardMaterial({ color: 0x3a332d, roughness: 0.85 });
  const band = (w, x, z, ry, mat, height, y, depth) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, height, depth), mat);
    const n = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
    m.position.set(x, y, z).addScaledVector(n, depth / 2);
    m.rotation.y = ry;
    m.receiveShadow = true;
    group.add(m);
  };
  for (const [w, h, x, z, ry, y0, mat, trims] of walls) {
    if (!trims) continue;
    band(w, x, z, ry, wood, 0.22, 0.11, 0.035);     // skirting board
    band(w, x, z, ry, wood, 0.05, 0.95, 0.045);     // dado rail
    band(w, x, z, ry, mat === alcoveWall ? corniceDark : cornice, 0.28, y0 + h - 0.14, 0.12);
  }

  // --- ceilings with soft "skylight" laylights --------------------------------
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d6, roughness: 1 });
  const ceil = (r, mat) => {
    const c = new THREE.Mesh(new THREE.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0), mat);
    c.rotation.x = Math.PI / 2;
    c.position.set((r.x0 + r.x1) / 2, r.height, (r.z0 + r.z1) / 2);
    group.add(c);
  };
  ceil(hall, ceilMat);
  ceil(alcove, new THREE.MeshStandardMaterial({ color: 0x2c2723, roughness: 1 }));
  const lay = new THREE.MeshBasicMaterial({ color: 0xfff3dc });
  for (const zc of [-5, 5]) {
    const l = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 7.5), lay);
    l.rotation.x = Math.PI / 2;
    l.position.set(0, H - 0.01, zc);
    group.add(l);
  }

  // --- museum benches ----------------------------------------------------------
  const b1 = buildBench(wood); b1.position.set(0, 0, -2.2); group.add(b1);              // facing Las Meninas
  const b2 = buildBench(wood); b2.position.set(0, 0, 4.2); b2.rotation.y = Math.PI / 2; group.add(b2);

  scene.add(group);
  return group;
}

function buildBench(woodMat) {
  const bench = new THREE.Group();
  const leather = new THREE.MeshStandardMaterial({ color: 0x2a1c16, roughness: 0.6 });
  const seat = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 0.55), leather);
  seat.position.y = 0.45;
  bench.add(seat);
  const legGeo = new THREE.BoxGeometry(0.08, 0.4, 0.45);
  for (const x of [-0.95, 0.95]) {
    const leg = new THREE.Mesh(legGeo, woodMat);
    leg.position.set(x, 0.2, 0);
    bench.add(leg);
  }
  bench.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  bench.name = 'bench';
  return bench;
}
