// Narrated tour around a free-standing sculpture. A different way of telling
// than the paintings' dive: there is nothing to step into, so the camera walks
// around the statue instead, and a single raking light travels with it,
// pulling the form out of a darkened court (a scan of plaster has no colour
// to speak of; light is the only storyteller). Each beat: a camera azimuth,
// distance and look height, a key-light azimuth, a caption in the letterbox.
// It plays by itself; → / ← / click step, drag turns the statue (the camera
// orbits), the wheel walks closer, Esc leaves.
import * as THREE from 'three';
import { HALL } from '../gallery/room.js';

const D2R = Math.PI / 180;
const approach = (cur, target, dt, halfLife) => cur + (target - cur) * (1 - Math.pow(0.5, dt / halfLife));
const smooth = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };

/** Camera position and orientation for an orbit pose around a sculpture. Pure. */
export function orbitPose(sc, az, at, dist) {
  const base = sc.group.position;
  const a = sc.yaw + az * D2R;                     // 0 = straight in front of the statue
  const look = new THREE.Vector3(base.x, sc.baseY + sc.height * at, base.z);
  // eye a little above the look point, never below the knee or through the skylight
  const y = THREE.MathUtils.clamp(look.y + dist * 0.12, 0.9, 3.4);
  const pos = new THREE.Vector3(base.x + Math.sin(a) * dist, y, base.z + Math.cos(a) * dist);
  // a statue near a wall: the camera stays in the statue's own room
  const r = HALL.rooms.find((q) => base.x > q.x0 && base.x < q.x1 && base.z > q.z0 && base.z < q.z1);
  if (r) {
    pos.x = THREE.MathUtils.clamp(pos.x, r.x0 + 0.3, r.x1 - 0.3);
    pos.z = THREE.MathUtils.clamp(pos.z, r.z0 + 0.3, r.z1 - 0.3);
  }
  const d = look.clone().sub(pos);
  return { position: pos, look, yaw: Math.atan2(-d.x, -d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)) };
}

export class SculptureTour {
  constructor(sc, { camera, controls, lights, ui, dom }) {
    Object.assign(this, { sc, camera, controls, lights, ui, dom });
    this.beats = sc.def.tour ?? [];
    this.cur = null;
    this.drag = { on: false, x: 0, az: 0, dist: 1, moved: 0 };
    this._down = (e) => { if (e.button === 0) Object.assign(this.drag, { on: true, x: e.clientX, moved: 0 }); };
    this._move = (e) => {
      if (!this.drag.on) return;
      const dx = e.clientX - this.drag.x;
      this.drag.x = e.clientX;
      this.drag.moved += Math.abs(dx);
      this.drag.az -= dx * 0.35;
    };
    this._up = () => { this.drag.on = false; };
    this._wheel = (e) => { this.drag.dist = THREE.MathUtils.clamp(this.drag.dist * (1 + Math.sign(e.deltaY) * 0.08), 0.6, 1.5); };
  }

  get ok() { return this.beats.length > 0; }

  /** A click that was not the end of a drag steps to the next beat. */
  click() { if (this.drag.moved < 6) this.next(); }

  start() {
    this.ui.open(this.beats.length);
    this.dom.addEventListener('pointerdown', this._down);
    window.addEventListener('pointermove', this._move);
    window.addEventListener('pointerup', this._up);
    this.dom.addEventListener('wheel', this._wheel, { passive: true });
    // begin where the focus glide ended: straight in front
    const b = this.beats[0];
    this.cur = { az: 0, at: b.at, dist: this.controls.focusDistance, light: b.light, dark: 0, block: 0, cut: 1 };
    for (const s of this.lights.pool) s.target = this.sc.lightTarget;
    // scans are dense, finely curved meshes: push the shadow lookup off the surface (no acne)
    for (const s of this.lights.pool) { this._nb ??= s.shadow.normalBias; s.shadow.normalBias = 0.025; }
    this.go(0);
  }

  stop() {
    this.ui.close();
    this.sc.setBlock?.(0, 1);
    this.dom.removeEventListener('pointerdown', this._down);
    window.removeEventListener('pointermove', this._move);
    window.removeEventListener('pointerup', this._up);
    this.dom.removeEventListener('wheel', this._wheel);
    // hand the gallery lighting back
    for (const s of this.lights.pool) s.shadow.normalBias = this._nb ?? 0;
    this.lights.lit = null;
    this.lights.setShadowTarget(this.sc);   // re-aims the pair, restores its intensity
    this.lights.setDim(1);
  }

  next() { this.go(Math.min(this.beats.length - 1, this.i + 1)); }
  prev() { this.go(Math.max(0, this.i - 1)); }

  go(i) {
    this.i = i; this.t = 0;
    this.ui.show(i, this.beats[i]);
  }

  update(dt) {
    const b = this.beats[this.i], c = this.cur, dr = this.drag;
    this.t += dt;
    // the camera walks: slow first, settling (long half-lives read as a dolly)
    const drift = Math.sin(this.t * 0.18) * 5;      // a breath of movement while a beat holds
    c.az = approach(c.az, b.az + drift, dt, 1.4);
    c.at = approach(c.at, b.at, dt, 1.2);
    c.dist = approach(c.dist, b.dist, dt, 1.3);
    c.light = approach(c.light, b.light, dt, 1.0);
    c.dark = approach(c.dark, 1, dt, 0.9);
    if (!dr.on) dr.az = approach(dr.az, 0, dt, 2.5);   // a dragged view drifts back to the story's
    const p = orbitPose(this.sc, c.az + dr.az, c.at, c.dist * dr.dist);
    this.camera.position.copy(p.position);
    this.camera.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
    // keep the walking controls in sync, so leaving glides out from here
    this.controls.position.copy(p.position);
    this.controls.yaw = p.yaw; this.controls.pitch = p.pitch;

    // light: the court dims, one raking key light circles the statue, a faint
    // rim light from behind separates it from the dark
    this.lights.setDim(1 - 0.78 * c.dark);
    const base = this.sc.group.position, top = this.sc.baseY + this.sc.height;
    const la = this.sc.yaw + c.light * D2R;
    const [key, rim] = this.lights.pool;
    key.position.set(base.x + Math.sin(la) * 2.4, top + 0.9, base.z + Math.cos(la) * 2.4);
    key.angle = 0.42; key.penumbra = 0.65;   // the statue, hardly the wall
    const ra = la + Math.PI * 0.9;
    rim.position.set(base.x + Math.sin(ra) * 2.8, top + 0.4, base.z + Math.cos(ra) * 2.8);
    rim.angle = 0.4; rim.penumbra = 0.9;
    const pulse = smooth(0, 1.2, this.t);
    key.intensity = 120 * (0.75 + 0.25 * pulse);
    rim.intensity = 28;
    key.color.setRGB(1, 0.9, 0.76); rim.color.setRGB(0.75, 0.82, 1);

    // "block": [from, to] — the stone appears, then the cut moves through it
    // over the beat; a beat without it lets the stone fade away
    if (b.block) {
      if (c.block < 0.02) c.cut = b.block[0];   // the stone fades in whole, then is cut
      c.block = approach(c.block, 1, dt, 0.5);
      const k = smooth(1.4, b.dur - 1.2, this.t);
      c.cut = approach(c.cut, THREE.MathUtils.lerp(b.block[0], b.block[1], k), dt, this.t < 1.4 ? 0.25 : 0.12);
    } else {
      c.block = approach(c.block, 0, dt, 0.6);
      if (c.block < 0.01) c.cut = 1;
    }
    this.sc.setBlock?.(c.block, c.cut);

    if (this.t > b.dur && this.i < this.beats.length - 1) this.next();
  }
}
