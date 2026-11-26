// The museum room: walls, parquet, ceiling, wainscot, cornice, a bench and lights.
// All geometry is built in code; all textures come from proceduralTextures.js.
import * as THREE from 'three';
import {
  plasterTextures, parquetTextures, darkWoodTexture,
} from './proceduralTextures.js';

/** Room dimensions in metres. The painting hangs on the back wall (z = -DEPTH/2). */
export const ROOM = { WIDTH: 11, DEPTH: 13, HEIGHT: 5.2 };

export function buildRoom(scene) {
  const { WIDTH: W, DEPTH: D, HEIGHT: H } = ROOM;
  const group = new THREE.Group();
  group.name = 'room';

  // --- floor -------------------------------------------------------------
  const pq = parquetTextures(1024, [W / 2.2, D / 2.2]);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    new THREE.MeshStandardMaterial({
      map: pq.map, bumpMap: pq.bump, bumpScale: 0.6,
      roughnessMap: pq.roughness, roughness: 0.75, metalness: 0,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  // --- walls (deep oxblood lime plaster, like many historic picture galleries)
  const pl = plasterTextures([96, 40, 37], 512, [3, 1.5]);
  const wallMat = new THREE.MeshStandardMaterial({
    map: pl.map, bumpMap: pl.bump, bumpScale: 0.25, roughness: 0.92,
  });
  const walls = [
    // [width, position, rotationY]
    [W, [0, H / 2, -D / 2], 0],
    [W, [0, H / 2, D / 2], Math.PI],
    [D, [-W / 2, H / 2, 0], Math.PI / 2],
    [D, [W / 2, H / 2, 0], -Math.PI / 2],
  ];
  for (const [w, p, ry] of walls) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), wallMat);
    m.position.set(...p);
    m.rotation.y = ry;
    m.receiveShadow = true;
    group.add(m);
  }

  // --- wainscot, skirting and cornice (dark wood / painted moulding) -------
  const wood = new THREE.MeshStandardMaterial({ map: darkWoodTexture(512, [6, 1]), roughness: 0.55 });
  const cornice = new THREE.MeshStandardMaterial({ color: 0xd9cfbd, roughness: 0.8 });
  const addBand = (mat, height, y, depth) => {
    for (const [w, p, ry] of walls) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, height, depth), mat);
      m.position.set(p[0], y, p[2]);
      m.rotation.y = ry;
      // push the band into the room by half its depth
      const n = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
      m.position.addScaledVector(n, depth / 2);
      m.castShadow = false; m.receiveShadow = true;
      group.add(m);
    }
  };
  addBand(wood, 0.22, 0.11, 0.035);     // skirting board
  addBand(wood, 0.05, 0.95, 0.045);     // dado rail
  addBand(cornice, 0.28, H - 0.14, 0.12); // cornice

  // --- ceiling with a soft "skylight" laylight panel -----------------------
  const ceil = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    new THREE.MeshStandardMaterial({ color: 0xe8e2d6, roughness: 1 }),
  );
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = H;
  group.add(ceil);
  const laylight = new THREE.Mesh(
    new THREE.PlaneGeometry(W * 0.55, D * 0.6),
    new THREE.MeshBasicMaterial({ color: 0xfff3dc }),
  );
  laylight.rotation.x = Math.PI / 2;
  laylight.position.y = H - 0.01;
  group.add(laylight);

  // --- a museum bench facing the painting --------------------------------
  group.add(buildBench(wood));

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
  bench.position.set(0, 0, 0.5);
  bench.name = 'bench';
  return bench;
}

/**
 * Lighting: a dim warm hemisphere fill, a soft laylight from above and two
 * warm spotlights that pick out the painting with soft shadows.
 * `target` is the painting group (used to aim the spots).
 */
export function buildLights(scene, target) {
  const { DEPTH: D, HEIGHT: H } = ROOM;
  scene.add(new THREE.HemisphereLight(0xfff1dd, 0x3a2a20, 0.55));

  const top = new THREE.DirectionalLight(0xfff4e2, 0.35);
  top.position.set(0, H, 0);
  scene.add(top);

  const spots = [];
  for (const x of [-1.6, 1.6]) {
    const s = new THREE.SpotLight(0xffe2b8, 55, 14, THREE.MathUtils.degToRad(26), 0.55, 1.6);
    s.position.set(x, H - 0.3, -D / 2 + 3.2);
    s.target = target;
    s.castShadow = true;
    s.shadow.mapSize.set(2048, 2048);
    s.shadow.bias = -0.0004;
    s.shadow.radius = 6;
    s.shadow.camera.near = 0.5;
    scene.add(s);
    spots.push(s);
  }
  return spots;
}
