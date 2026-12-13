// (i) info hotspots: a small round DOM button floats in the hall beside every
// painting (above its wall label) and every sculpture (at the corner of its
// plinth). Each frame the 3D anchor is projected to the screen; the button is
// only shown while the visitor is walking, the work is in front of the camera,
// nearer than FAR metres and not hidden behind a wall. A click (or the I key,
// for the one nearest the crosshair - the mouse is captured while walking)
// opens the story panel. The overlay itself never takes pointer events.
import * as THREE from 'three';
import { addStrings, t, onLangChange } from './i18n.js';
import { toWallFrame } from '../gallery/registry.js';

addStrings({
  tr: { 'hs.open': 'Eser hakkında bilgi: {title}', 'hs.key': 'I tuşu: bilgi' },
  en: { 'hs.open': 'About this work: {title}', 'hs.key': 'Press I for info' },
});

const NEAR_FADE = 6;      // metres: fully opaque up to here
const FAR = 9;            // metres: gone beyond here
const AIM_PX = 90;        // crosshair radius (px) in which the I key picks a hotspot

export class Hotspots {
  /**
   * @param root      overlay element (#ui)
   * @param ctx       { camera, controls, artworks, occluder (Object3D walls), panel, busy: () => bool, menu }
   */
  constructor(root, ctx) {
    this.ctx = ctx;
    this.layer = document.createElement('div');
    this.layer.className = 'hotspots';
    root.appendChild(this.layer);
    this._v = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._ray = new THREE.Raycaster();
    this.items = ctx.artworks.map((a) => {
      const btn = document.createElement('button');
      btn.className = 'hotspot';
      btn.type = 'button';
      btn.hidden = true;
      btn.innerHTML = '<span class="hs-dot" aria-hidden="true">i</span><span class="hs-tip"><b></b><kbd></kbd></span>';
      btn.addEventListener('click', (e) => { e.stopPropagation(); this.ctx.panel.open(a); });
      btn.addEventListener('dblclick', (e) => e.stopPropagation());
      this.layer.appendChild(btn);
      return { a, btn, tip: btn.querySelector('.hs-tip b'), key: btn.querySelector('.hs-tip kbd'), anchor: null, vis: 0, occl: 0, occlAge: 99, lastShown: false, aim: false };
    });
    this._labels();
    onLangChange(() => this._labels());
    // keyboard route to the same panel: I opens the hotspot at the crosshair
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'KeyI' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || ctx.menu?.isOpen) return;
      const hit = this.items.filter((it) => it.shown).sort((x, y) => x.aimDist - y.aimDist)[0];
      if (hit && hit.aimDist < AIM_PX * AIM_PX * 4) ctx.panel.open(hit.a);
    });
  }

  _labels() {
    for (const it of this.items) {
      const title = it.a.title();
      it.tip.textContent = title;
      it.key.textContent = t('hs.key');
      it.btn.setAttribute('aria-label', t('hs.open').replace('{title}', title));
    }
  }

  /** World position of the icon: below the frame's lower right corner / the plinth corner. */
  _anchor(a) {
    if (a.anchor3) return a.anchor3;
    let local;
    if (a.kind === 'sculpture') {
      const fw = Math.max(a.size.x, a.size.z) * 1.15 + 0.2;           // plinth width (see Sculpture.build)
      local = new THREE.Vector3(fw / 2 + 0.14, 0.92, fw / 2 + 0.02);
    } else {
      // On a crowded wall the plaque (w/2 + 0.75 m) hides behind the neighbouring frame, and an icon above it lands on the
      // NEXT painting. So the icon sits on its own frame: the middle of the ebony moulding along the bottom edge, near the
      // lower right corner (frame geometry: see buildFrame in artwork.js), standing just proud of the moulding.
      const B = Math.min(0.2, 0.11 * Math.min(a.width, a.height) + 0.07);
      local = new THREE.Vector3(a.width / 2 - 0.25, -(a.height / 2 + 0.04 + B / 2), 0.1);
    }
    a.anchor3 = a.group.localToWorld(local);
    return a.anchor3;
  }

  /** Is the wall (or another room) between the camera and the point? Cached. */
  _blocked(it, dist, dt) {
    it.occlAge += dt;
    if (it.occlAge > 0.2) {
      it.occlAge = 0;
      const cam = this.ctx.camera.position;
      this._dir.copy(it.anchor).sub(cam).normalize();
      this._ray.set(cam, this._dir);
      this._ray.far = Math.max(0, dist - 0.12);
      it.occl = this.ctx.occluder && this._ray.intersectObject(this.ctx.occluder, true).length ? 1 : 0;
    }
    return it.occl === 1;
  }

  update(dt) {
    const { camera, controls, panel, menu } = this.ctx;
    const walking = controls.mode === 'walk' && !menu?.isOpen && !this.ctx.busy();
    document.body.classList.toggle('hotspots-on', walking);
    if (!walking) {
      if (panel.isOpen) panel.close();
      if (this._anyShown) for (const it of this.items) { it.btn.hidden = true; it.shown = false; it.vis = 0; }
      this._anyShown = false;
      return;
    }
    camera.updateMatrixWorld();
    const W = window.innerWidth, H = window.innerHeight;
    this._anyShown = true;
    for (const it of this.items) {
      const p = it.anchor = this._anchor(it.a);
      const dist = camera.position.distanceTo(p);
      let target = 0, sx = 0, sy = 0;
      if (dist < FAR) {
        // in front of the work (not behind its wall) and in front of the camera
        const f = toWallFrame(controls.position, it.a.center, it.a.yaw);
        const front = it.a.kind === 'sculpture' || f.along > 0.05;
        this._v.copy(p).project(camera);
        const inView = this._v.z > -1 && this._v.z < 1 && Math.abs(this._v.x) < 1.04 && Math.abs(this._v.y) < 1.04;
        if (front && inView && !this._blocked(it, dist, dt)) {
          target = dist < NEAR_FADE ? 1 : 1 - (dist - NEAR_FADE) / (FAR - NEAR_FADE);
          sx = (this._v.x * 0.5 + 0.5) * W; sy = (-this._v.y * 0.5 + 0.5) * H;
        }
      }
      // ease the opacity so icons do not pop
      it.vis += (target - it.vis) * Math.min(1, dt * 8);
      if (target === 0 && it.vis < 0.02) it.vis = 0;
      const show = it.vis > 0.02;
      if (!show) { if (!it.btn.hidden) it.btn.hidden = true; it.shown = false; continue; }
      it.btn.hidden = false;
      it.shown = true;
      it.btn.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -50%)`;
      it.btn.style.opacity = it.vis.toFixed(3);
      // a bit larger when close, smaller far away
      it.btn.style.setProperty('--s', (0.78 + 0.32 * Math.min(1, 4.5 / dist)).toFixed(3));
      it.btn.classList.toggle('flip', sx > W - 240);
      it.btn.classList.toggle('active', panel.isOpen && panel.art === it.a);
      it.aimDist = (sx - W / 2) ** 2 + (sy - H / 2) ** 2;
      const aim = controls.locked && it.aimDist < AIM_PX * AIM_PX;
      if (aim !== it.aim) { it.aim = aim; it.btn.classList.toggle('aim', aim); }
    }
  }
}
