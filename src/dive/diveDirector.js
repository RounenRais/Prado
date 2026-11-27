// Runs the "dive into the painting" for the focused artwork each frame:
// camera path + dolly-zoom, gallery light fade, layer layout (time-travel
// depths → dive depths), the alive atmosphere (breathing layers, dust,
// candle flicker, drift, grain, god rays) and which scene gets rendered.
// The geometry/timing itself is pure and lives in diveMath.js.
import * as THREE from 'three';
import { diveState, diveDepths, fillFactor, mixDepths, smoothstep, plateCover } from './diveMath.js';
import { DustMotes, candle } from './atmosphere.js';
import { DivePost } from './postfx.js';

export class DiveDirector {
  constructor({ renderer, camera, scene, lights, offAxis, galleryFov }) {
    Object.assign(this, { renderer, camera, scene, lights, offAxis, galleryFov });
    this.post = new DivePost();
    this.dust = new Map();     // artwork -> DustMotes
    this.time = 0;
    this.state = null;
    this._v = new THREE.Vector3();
    this._r = new THREE.Vector3();
    this.envIntensity = scene.environmentIntensity;
  }

  setSize(w, h) { this.post.setSize(w, h); }

  /** Geometry of one artwork's dive (depends on the screen aspect). */
  params(art) {
    const D = art.focusPose(this.galleryFov).distance;
    const dd = diveDepths(art.height, art.def.dive?.dive_depths);
    const aspect = this.camera.aspect;
    // F = 1: inside, the view never extends beyond the painting's own width at
    // the mid layer (anything wider would need content the painter never made);
    // tall pictures are cropped vertically and dive.focus picks the region.
    const F = fillFactor(aspect, art.width / art.height, 1);
    const focus = art.def.dive?.focus ?? [0.5, 0.5];
    // TIP room: frame the figures (median billboard depth) instead of the mid layer
    const dMid = art.tipRoom ? art.tipRoom.midDepth : dd.mid;
    return { D, w: art.width, h: art.height, dMid, depths: dd, aspect, F, focus, galleryFov: this.galleryFov };
  }

  _dust(art, p) {
    let d = this.dust.get(art);
    if (!d) {
      const s = (p.D + p.depths.background) / p.D;
      const far = art.tipRoom ? art.tipRoom.geom.backDepth : p.depths.background;
      const spread = art.tipRoom ? art.tipRoom.tip.depth : 1;
      d = new DustMotes({ w: art.width * 1.6 * spread, h: art.height * 1.1 * spread, zNear: 0.15 * p.D, zFar: -far * 0.9 }, { count: art.tipRoom ? 1100 : 650 });
      (art.tipRoom?.anchor ?? art.portal.anchor).add(d.points);
      d.points.scale.set(1, 1, 1);
      d.extent = s;
      this.dust.set(art, d);
    }
    return d;
  }

  /** Forget per-artwork objects when an artwork's stages are disposed. */
  release(art) {
    const d = this.dust.get(art);
    if (d) { d.points.removeFromParent(); d.dispose(); this.dust.delete(art); }
  }

  /**
   * @param art   focused Artwork (stages ready)
   * @param dive  eased dive value 0..1
   * @param eye   head/mouse eye offset {x, y, z} in metres (gallery scale)
   * @returns the dive state (see diveMath.diveState)
   */
  update(dt, art, dive, eye) {
    this.time += dt;
    const p = this.params(art);
    const st = diveState(dive, p);
    this.state = st;
    const portal = art.portal;

    // --- layers: time-travel depths (separation 1) → dive depths, alive ------
    const timeDepths = portal.depths;
    const depths = mixDepths(timeDepths, p.depths, st.depthMix);
    const t = this.time;
    const amp = 0.004 * st.life;                       // ≤ 0.4 % "breathing"
    // the story may pan anywhere inside the painting: cover the worst case
    const panEnd = art.tipRoom ? [0, 0] : [0.22 * art.width, 0.22 * art.height];
    const cover = plateCover(p, p.depths.background, panEnd);   // plate fills the view at the end
    portal.breath.background = (1 + (cover - 1) * st.depthMix) * (1 + amp * 0.5 * Math.sin(t * 0.9 + 0.3));
    portal.breath.mid = 1 + amp * Math.sin(t * 1.13 + 2.1);
    portal.breath.front = 1 + amp * Math.sin(t * 0.97 + 4.4);
    portal.setLayout(depths);
    portal.setFeather(st.depthMix > 0.01);
    art.tipRoom?.breathe(t, amp);

    // --- camera: along the wall normal, dolly-zoom, drift, head parallax -----
    const base = art.center.clone().addScaledVector(art.normal, st.e);
    // drift toward the artwork's point of interest (registry dive.focus) as we go in
    const pan = smoothstep(0.5, 0.92, dive);          // only once the canvas is crossed
    const right = this._r.set(art.normal.z, 0, -art.normal.x);
    // look-at point: the artwork's dive.focus, or the current story beat (this.view)
    const v = this.view, va = v ? v.amt : 0;
    const fu = p.focus[0] + ((v?.u ?? p.focus[0]) - p.focus[0]) * va;
    const fv = p.focus[1] + ((v?.v ?? p.focus[1]) - p.focus[1]) * va;
    const zoom = Math.max(0.2, 1 + (v?.zoom ?? 0) * va);
    // a camera translation of x moves the view by x on every layer; keep the
    // zoomed view inside the painting at the middle layer
    const midS = (p.D + p.dMid) / p.D;
    const maxX = (art.width / 2) * midS * (1 - 1 / zoom);
    const clampAbs = (x, m) => Math.max(-m, Math.min(m, x));
    // inside a story the painting may float in darkness (frame mask), so the
    // camera may pan up to the painting's edges; otherwise stay inside the image
    const limX = va > 0 ? (art.width / 2) * midS * 0.9 : Math.max(maxX, Math.abs((p.focus[0] - 0.5) * art.width));
    const limY = va > 0 ? (art.height / 2) * midS * 0.9 : Math.max(this._maxY(art, p, zoom), Math.abs((0.5 - p.focus[1]) * art.height));
    const offX = !art.tipRoom ? clampAbs((fu - 0.5) * art.width * (va > 0 ? midS : 1), limX) : (fu - 0.5) * art.width;
    const offY = !art.tipRoom ? clampAbs((0.5 - fv) * art.height * (va > 0 ? midS : 1), limY) : (0.5 - fv) * art.height;
    base.addScaledVector(right, offX * pan);
    base.y += offY * pan;
    this.zoom = zoom;
    const drift = st.life;
    const k = st.inside ? 0.35 : 1;                     // smaller head range inside the scene
    // head range inside is clamped to the plate's safety margin (see plateCover)
    const cl = (v, m) => (st.inside ? Math.max(-m, Math.min(m, v)) : v);
    const ex = cl((eye?.x ?? 0) * k, 0.05) + drift * (0.02 * Math.sin(t * 0.23) + 0.008 * Math.sin(t * 0.61 + 1));
    const ey = cl((eye?.y ?? 0) * k, 0.035) + drift * (0.014 * Math.sin(t * 0.19 + 2) + 0.006 * Math.sin(t * 0.47));
    const ez = (eye?.z ?? 0) * k * 0.5;
    this.camera.fov = 2 * Math.atan(Math.tan((st.fov * Math.PI) / 360) / (this.zoom ?? 1)) * 180 / Math.PI;
    this.offAxis.screenDist = st.e + p.dMid;
    this.offAxis.apply(base, art.yaw, { x: ex, y: ey, z: ez });

    // story framing: everything outside the painting's rectangle (middle layer)
    // fades to black, so a zoomed-out or panned view shows the painting
    // floating in darkness instead of mirrored overscan
    const u0 = this.post.uniforms;
    if (!art.tipRoom && va > 0) {
      this.camera.updateMatrixWorld();
      const a = this.toScreen(this.worldAt(art, 0, 0, 'mid')), b = this.toScreen(this.worldAt(art, 1, 1, 'mid'));
      u0.uFrame.value.set(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y));
      u0.uFrameAmt.value = va * st.life;
    } else u0.uFrameAmt.value = 0;

    // --- gallery fades out ----------------------------------------------------
    this.lights.setDim(st.lightsDim);
    this.scene.environmentIntensity = this.envIntensity * st.lightsDim;

    // --- atmosphere -------------------------------------------------------------
    const dust = this._dust(art, p);
    dust.update(t, st.life, this.post.uniforms.uRes.value.y);
    const c = candle(t);
    const u = this.post.uniforms;
    u.uTime.value = t;
    u.uVignette.value = st.vignette;
    u.uExposure.value = (1 + 0.2 * st.life) * (1 + (c.exposure - 1) * st.life); // candle-lit, a touch brighter inside
    u.uWarmth.value = (0.35 + 0.5 * c.warmth) * st.life;
    u.uGrain.value = 0.035 * st.life + 0.012 * (1 - st.lightsDim);
    u.uFlash.value = st.flash;
    u.uStreaks.value = st.streaks;

    // god rays from the light source found by CV (manifest.light), on the plate
    const L = art.manifest?.light;
    if (L && L.strength > 0 && st.inside) {
      if (art.tipRoom) art.tipRoom.backWallPoint(L.x, L.y, this._v);   // the light lies in the room's back wall
      else {
        const s = (p.D + depths.background) / p.D * portal.breath.background;
        this._v.set((L.x - 0.5) * art.width * s, (0.5 - L.y) * art.height * s, -depths.background);
        portal.anchor.localToWorld(this._v);
      }
      this._v.project(this.camera);
      u.uGodPos.value.set((this._v.x + 1) / 2, (this._v.y + 1) / 2);
      u.uGodAmt.value = L.strength * st.life;
    } else u.uGodAmt.value = 0;
    return st;
  }

  /** Zoom (as used in story beats) that fits the whole painting in the view. */
  fitZoom(art) {
    const p = this.params(art), end = diveState(1, p);
    const T = Math.tan((end.fov * Math.PI) / 360);
    const visH = (end.e + p.dMid) * T, visW = visH * p.aspect;
    const midS = (p.D + p.dMid) / p.D;
    // fit between the story's letterbox bars (11 % + 17 % of the height) with a margin
    const f = Math.min(visH * 0.64 / ((art.height / 2) * midS), visW * 0.9 / ((art.width / 2) * midS));
    return Math.min(0, f - 1);
  }

  /** Vertical pan limit at the middle layer for a zoomed view (multiplane). */
  _maxY(art, p, zoom) {
    const midS = (p.D + p.dMid) / p.D;
    const T = Math.tan((diveState(1, p).fov * Math.PI) / 360) / zoom;
    const visibleHalfH = (diveState(1, p).e + p.dMid) * T;
    return Math.max(0, (art.height / 2) * midS - visibleHalfH);
  }

  /** The scene that holds the painting's world (TIP room or the layers). */
  world(art) { return art.tipRoom?.scene ?? art.portal.scene; }

  /**
   * World-space position of image point (u, v) on a given part of the
   * painting's world: a layer ('front' | 'mid' | 'background') for the
   * multiplane dive, or a figure id / 'back' for the TIP room.
   */
  worldAt(art, u, v, where, out = new THREE.Vector3()) {
    const { width: w, height: h } = art;
    if (art.tipRoom) {
      const t = art.tipRoom;
      const f = t.figures.find((x) => x.id === where);
      const lam = f ? f.lambda : t.tip.depth;
      out.set((u - 0.5) * w * lam, (0.5 - v) * h * lam, t.D * (1 - lam));
      return out.applyMatrix4(t.anchor.matrix);
    }
    const P = art.portal;
    const d = P.layout?.[where] ?? 0;
    const s = (P.D + d) / P.D * (P.breath[where] ?? 1);
    out.set((u - 0.5) * w * s, (0.5 - v) * h * s, -d);
    return out.applyMatrix4(P.anchor.matrix);
  }

  /** Screen uv (0..1, y up) of a world point. */
  toScreen(p, out = new THREE.Vector2()) {
    this._v.copy(p).project(this.camera);
    return out.set((this._v.x + 1) / 2, (this._v.y + 1) / 2);
  }

  /** Draw the frame: gallery (with the canvas as a window) or the layered scene. */
  render(art) {
    const st = this.state;
    // multiplane: the GrabCut layers; tip: the Tour-Into-the-Picture room
    const world = art.tipRoom?.scene ?? art.portal.scene;
    if (st.inside) {
      this.post.render(this.renderer, world, this.camera);
    } else {
      // the canvas is still a window: draw the world into its portal target
      const prev = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(art.portal.rt);
      this.renderer.clear();
      this.renderer.render(world, this.camera);
      this.renderer.setRenderTarget(prev);
      this.post.render(this.renderer, this.scene, this.camera);
    }
  }

  /** Back to the gallery: restore lights, fov, layers. */
  reset(art) {
    this.lights.setDim(1);
    this.scene.environmentIntensity = this.envIntensity;
    this.camera.fov = this.galleryFov;
    this.camera.updateProjectionMatrix();
    if (art?.portal) {
      art.portal.breath.background = art.portal.breath.mid = art.portal.breath.front = 1;
      art.portal.setFeather(false);
    }
    art?.tipRoom?.breathe(0, 0);
    const d = art && this.dust.get(art);
    if (d) d.update(this.time, 0, 1);
    this.state = null;
  }
}
