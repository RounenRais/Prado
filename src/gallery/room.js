// The museum hall: a long gallery (Las Meninas on the end wall, Goya's 3rd of
// May and Velázquez's Breda facing each other on the long walls) and a small,
// darker alcove for the Black Painting (Saturn) at the opposite end. Off the
// hall's left wall: a top-lit sculpture court, and north of it a darker room
// for Michelangelo's Prisoners.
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
    { id: 'court', x0: -14.5, x1: -4.5, z0: 0, z1: 10, height: 6.2 },
    { id: 'prisoners', x0: -14.5, x1: -4.5, z0: -10, z1: 0, height: 5.6 },
  ],
  // openings between rooms: the alcove's full front, and a doorway in the
  // hall's left wall into the sculpture court
  doors: [
    { axis: 'z', at: 10, from: -1.5, to: 1.5, height: 3.2 },
    { axis: 'x', at: -4.5, from: 3.5, to: 6.5, height: 3.6 },
    { axis: 'z', at: 0, from: -11, to: -8, height: 3.6 },   // court → Prisoners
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
  for (const d of plan.doors ?? []) {
    if (d.axis === 'z') out.push([d.from + m, d.to - m, d.at - m, d.at + m]);
    else out.push([d.at - m, d.at + m, d.from + m, d.to - m]);
  }
  return out;
}

export function buildRoom(scene) {
  const [hall, alcove, court, pris] = HALL.rooms;
  const cd = HALL.doors[1], pd2 = HALL.doors[2];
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
  const stoneFloor = (w, d) => {
    const st = plasterTextures([150, 142, 128], 512, [w / 3, d / 3]);
    return new THREE.MeshStandardMaterial({ map: st.map, bumpMap: st.bump, bumpScale: 0.15, roughness: 0.7, metalness: 0 });
  };
  for (const r of HALL.rooms) {
    const w = r.x1 - r.x0, d = r.z1 - r.z0;
    // the court gets large pale stone flags instead of parquet
    const mat = r.id === 'court' || r.id === 'prisoners' ? stoneFloor(w, d) : floorMat(w, d);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    f.rotation.x = -Math.PI / 2;
    f.position.set((r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2);
    f.receiveShadow = true;
    f.name = `floor-${r.id}`;
    group.add(f);
  }

  // --- walls ------------------------------------------------------------------
  // Hall: a muted grey-green lime plaster: quiet enough for the paintings to carry the colour.
  // Alcove: a dark umber-grey, closer to the gloom of the Quinta del Sordo rooms.
  const pl = plasterTextures([92, 96, 88], 512, [3, 1.5], 0.07);
  const hallWall = new THREE.MeshStandardMaterial({ map: pl.map, bumpMap: pl.bump, bumpScale: 0.25, roughness: 0.92 });
  const pd = plasterTextures([44, 38, 34], 512, [1.5, 1]);
  const alcoveWall = new THREE.MeshStandardMaterial({ map: pd.map, bumpMap: pd.bump, bumpScale: 0.3, roughness: 0.95 });

  const op = { x0: alcove.x0, x1: alcove.x1, top: HA };
  // [width, height, centre x, centre z, rotationY, base y, material, trims?]
  const walls = [
    [hall.x1 - hall.x0, H, 0, hall.z0, 0, 0, hallWall, true],                       // end wall (Las Meninas)
    [cd.from - hall.z0, H, hall.x0, (hall.z0 + cd.from) / 2, Math.PI / 2, 0, hallWall, true],   // left long wall, up to the court door
    [hall.z1 - cd.to, H, hall.x0, (cd.to + hall.z1) / 2, Math.PI / 2, 0, hallWall, true],     // … after it
    [cd.to - cd.from, H - cd.height, hall.x0, (cd.from + cd.to) / 2, Math.PI / 2, cd.height, hallWall, false], // lintel
    [hall.z1 - hall.z0, H, hall.x1, 0, -Math.PI / 2, 0, hallWall, true],             // right long wall
    [op.x0 - hall.x0, H, (hall.x0 + op.x0) / 2, hall.z1, Math.PI, 0, hallWall, true], // entrance wall, left of the alcove
    [hall.x1 - op.x1, H, (op.x1 + hall.x1) / 2, hall.z1, Math.PI, 0, hallWall, true], // … right of the alcove
    [op.x1 - op.x0, H - op.top, 0, hall.z1, Math.PI, op.top, hallWall, false],       // lintel above the opening
    [alcove.x1 - alcove.x0, HA, 0, alcove.z1, Math.PI, 0, alcoveWall, true],         // alcove back wall (Saturn)
    [alcove.z1 - alcove.z0, HA, alcove.x0, (alcove.z0 + alcove.z1) / 2, Math.PI / 2, 0, alcoveWall, true],
    [alcove.z1 - alcove.z0, HA, alcove.x1, (alcove.z0 + alcove.z1) / 2, -Math.PI / 2, 0, alcoveWall, true],
  ];
  // sculpture court: pale lime stone walls, the door wall seen from inside
  const pc = plasterTextures([168, 158, 140], 512, [3, 1.5]);
  const courtWall = new THREE.MeshStandardMaterial({ map: pc.map, bumpMap: pc.bump, bumpScale: 0.2, roughness: 0.95 });
  const HC = court.height;
  walls.push(
    [court.z1 - court.z0, HC, court.x0, (court.z0 + court.z1) / 2, Math.PI / 2, 0, courtWall, true],   // west wall
    [pd2.from - court.x0, HC, (court.x0 + pd2.from) / 2, court.z0, 0, 0, courtWall, true],             // north, left of the door
    [court.x1 - pd2.to, HC, (pd2.to + court.x1) / 2, court.z0, 0, 0, courtWall, true],                 // … right of it
    [pd2.to - pd2.from, HC - pd2.height, (pd2.from + pd2.to) / 2, court.z0, 0, pd2.height, courtWall, false],
    [court.x1 - court.x0, HC, (court.x0 + court.x1) / 2, court.z1, Math.PI, 0, courtWall, true],        // south
    [cd.from - court.z0, HC, court.x1, (court.z0 + cd.from) / 2, -Math.PI / 2, 0, courtWall, true],     // east wall, door side
    [court.z1 - cd.to, HC, court.x1, (cd.to + court.z1) / 2, -Math.PI / 2, 0, courtWall, true],
    [cd.to - cd.from, HC - cd.height, court.x1, (cd.from + cd.to) / 2, -Math.PI / 2, cd.height, courtWall, false],
  );
  // Prisoners: a cool dark grey, so the white casts carry the light
  const pg = plasterTextures([62, 62, 66], 512, [3, 1.5]);
  const prisWall = new THREE.MeshStandardMaterial({ map: pg.map, bumpMap: pg.bump, bumpScale: 0.25, roughness: 0.95 });
  const HP = pris.height;
  walls.push(
    [pris.z1 - pris.z0, HP, pris.x0, (pris.z0 + pris.z1) / 2, Math.PI / 2, 0, prisWall, true],      // west
    [pris.x1 - pris.x0, HP, (pris.x0 + pris.x1) / 2, pris.z0, 0, 0, prisWall, true],                  // north
    [pris.z1 - pris.z0, HP, pris.x1, (pris.z0 + pris.z1) / 2, -Math.PI / 2, 0, prisWall, true],     // east (back of the hall's wall)
    [pd2.from - pris.x0, HP, (pris.x0 + pd2.from) / 2, pris.z1, Math.PI, 0, prisWall, true],         // south, door wall
    [pris.x1 - pd2.to, HP, (pd2.to + pris.x1) / 2, pris.z1, Math.PI, 0, prisWall, true],
    [pd2.to - pd2.from, HP - pd2.height, (pd2.from + pd2.to) / 2, pris.z1, Math.PI, pd2.height, prisWall, false],
  );
  for (const [w, h, x, z, ry, y0, mat] of walls) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y0 + h / 2, z);
    m.rotation.y = ry;
    m.receiveShadow = true;
    group.add(m);
  }

  // --- skirting, dado rail and cornice ---------------------------------------
  const wood = new THREE.MeshStandardMaterial({ map: darkWoodTexture(512, [6, 1]), roughness: 0.55 });
  const cornice = new THREE.MeshStandardMaterial({ color: 0xd2d0c9, roughness: 0.8 });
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
    band(w, x, z, ry, mat === alcoveWall || mat === prisWall ? corniceDark : cornice, 0.28, y0 + h - 0.14, 0.12);
  }

  // --- ceilings with soft "skylight" laylights --------------------------------
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0xe2e1dc, roughness: 1 });
  const ceil = (r, mat) => {
    const c = new THREE.Mesh(new THREE.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0), mat);
    c.rotation.x = Math.PI / 2;
    c.position.set((r.x0 + r.x1) / 2, r.height, (r.z0 + r.z1) / 2);
    group.add(c);
  };
  ceil(hall, ceilMat);
  ceil(alcove, new THREE.MeshStandardMaterial({ color: 0x2c2723, roughness: 1 }));
  ceil(court, ceilMat);
  ceil(pris, new THREE.MeshStandardMaterial({ color: 0x3a3a3e, roughness: 1 }));
  {
    // one long slit of daylight down the middle of the Prisoners' room
    const slit = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 7), new THREE.MeshBasicMaterial({ color: 0xf2f4ff }));
    slit.rotation.x = Math.PI / 2;
    slit.rotation.z = Math.PI / 2;
    slit.position.set((pris.x0 + pris.x1) / 2, pris.height - 0.01, (pris.z0 + pris.z1) / 2);
    group.add(slit);
  }
  {
    // a large skylight over the sculptures
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial({ color: 0xfff6e8 }));
    sky.rotation.x = Math.PI / 2;
    sky.position.set((court.x0 + court.x1) / 2, court.height - 0.01, (court.z0 + court.z1) / 2);
    group.add(sky);
  }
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
  const b3 = buildBench(wood); b3.position.set(-7.2, 0, 5); b3.rotation.y = Math.PI / 2; group.add(b3);   // in the court, facing the statues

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
