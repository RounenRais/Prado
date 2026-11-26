// Walking controls (WASD + pointer-lock mouse look) and "focus mode".
//
// Walk mode : click the canvas to lock the pointer, WASD/arrows to walk.
// Focus mode: entered automatically when you walk close to an artwork and
//             face it (or press F / double-click). The camera glides to a
//             fixed pose straight in front of that artwork's wall (any wall
//             orientation); time travel and head-parallax are active there.
//             Leave with Esc, S/↓ or Backspace.
import * as THREE from 'three';
import { clampToHall } from './room.js';
import { toWallFrame, angleDelta } from './registry.js';

const EYE = 1.6;
const SPEED = 2.4;            // m/s
const FOCUS_ENTER_DIST = 4.4; // max. distance from the wall that triggers focus (focus pose sits at 2–5 m)
const MARGIN = 0.5;           // keep this far from walls

export class GalleryControls extends EventTarget {
  /**
   * @param {THREE.PerspectiveCamera} camera
   * @param {HTMLElement} dom
   * @param {import('./artwork.js').Artwork[]} artworks (built: center, width, height, yaw, focusPose())
   */
  constructor(camera, dom, artworks) {
    super();
    this.camera = camera;
    this.dom = dom;
    this.artworks = artworks;
    this.target = artworks[0];  // artwork in (or last in) focus
    this.mode = 'walk';         // 'walk' | 'focus' | 'transition'
    this.yaw = 0; this.pitch = 0;
    this.keys = new Set();
    this.locked = false;
    this.cooldown = 0;          // seconds before auto-focus may trigger again
    this.position = new THREE.Vector3(0, EYE, -0.6);   // in the hall, facing Las Meninas
    this._tween = null;

    dom.addEventListener('click', () => { if (this.mode === 'walk') dom.requestPointerLock?.(); });
    dom.addEventListener('dblclick', () => this.enterFocus());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === dom;
      this.dispatchEvent(new Event('lockchange'));
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked || this.mode !== 'walk') return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * 0.0022, -1.2, 1.2);
    });
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      this.keys.add(e.code);
      if (this.exitBlocked?.()) return;           // the dive / auto journey own Esc, Backspace and Space
      if (e.code === 'KeyF') this.mode === 'focus' ? this.exitFocus() : this.enterFocus();
      if (this.mode === 'focus' && ['Escape', 'KeyS', 'ArrowDown', 'Backspace'].includes(e.code)) this.exitFocus();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    this._apply();
  }

  /** Gallery field of view (the dive temporarily changes camera.fov). */
  get fov() { return this.galleryFov ?? this.camera.fov; }

  /** Pose used in focus mode for the target artwork: centred, framing the whole frame. */
  get focusPose() { return this.target.focusPose(this.fov); }
  get focusDistance() { return this.focusPose.distance; }

  /** The artwork the camera is most "at": in front of it, close and facing it. */
  pickArtwork() {
    let best = null, bestScore = -Infinity;
    for (const a of this.artworks) {
      const f = toWallFrame(this.position, a.center, a.yaw);
      if (f.along <= 0) continue;
      const facing = Math.cos(angleDelta(a.yaw, this.yaw));
      const score = facing * 4 - f.along * 0.3 - Math.abs(f.lateral) / a.width;
      if (score > bestScore) { bestScore = score; best = a; }
    }
    return best ?? this.target;
  }

  /** Glide to the focus pose of `artwork` (default: the one you are looking at). */
  enterFocus(artwork = this.pickArtwork()) {
    if (this.mode !== 'walk') return;
    document.exitPointerLock?.();
    this.setTarget(artwork);
    this._startTween(this.focusPose, 'focus');
  }

  setTarget(artwork) {
    if (artwork === this.target) return;
    this.target = artwork;
    this.dispatchEvent(new CustomEvent('targetchange', { detail: artwork }));
  }

  /** Step back from the painting into walk mode. */
  exitFocus() {
    if (this.mode !== 'focus') return;
    const fp = this.focusPose;
    const back = {
      position: fp.position.clone().addScaledVector(this.target.normal, 1.6).setY(EYE),
      yaw: fp.yaw, pitch: 0,
    };
    this.cooldown = 1.5;
    this._startTween(back, 'walk');
  }

  /**
   * Jump to a spot a little behind `artwork`'s focus pose (keys 1–4 / the
   * floor plan) and glide into focus from there.
   */
  teleportTo(artwork) {
    if (this.mode === 'transition') this._tween = null;
    const fp = artwork.focusPose(this.fov);
    const p = fp.position.clone().addScaledVector(artwork.normal, 1.0);
    const c = clampToHall(p.x, p.z, MARGIN);
    this.mode = 'walk';
    this.position.set(c.x, EYE, c.z); this.yaw = fp.yaw; this.pitch = 0;
    this._apply();
    this.enterFocus(artwork);
  }

  /** Teleport (used by tests and the debug API). */
  setPose(x, y, z, yaw = 0, pitch = 0) {
    this.position.set(x, y, z); this.yaw = yaw; this.pitch = pitch;
    this.mode = 'walk'; this._tween = null; this._apply();
    this.dispatchEvent(new CustomEvent('modechange', { detail: 'walk' }));
  }

  _startTween(to, endMode) {
    this._tween = {
      from: { position: this.position.clone(), yaw: this.yaw, pitch: this.pitch },
      to, t: 0, dur: 1.2, endMode,
    };
    this.mode = 'transition';
    this.dispatchEvent(new CustomEvent('modechange', { detail: 'transition' }));
  }

  update(dt) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this._tween) {
      const tw = this._tween;
      tw.t = Math.min(1, tw.t + dt / tw.dur);
      const k = tw.t * tw.t * (3 - 2 * tw.t); // smoothstep easing
      this.position.lerpVectors(tw.from.position, tw.to.position, k);
      this.yaw = tw.from.yaw + angleDelta(tw.from.yaw, tw.to.yaw) * k;
      this.pitch = THREE.MathUtils.lerp(tw.from.pitch, tw.to.pitch, k);
      if (tw.t >= 1) {
        this._tween = null;
        this.yaw = tw.to.yaw;
        this.mode = tw.endMode;
        this.dispatchEvent(new CustomEvent('modechange', { detail: this.mode }));
      }
    } else if (this.mode === 'walk') {
      this._walk(dt);
    }
    this._apply();
  }

  _walk(dt) {
    const f = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0)
            - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const r = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0)
            - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    if (f || r) {
      const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const move = fwd.multiplyScalar(f).add(right.multiplyScalar(r)).normalize().multiplyScalar(SPEED * dt);
      this.position.add(move);
    }
    const c = clampToHall(this.position.x, this.position.z, MARGIN);
    this.position.x = c.x; this.position.z = c.z;
    this.position.y = EYE;

    // Auto-focus: close to an artwork's wall, roughly in front of it, facing it.
    if (this.cooldown > 0) return;
    for (const a of this.artworks) {
      const f = toWallFrame(this.position, a.center, a.yaw);
      const inFront = f.along > 0 && Math.abs(f.lateral) < a.width * 0.75;
      const facing = Math.cos(angleDelta(a.yaw, this.yaw)) > 0.7;
      if (f.along < Math.min(FOCUS_ENTER_DIST, a.focusPose(this.fov).distance + 0.6) && inFront && facing) { this.enterFocus(a); return; }
    }
  }

  _apply() {
    this.camera.position.copy(this.position);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}
