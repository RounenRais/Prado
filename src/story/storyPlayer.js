// Animated narration inside a painting. A story is a list of beats (from the
// artwork's motifs.json): the camera glides to a point of the painting and
// zooms (director.view), the motif being told about stays lit while the rest
// of the world dims (label-map mask on the layers / billboard tint in the TIP
// room), a caption fades in, and an optional effect draws CV results as
// light: the rifle and lance lines found by HoughLinesP, the ray, the gazes.
// It plays by itself; → / ← / click step through it, Esc leaves.
import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { getLang } from '../ui/i18n.js';

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const u = clamp01((x - a) / (b - a)); return u * u * (3 - 2 * u); };
const approach = (cur, target, dt, halfLife) => cur + (target - cur) * (1 - Math.pow(0.5, dt / halfLife));

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,248,225,1)'); r.addColorStop(0.18, 'rgba(255,220,150,0.85)');
  r.addColorStop(0.45, 'rgba(255,180,90,0.25)'); r.addColorStop(1, 'rgba(255,160,60,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export class StoryPlayer {
  constructor(art, ctx) {
    this.art = art; this.ctx = ctx;
    this.beats = art.motifsDoc?.story ?? [];
    this.meaning = art.motifsDoc?.meaning ?? {};
    this.group = new THREE.Group();
    this.group.name = 'story-fx';
    this.view = { u: 0.5, v: 0.5, zoom: 0, amt: 0 };
    this.mats = [];
    this.fx = {};
  }

  get ok() { return this.beats.length > 0; }

  start() {
    const f = this.art.def.dive?.focus ?? [0.5, 0.5];
    Object.assign(this.view, { u: f[0], v: f[1], zoom: 0, amt: 0 });
    this.ctx.director.view = this.view;
    this.ctx.director.world(this.art).add(this.group);
    this.ctx.ui.open(this.beats.length);
    this.focusId = null; this.focusAmt = 0;
    this.go(0);
  }

  stop() {
    this.ctx.ui.close();
    this.group.removeFromParent();
    this._applyFocus(null, 0);
    const u = this.ctx.post.uniforms;
    u.uDarkness.value = 0; u.uSpot.value.w = 0; u.uTorch.value.w = 0;
    this.ctx.director.view = null;
    this.group.traverse((o) => o.geometry?.dispose());
    for (const m of this.mats) m.dispose();
    this.videoTex?.dispose();
  }

  next() { this.go(Math.min(this.beats.length - 1, this.i + 1)); }
  prev() { this.go(Math.max(0, this.i - 1)); }

  go(i) {
    this.i = i; this.t = 0;
    const b = this.beats[i];
    this.ctx.ui.show(i, b, (s) => this._fill(s));
    this._clearFx();
    if (b.fx) this._buildFx(b.fx);
  }

  /** {spanish.count}, {dutch.meanTilt}, {figure} → CV results from the manifest. */
  _fill(s) {
    const M = this.art.manifest?.meaning ?? {};
    const tr = getLang() === 'tr';
    const num = (x, d = 1) => (tr ? x.toFixed(d).replace('.', ',') : x.toFixed(d));
    return s.replace(/\{(\w+)\.(\w+)\}/g, (_, a, b) => { const v = M.stats?.[a]?.[b]; return v == null ? '–' : (Number.isInteger(v) ? String(v) : num(v)); })
      .replace('{figure}', M.figureFraction != null ? num(100 * M.figureFraction) : '–');
  }

  // --- effects -----------------------------------------------------------------
  _mat(width, opts = {}) {
    const m = new LineMaterial({ linewidth: width, vertexColors: true, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, ...opts });
    this.mats.push(m);
    return m;
  }

  /** A light stroke from a to b: bright head fading to nothing (additive). */
  _stroke(mat, a, b, c0 = [1, 0.86, 0.55], c1 = [0.25, 0.12, 0.02]) {
    const g = new LineGeometry();
    g.setPositions([a.x, a.y, a.z, b.x, b.y, b.z]);
    g.setColors([...c0, ...c1]);
    const l = new Line2(g, mat);
    l.frustumCulled = false; l.renderOrder = 60;
    this.group.add(l);
    return l;
  }

  _clearFx() {
    for (const o of [...this.group.children]) { o.removeFromParent(); o.geometry?.dispose(); }
    this.fx = {};
    if (this.mirror) this.mirror = null;
  }

  _buildFx(kind) {
    const d = this.ctx.director, art = this.art, W = (u, v, where) => d.worldAt(art, u, v, where);
    const L = art.manifest?.meaning?.lines ?? {};
    if (kind === 'rifles' || kind === 'rifles-target') {
      const target = W(this.meaning.target[0], this.meaning.target[1], 'mid');
      const mat = this._mat(2.2), ext = this._mat(1.4);
      this.fx.rifles = (L.rifles ?? []).map(({ seg }, k) => {
        const [x1, y1, x2, y2] = seg;
        const [mu, mv, bu, bv] = x1 < x2 ? [x1, y1, x2, y2] : [x2, y2, x1, y1];
        const butt = W(bu, bv, 'front'), muzzle = W(mu, mv, 'front');
        return { butt, muzzle, target, line: this._stroke(mat, butt, butt), ext: this._stroke(ext, muzzle, muzzle, [1, 0.5, 0.25], [0.6, 0.15, 0.05]), delay: k * 0.07 };
      });
      this.fx.matA = mat; this.fx.matB = ext; this.fx.kind = kind;
    } else if (kind === 'spanish' || kind === 'dutch' || kind === 'lance') {
      // 'lance' (Charles V at Mühlberg): the Hough segments of the single diagonal lance, drawn on the middle plane
      const where = kind === 'spanish' ? 'background' : kind === 'lance' ? 'mid' : 'front';
      const col = kind === 'dutch' ? [1, 0.42, 0.22] : [1, 0.86, 0.5];
      const mat = this._mat(kind === 'spanish' ? 2.4 : 3.2);
      this.fx.lances = (L[kind] ?? []).map(({ seg }, k) => {
        const [x1, y1, x2, y2] = seg;
        const [tu, tv, bu, bv] = y1 < y2 ? [x1, y1, x2, y2] : [x2, y2, x1, y1];   // draw upward
        const top = W(tu, tv, where), bottom = W(bu, bv, where);
        return { top, bottom, line: this._stroke(mat, bottom, bottom, col, col.map((c) => c * 0.25)), delay: (k * 0.61803) % 1.6 };
      });
      this.fx.mat = mat;
    } else if (kind === 'gaze') {
      const mat = this._mat(1.6);
      const ids = Object.keys(this.meaning.eyes ?? {});
      this.fx.gaze = ids.map((id, k) => ({ p: W(...this.meaning.eyes[id], id), line: null, delay: k * 0.35 }));
      for (const g of this.fx.gaze) g.line = this._stroke(mat, g.p, g.p);
      this.fx.mat = mat;
    } else if (kind === 'ray') {
      const segs = L.ray ?? [];
      let a = this.meaning.from, b = this.meaning.to;
      if (segs.length) {
        const s = segs.reduce((x, y) => (Math.hypot(y.seg[2] - y.seg[0], y.seg[3] - y.seg[1]) > Math.hypot(x.seg[2] - x.seg[0], x.seg[3] - x.seg[1]) ? y : x)).seg;
        const proj = (p) => { const dx = s[2] - s[0], dy = s[3] - s[1], t = ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / (dx * dx + dy * dy); return [s[0] + t * dx, s[1] + t * dy]; };
        a = proj(a); b = proj(b);
      }
      const A = W(a[0], a[1], 'background'), B = W(b[0], b[1], 'mid');
      const mat = this._mat(5);
      const tex = glowTexture();
      const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthTest: false, toneMapped: false, opacity: 0 }));
      this.mats.push(spr.material, tex);
      spr.renderOrder = 61;
      this.group.add(spr);
      this.fx.ray = { A, B, line: this._stroke(mat, A, A, [0.25, 0.18, 0.05], [1, 0.9, 0.6]), spr };
      this.fx.mat = mat;
    } else if (kind === 'mirror') {
      this._buildMirror();
    }
  }

  _buildMirror() {
    const d = this.ctx.director, art = this.art;
    const [u0, v0, u1, v1] = this.meaning.mirror;
    const q = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => d.worldAt(art, u, v, 'back'));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(q.flatMap((p) => [p.x, p.y, p.z]), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([1, 1, 0, 1, 0, 0, 1, 0], 2));   // a mirror: flipped
    g.setIndex([0, 3, 1, 1, 3, 2]);
    this.mirrorU = { uVideo: { value: null }, uHas: { value: 0 }, uK: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.mirrorU, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // the visitor's face as an old, warm, softly blurred mirror image
      fragmentShader: `uniform sampler2D uVideo; uniform float uHas, uK; varying vec2 vUv;
        void main() {
          vec2 q = vUv - 0.5;
          vec2 uv = vec2(0.5) + q * vec2(0.8, 1.0);
          vec3 v = vec3(0.0);
          for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) v += texture2D(uVideo, uv + vec2(float(i), float(j)) * 0.003).rgb;
          v /= 25.0;
          float l = dot(v, vec3(0.299, 0.587, 0.114));
          vec3 col = mix(vec3(l), v, 0.3) * vec3(1.0, 0.84, 0.6);
          float a = uHas * uK * 0.88 * (1.0 - smoothstep(0.32, 0.5, length(q * vec2(1.0, 0.85))));
          gl_FragColor = vec4(col, a);
        }`,
    });
    this.mats.push(mat);
    this.mirror = new THREE.Mesh(g, mat);
    this.mirror.renderOrder = 62;
    this.mirror.frustumCulled = false;
    this.group.add(this.mirror);
  }

  // --- focus ----------------------------------------------------------------------
  _applyFocus(id, amt) {
    const art = this.art;
    if (art.tipRoom) {
      const fig = art.tipRoom.figures.some((f) => f.id === id);
      art.tipRoom.setFocus(fig ? id : (id ? '__none__' : null), amt);
    } else if (art.portal) {
      const idx = id ? art.motifs.findIndex((m) => m.id === id) : -1;
      art.portal.focus.id.value = idx + 1;
      art.portal.focus.amt.value = idx >= 0 ? amt : 0;
    }
  }

  update(dt) {
    const b = this.beats[this.i];
    this.t += dt;
    const u = this.ctx.post.uniforms, d = this.ctx.director, art = this.art;
    // camera: an unhurried glide to the beat's point and zoom
    this.view.amt = approach(this.view.amt, 1, dt, 0.8);
    this.view.u = approach(this.view.u, b.view[0], dt, 1.3);
    this.view.v = approach(this.view.v, b.view[1] + (b.zoom === 'fit' ? 0.03 : 0), dt, 1.3);
    const z = b.zoom === 'fit' ? this.ctx.director.fitZoom(this.art) : (b.zoom ?? 0);
    this.view.zoom = approach(this.view.zoom, z, dt, 0.9);
    // focus: fade the old motif out, then the new one in
    const want = b.focus ?? null;
    if (want !== this.focusId) {
      this.focusAmt = approach(this.focusAmt, 0, dt, 0.25);
      if (this.focusAmt < 0.02) { this.focusId = want; this.focusAmt = 0; }
    } else if (want) this.focusAmt = approach(this.focusAmt, smooth(0.4, 1.6, this.t), dt, 0.35);
    this._applyFocus(this.focusId, this.focusAmt);

    // a back-wall motif in the TIP room (mirror, doorway) is lit with a soft pool
    u.uSpot.value.w = 0; u.uDarkness.value = 0; u.uTorch.value.w = 0;
    if (art.tipRoom && this.focusId && !art.tipRoom.figures.some((f) => f.id === this.focusId)) {
      const m = art.motifs.find((x) => x.id === this.focusId);
      if (m) {
        const cu = m.polygon.reduce((s, p) => s + p[0], 0) / m.polygon.length, cv = m.polygon.reduce((s, p) => s + p[1], 0) / m.polygon.length;
        const s = d.toScreen(d.worldAt(art, cu, cv, 'back'));
        u.uDarkness.value = 0.6 * this.focusAmt;
        u.uSpot.value.set(s.x, s.y, 0.16, 1);
      }
    }
    this._updateFx(b.fx, dt);
    // auto-advance (the last beat holds)
    if (this.t > b.dur && this.i < this.beats.length - 1) this.next();
  }

  _updateFx(kind, dt) {
    const t = this.t, b = this.beats[this.i], fade = 1 - smooth(b.dur - 0.9, b.dur, t);
    const u = this.ctx.post.uniforms, res = this.ctx.renderer.getDrawingBufferSize(new THREE.Vector2());
    for (const m of this.mats) if (m.isLineMaterial) m.resolution.copy(res);
    if (this.fx.rifles) {
      const target = kind === 'rifles-target';
      for (const r of this.fx.rifles) {
        const g1 = smooth(0.6 + r.delay, 1.6 + r.delay, t);
        r.line.geometry.setPositions([r.butt.x, r.butt.y, r.butt.z, ...r.butt.clone().lerp(r.muzzle, g1).toArray()]);
        const g2 = target ? smooth(0.3 + r.delay, 2.4 + r.delay, t) : smooth(1.8 + r.delay, 4.8 + r.delay, t) * 0.55;
        r.ext.geometry.setPositions([...r.muzzle.toArray(), ...r.muzzle.clone().lerp(r.target, g2).toArray()]);
      }
      this.fx.matA.opacity = (target ? 0.5 : 0.95) * fade;
      this.fx.matB.opacity = (target ? 0.9 : 0.55) * fade * (0.85 + 0.15 * Math.sin(t * 3));
    }
    if (this.fx.lances) {
      for (const l of this.fx.lances) {
        const g = smooth(0.5 + l.delay, 1.7 + l.delay, t);
        l.line.geometry.setPositions([...l.bottom.toArray(), ...l.bottom.clone().lerp(l.top, g).toArray()]);
      }
      this.fx.mat.opacity = 0.9 * fade;
    }
    if (this.fx.gaze) {
      // fine threads from each pair of eyes toward a point just in front of you
      const you = new THREE.Vector3(0, -0.12, -0.4).applyMatrix4(this.ctx.camera.matrixWorld);
      for (const g of this.fx.gaze) {
        const k = smooth(0.6 + g.delay, 2.6 + g.delay, t);
        g.line.geometry.setPositions([...g.p.toArray(), ...g.p.clone().lerp(you, k).toArray()]);
      }
      this.fx.mat.opacity = 0.8 * fade;
    }
    if (this.fx.ray) {
      const r = this.fx.ray, k = smooth(1.0, 5.0, t);
      const head = r.A.clone().lerp(r.B, k);
      r.line.geometry.setPositions([...r.A.toArray(), ...head.toArray()]);
      this.fx.mat.opacity = 0.85 * fade;
      r.spr.position.copy(head);
      const s = 0.45 + 0.08 * Math.sin(t * 5);
      r.spr.scale.set(s, s, 1);
      r.spr.material.opacity = smooth(0.6, 1.2, t) * fade;
      // the arrival: Mary is lit
      const arrive = smooth(4.6, 5.4, t) * fade;
      if (arrive > 0) {
        const sb = this.ctx.director.toScreen(r.B);
        u.uDarkness.value = Math.max(u.uDarkness.value, 0.35 * arrive);
        u.uSpot.value.set(sb.x, sb.y, 0.22, arrive);
      }
    }
    if (this.mirror) {
      const video = this.ctx.tracker.video;
      if (video && video.readyState >= 2) {
        if (!this.videoTex || this.videoTex.image !== video) {
          this.videoTex?.dispose();
          this.videoTex = new THREE.VideoTexture(video);
          this.videoTex.colorSpace = THREE.SRGBColorSpace;
        }
        this.mirrorU.uVideo.value = this.videoTex;
        this.mirrorU.uHas.value = 1;
      }
      this.mirrorU.uK.value = smooth(1.5, 3, t) * fade;
    }
    if (kind === 'heartbeat') {
      const beat = Math.max(0, Math.sin(t * 7.2)) ** 10;
      u.uDarkness.value = Math.max(u.uDarkness.value, (0.35 + 0.25 * beat) * smooth(0, 1, t));
      u.uVignette.value = Math.max(u.uVignette.value, 0.7 + 0.25 * beat);
    }
    if (kind === 'dark') u.uDarkness.value = Math.max(u.uDarkness.value, 0.45 * smooth(0, 1.5, t) * fade);
  }
}
