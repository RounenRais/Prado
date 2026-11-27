// Gallery lighting with an affordable shadow budget.
//
//  - a dim warm hemisphere fill + a soft top light (no shadows);
//  - one plain spotlight per artwork (no shadows), aimed at its centre;
//  - a pool of TWO shadow-casting spotlights (2048² maps) that is moved to
//    the artwork you are at. When the pool lights an artwork, that artwork's
//    plain spot is set to intensity 0 (never toggled invisible: changing the
//    number of lights would recompile every shader).
// Per-artwork brightness/colour comes from assets/artworks.json (`light`).
import * as THREE from 'three';
import { HALL } from './room.js';

const BASE_INTENSITY = 110;   // matches the original two 55-unit spots
const SHADOW_SPOTS = 2;

/** Ceiling height above an artwork (the room whose wall it hangs on). Pure. */
export function ceilingAt(x, z, plan = HALL) {
  let h = plan.height;
  for (const r of plan.rooms) {
    if (x >= r.x0 - 0.1 && x <= r.x1 + 0.1 && z >= r.z0 - 0.1 && z <= r.z1 + 0.1) h = Math.min(h, r.height);
  }
  return h;
}

/** Where to hang an artwork's light(s): in front of the wall, near the ceiling. Pure. */
export function rigFor(art) {
  const c = art.center, n = art.normal;
  const ceil = ceilingAt(c.x, c.z);
  const y = ceil - 0.3;
  // throw distance from the wall: keep the beam angle ~30° below horizontal-ish
  const out = THREE.MathUtils.clamp((y - c.y) * 1.3, 1.2, 3.2);
  const pos = new THREE.Vector3(c.x + n.x * out, y, c.z + n.z * out);
  const dist = pos.distanceTo(c);
  const radius = Math.max(art.width, art.height) * 0.62 + 0.25;
  const angle = Math.min(Math.atan(radius / dist) * 1.12, THREE.MathUtils.degToRad(50));
  const right = new THREE.Vector3(n.z, 0, -n.x);
  return { pos, dist, angle, right, spread: Math.min(1.6, art.width * 0.45) };
}

export class GalleryLights {
  constructor(scene, artworks) {
    this.artworks = artworks;
    this.hemi = new THREE.HemisphereLight(0xfff1dd, 0x3a2a20, 0.5);
    scene.add(this.hemi);
    const top = new THREE.DirectionalLight(0xfff4e2, 0.3);
    top.position.set(0, HALL.height, 0);
    scene.add(top);
    this.top = top;

    this.rigs = new Map();
    for (const a of artworks) {
      const rig = rigFor(a);
      const L = a.def.light ?? {};
      rig.intensity = BASE_INTENSITY * (L.intensity ?? 1) * (rig.dist / 4.5) ** 1.6; // decay-compensated
      rig.color = new THREE.Color(L.color ?? 0xffe2b8);
      const s = new THREE.SpotLight(rig.color, rig.intensity, 16, rig.angle, 0.55, 1.6);
      s.position.copy(rig.pos);
      s.target = a.lightTarget ?? a.group;
      s.name = `spot-${a.id}`;
      scene.add(s);
      rig.plain = s;
      this.rigs.set(a, rig);
    }

    this.pool = [];
    for (let i = 0; i < SHADOW_SPOTS; i++) {
      const s = new THREE.SpotLight(0xffe2b8, 0, 16, 0.4, 0.55, 1.6);
      s.castShadow = true;
      s.shadow.mapSize.set(2048, 2048);
      s.shadow.bias = -0.0004;
      s.shadow.radius = 6;
      s.shadow.camera.near = 0.5;
      s.name = `shadow-spot-${i}`;
      scene.add(s);
      this.pool.push(s);
    }
    this.lit = null;
    this.setShadowTarget(artworks[0]);
  }

  /** Move the shadow-casting pair to `art` (no-op if it is already there). */
  setShadowTarget(art) {
    if (!art || art === this.lit) return;
    const rig = this.rigs.get(art);
    this.pool.forEach((s, i) => {
      const side = i === 0 ? -1 : 1;
      s.position.copy(rig.pos).addScaledVector(rig.right, side * rig.spread);
      s.target = art.lightTarget ?? art.group;
      s.angle = rig.angle;
      s.color.copy(rig.color);
      s.shadow.needsUpdate = true;
    });
    this.lit = art;
    this._applyIntensities();
  }

  /**
   * Fade every gallery light (1 = normal, 0 = dark) — used when diving into a
   * painting. Lights are dimmed, never hidden (no shader recompiles).
   */
  setDim(k) {
    if (k === this.dim) return;
    this.dim = k;
    this._applyIntensities();
  }

  _applyIntensities() {
    const k = this.dim ?? 1;
    this.hemi.intensity = 0.5 * k;
    this.top.intensity = 0.3 * k;
    for (const [art, rig] of this.rigs) rig.plain.intensity = art === this.lit ? 0 : rig.intensity * k;
    const lit = this.rigs.get(this.lit);
    for (const s of this.pool) s.intensity = (lit.intensity / SHADOW_SPOTS) * k;
  }

  /** Spotlight objects (tests/debug). */
  get spots() { return [...this.pool, ...[...this.rigs.values()].map((r) => r.plain)]; }
}
