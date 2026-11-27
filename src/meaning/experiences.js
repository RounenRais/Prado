// Interactive "meaning" experiences, one per artwork, active once you are
// inside the painting (end of the dive). The meaning is shown by doing:
//   gaze    (Las Meninas)  — you stand where the king and queen stand: the
//                            figures' gaze lines turn to follow you, and the
//                            mirror shows YOU when the camera is on.
//   lantern (3rd of May)   — you hold the lantern in the dark; the rifle
//                            lines found by HoughLinesP all lock onto the man
//                            in white; the soldiers never get a face.
//   order   (Breda)        — Hough line orientations: the Spanish forest of
//                            vertical lances vs. the few tilted Dutch pikes
//                            (with a histogram), and a spotlight on the key.
//   torch   (Saturn)       — search the darkness with a torch until you find
//                            the face.
import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { getLang } from '../ui/i18n.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';

const smooth = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };

/** Shared plumbing: a group in the painting's world, fat lines, fade-in. */
class Experience {
  constructor(art, ctx) {
    this.art = art; this.ctx = ctx;
    this.meaning = art.motifsDoc?.meaning ?? {};
    this.group = new THREE.Group();
    this.group.name = 'meaning';
    this.k = 0;               // fade-in 0..1
    this.t = 0;
    this.materials = [];
  }

  enter() {
    this.ctx.director.world(this.art).add(this.group);
    this.ctx.ui.show(this.spec(), (id) => this.onButton(id));
  }

  exit() {
    this.group.removeFromParent();
    this.ctx.ui.hide();
    const u = this.ctx.post.uniforms;
    u.uDarkness.value = 0; u.uTorch.value.w = 0; u.uSpot.value.w = 0;
  }

  dispose() {
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    for (const m of this.materials) m.dispose();
  }

  line(color, width = 3, dashed = false) {
    const mat = new LineMaterial({ color, linewidth: width, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false, dashed, dashSize: 0.12, gapSize: 0.08 });
    this.materials.push(mat);
    const l = new Line2(new LineGeometry(), mat);
    l.frustumCulled = false;
    l.renderOrder = 50;
    this.group.add(l);
    return l;
  }

  setLine(l, a, b) {
    l.geometry.setPositions([a.x, a.y, a.z, b.x, b.y, b.z]);
    if (l.material.dashed) l.computeLineDistances();
  }

  /** Pointer in screen uv (y up): the mouse if used recently, else the screen centre. */
  pointerUv(out = new THREE.Vector2()) {
    const p = this.ctx.pointer;
    if (performance.now() - p.lastMove < 4000) return out.set(p.x / window.innerWidth, 1 - p.y / window.innerHeight);
    return out.set(0.5, 0.5);
  }

  update(dt) {
    this.t += dt;
    this.k = Math.min(1, this.k + dt / 1.2);
    const res = this.ctx.renderer.getDrawingBufferSize(new THREE.Vector2());
    for (const m of this.materials) if (m.isLineMaterial) m.resolution.copy(res);
  }

  onClick() {}
  onButton() {}
}

// --- Las Meninas: who is being looked at? -------------------------------------------
class Gaze extends Experience {
  spec() {
    return {
      title: { tr: 'Kim kime bakıyor?', en: 'Who is looking at whom?' },
      hint: this.ctx.tracker.state === 'running'
        ? { tr: 'Başınızı oynatın: bakışlar sizi izliyor. Aynaya bakın.', en: 'Move your head: their gaze follows you. Look at the mirror.' }
        : { tr: 'Fareyi oynatın: bakışlar sizi izliyor. Aynada kim var?', en: 'Move the mouse: their gaze follows you. Who is in the mirror?' },
      buttons: this.ctx.tracker.state === 'running' ? [] : [{ id: 'camera', label: { tr: 'Kamerayı aç: aynada siz olun', en: 'Turn the camera on: be in the mirror' } }],
    };
  }

  enter() {
    super.enter();
    const m = this.meaning;
    this.eyes = Object.entries(m.eyes ?? {}).map(([id, [u, v]]) => {
      const p = this.ctx.director.worldAt(this.art, u, v, id);
      const l = this.line(0xf2c46d, 2.4, true);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, depthTest: false, toneMapped: false }));
      this.materials.push(dot.material);
      dot.position.copy(p); dot.renderOrder = 51;
      this.group.add(dot);
      return { id, p, l, dot };
    });
    // the mirror: a quad on the back wall exactly over the painted mirror
    const [u0, v0, u1, v1] = m.mirror;
    const d = this.ctx.director;
    const a = d.worldAt(this.art, u0, v0, 'back'), b = d.worldAt(this.art, u1, v0, 'back');
    const c = d.worldAt(this.art, u1, v1, 'back'), e = d.worldAt(this.art, u0, v1, 'back');
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, e].flatMap((q) => [q.x, q.y, q.z]), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([1, 1, 0, 1, 0, 0, 1, 0], 2)); // mirrored left-right
    g.setIndex([0, 3, 1, 1, 3, 2]);
    this.mirrorUniforms = { uVideo: { value: null }, uHas: { value: 0 }, uK: { value: 0 }, uTime: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.mirrorUniforms, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // the visitor's face as an old, warm, slightly blurred mirror image; a pulsing rim otherwise
      fragmentShader: `uniform sampler2D uVideo; uniform float uHas, uK, uTime; varying vec2 vUv;
        void main() {
          vec2 q = vUv - 0.5;
          float rim = smoothstep(0.40, 0.5, max(abs(q.x), abs(q.y)));
          vec3 col = vec3(0.0); float a = 0.0;
          if (uHas > 0.5) {
            vec2 uv = vec2(0.5) + q * vec2(0.82, 1.0);        // centre crop of the 4:3 camera
            vec3 v = vec3(0.0);
            for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) v += texture2D(uVideo, uv + vec2(float(i), float(j)) * 0.004).rgb;
            v /= 9.0;
            float l = dot(v, vec3(0.299, 0.587, 0.114));
            col = mix(vec3(l), v, 0.35) * vec3(1.05, 0.86, 0.62) * 0.9;   // aged, warm silvering
            a = 0.92 * (1.0 - smoothstep(0.38, 0.5, length(q * vec2(1.0, 0.8))));
          }
          float pulse = 0.5 + 0.5 * sin(uTime * 3.0);
          col += vec3(1.0, 0.8, 0.45) * rim * (0.5 + 0.5 * pulse);
          a = max(a, rim * (0.35 + 0.4 * pulse));
          gl_FragColor = vec4(col, a * uK);
        }`,
    });
    this.materials.push(mat);
    this.mirror = new THREE.Mesh(g, mat);
    this.mirror.renderOrder = 52;
    this.mirror.frustumCulled = false;
    this.group.add(this.mirror);
    this.videoTex = null;
  }

  onButton(id) {
    if (id === 'camera') this.ctx.startCamera();
  }

  update(dt) {
    super.update(dt);
    const cam = this.ctx.camera;
    // where "you" are: just below and in front of the eye, so the lines stay visible
    const you = new THREE.Vector3(0, -0.28, -0.55).applyMatrix4(cam.matrixWorld);
    const flow = this.t * 0.25;
    for (const e of this.eyes) {
      this.setLine(e.l, e.p, you);
      e.l.material.opacity = 0.85 * this.k;
      e.l.material.dashOffset = -flow;
      e.dot.material.opacity = this.k;
    }
    const video = this.ctx.tracker.video;
    if (video && video.readyState >= 2) {
      if (!this.videoTex || this.videoTex.image !== video) {
        this.videoTex?.dispose();
        this.videoTex = new THREE.VideoTexture(video);
        this.videoTex.colorSpace = THREE.SRGBColorSpace;
        this.ctx.ui.show(this.spec(), (id) => this.onButton(id));
        this.ctx.ui.reveal({ tr: 'Aynada IV. Felipe ile Kraliçe Mariana görünür: onların durduğu yerde şimdi siz varsınız.', en: 'The mirror shows Philip IV and Queen Mariana: you now stand where they stood.' });
      }
      this.mirrorUniforms.uVideo.value = this.videoTex;
      this.mirrorUniforms.uHas.value = 1;
    } else if (this.t > 6 && !this._revealed) {
      this._revealed = true;
      this.ctx.ui.reveal({ tr: 'Aynada IV. Felipe ile Kraliçe Mariana görünür: siz onların yerindesiniz.', en: 'The mirror shows Philip IV and Queen Mariana: you are standing in their place.' });
    }
    this.mirrorUniforms.uK.value = this.k;
    this.mirrorUniforms.uTime.value = this.t;
  }

  exit() { super.exit(); this.videoTex?.dispose(); this.videoTex = null; }
}

// --- 3rd of May: hold the lantern --------------------------------------------------
class Lantern extends Experience {
  spec() {
    return {
      title: { tr: 'Feneri siz tutun', en: 'You hold the lantern' },
      hint: { tr: 'Fareyle ışığı gezdirin. Askerlerin yüzünü bulabilir misiniz?', en: 'Move the light with the mouse. Can you find a soldier\'s face?' },
    };
  }

  enter() {
    super.enter();
    const m = this.meaning, d = this.ctx.director;
    this.target = d.worldAt(this.art, m.target[0], m.target[1], 'mid');
    const rifles = this.art.manifest?.meaning?.lines?.rifles ?? [];
    // each Hough segment = a barrel; its left end is the muzzle (squad = front layer)
    this.rifles = rifles.map(({ seg }) => {
      const [x1, y1, x2, y2] = seg;
      const [mu, mv] = x1 < x2 ? [x1, y1] : [x2, y2];
      const [bu, bv] = x1 < x2 ? [x2, y2] : [x1, y1];
      const l = this.line(0xff5a3a, 2.2, false);
      return { muzzle: d.worldAt(this.art, mu, mv, 'front'), butt: d.worldAt(this.art, bu, bv, 'front'), l };
    });
    this.squad = [0.80, 0.55];   // centre of the squad's backs (image)
    this.seenSquad = 0; this.seenVictim = 0;
  }

  update(dt) {
    super.update(dt);
    const u = this.ctx.post.uniforms, d = this.ctx.director;
    u.uDarkness.value = 0.86 * this.k;
    const p = this.pointerUv();
    u.uTorch.value.set(p.x, p.y, 0.24, 1);
    // the painting's own lantern stays lit (found by CV: manifest.light)
    const L = this.art.manifest?.light;
    if (L) {
      const s = d.toScreen(d.worldAt(this.art, L.x, L.y, 'mid'));
      u.uSpot.value.set(s.x, s.y, 0.2, 0.9);
    }
    // rifle lines grow from the muzzles toward the man in white
    const grow = smooth(1.5, 4.5, this.t);
    for (const r of this.rifles) {
      const end = r.muzzle.clone().lerp(this.target, grow);
      this.setLine(r.l, r.butt, end);
      r.l.material.opacity = 0.75 * this.k;
    }
    // discoveries: light on the squad (no faces), light on the man in white
    const sq = d.toScreen(d.worldAt(this.art, this.squad[0], this.squad[1], 'front'));
    const vi = d.toScreen(this.target);
    const asp = window.innerWidth / window.innerHeight;
    const near = (s) => Math.hypot((s.x - p.x) * asp, s.y - p.y) < 0.2;
    if (near(sq)) this.seenSquad += dt;
    if (near(vi)) this.seenVictim += dt;
    if (!this._r1 && this.seenSquad > 1.2) {
      this._r1 = true;
      this.ctx.ui.reveal({ tr: 'Goya askerlere yüz vermez: sırtları dönük, tüfekleri tek bir makine gibi.', en: 'Goya gives the soldiers no faces: backs turned, rifles like a single machine.' });
    } else if (!this._r2 && this.seenVictim > 1.2 && this._r1) {
      this._r2 = true;
      this.ctx.ui.reveal({ tr: 'Bütün namlular ona döner; ışık yalnızca kurbanların yüzündedir.', en: 'Every barrel turns to him; the light falls only on the victims\' faces.' });
    }
  }
}

// --- Breda: order and disorder, and the key ------------------------------------------
class Order extends Experience {
  spec() {
    return {
      title: { tr: 'Düzen ve yenilgi', en: 'Order and defeat' },
      hint: { tr: 'Çizgileri CV buldu (HoughLinesP). Bir mod seçin ya da resme tıklayın.', en: 'The lines were found by CV (HoughLinesP). Pick a mode or click the painting.' },
      buttons: [
        { id: 'lances', label: { tr: 'Mızraklar', en: 'Lances' } },
        { id: 'key', label: { tr: 'Anahtar', en: 'The key' } },
      ],
      chart: true,
    };
  }

  enter() {
    super.enter();
    const L = this.art.manifest?.meaning?.lines ?? {};
    const d = this.ctx.director;
    const mk = (list, color, where, width) => list.map(({ seg }) => {
      const l = this.line(color, width);
      this.setLine(l, d.worldAt(this.art, seg[0], seg[1], where), d.worldAt(this.art, seg[2], seg[3], where));
      return l;
    });
    // the lances stand in the background plate; the Dutch pikes rise above the front group
    this.spanish = mk(L.spanish ?? [], 0xffd98a, 'background', 4);
    this.dutch = mk(L.dutch ?? [], 0xff4a2a, 'front', 5);
    this.mode = 'lances';
    this.modeT = 0;
    this.ctx.ui.setActive('lances');
    this.drawChart();
  }

  onButton(id) { this.mode = id; this.modeT = 0; this.ctx.ui.setActive(id); this._shown = null; }

  onClick(uv) {
    const d = this.ctx.director;
    const key = d.toScreen(d.worldAt(this.art, this.meaning.key[0], this.meaning.key[1], 'mid'));
    this.onButton(Math.hypot(uv.x - key.x, uv.y - key.y) < 0.18 ? 'key' : 'lances');
  }

  drawChart() {
    const c = this.ctx.ui.chart, g = c.getContext('2d');
    const L = this.art.manifest?.meaning?.lines ?? {}, S = this.art.manifest?.meaning?.stats ?? {};
    g.clearRect(0, 0, c.width, c.height);
    // tilt-from-vertical histograms, 0..30° in 3° bins
    const bins = (list) => { const b = new Array(10).fill(0); for (const o of list) b[Math.min(9, Math.floor((90 - Math.abs(o.angle)) / 3))]++; return b; };
    const sets = [['spanish', '#f2c46d', { tr: 'İspanyol', en: 'Spanish' }], ['dutch', '#ff5a3a', { tr: 'Hollanda', en: 'Dutch' }]];
    const lang = getLang() === 'en' ? 'en' : null;
    sets.forEach(([k, color, name], r) => {
      const b = bins(L[k] ?? []), max = Math.max(1, ...b);
      const y0 = 12 + r * 54;
      g.fillStyle = '#d8ccb8'; g.font = '11px sans-serif';
      const st = S[k] ?? { count: 0, meanTilt: 0 };
      g.fillText(`${(lang ? name.en : name.tr)}: ${st.count} · ${String(st.meanTilt).replace('.', lang ? '.' : ',')}°`, 4, y0 + 10);
      b.forEach((n, i) => { const h = (n / max) * 36; g.fillStyle = color; g.fillRect(150 + i * 20, y0 + 40 - h, 16, h); });
    });
    g.fillStyle = '#8d8172'; g.fillText('0°', 150, 118); g.fillText('30° ↦ eğim / tilt', 270, 118);
  }

  update(dt) {
    super.update(dt);
    this.modeT += dt;
    const u = this.ctx.post.uniforms, d = this.ctx.director;
    const lances = this.mode === 'lances';
    const grow = smooth(0.2, 2.2, this.modeT);
    for (const l of this.spanish) l.material.opacity = (lances ? 0.85 * grow : 0) * this.k;
    for (const l of this.dutch) l.material.opacity = (lances ? 0.95 * grow : 0) * this.k;
    if (lances) {
      u.uDarkness.value = 0.55 * this.k; u.uSpot.value.w = 0; u.uTorch.value.w = 0;
      if (this._shown !== 'lances' && this.modeT > 2.5) {
        this._shown = 'lances';
        const S = this.art.manifest?.meaning?.stats ?? {};
        const sp = S.spanish ?? {}, du = S.dutch ?? {};
        this.ctx.ui.reveal({
          tr: `Galip ordu: ${sp.count} dimdik mızrak. Yenilen: ${du.count} dağınık mızrak, ortalama ${String(du.meanTilt).replace('.', ',')}° eğik.`,
          en: `The victors: ${sp.count} upright lances. The defeated: ${du.count} scattered pikes, tilted ${du.meanTilt}° on average.`,
        });
      }
    } else {
      u.uDarkness.value = 0.82 * this.k;
      const s = d.toScreen(d.worldAt(this.art, this.meaning.key[0], this.meaning.key[1], 'mid'));
      const r = 0.14 + 0.02 * Math.sin(this.t * 2.2);
      u.uSpot.value.set(s.x, s.y, r, 1);
      u.uTorch.value.w = 0;
      if (this._shown !== 'key' && this.modeT > 1.5) {
        this._shown = 'key';
        this.ctx.ui.reveal({ tr: 'Spinola, yenilen komutanın diz çökmesine izin vermez; elini omzuna koyar.', en: 'Spinola will not let the defeated commander kneel; he lays a hand on his shoulder.' });
      }
    }
  }
}

// --- Saturn: search the darkness -----------------------------------------------------
class Torch extends Experience {
  spec() {
    return {
      title: { tr: 'Karanlıkta', en: 'In the dark' },
      hint: { tr: 'Meşaleyi fareyle gezdirin…', en: 'Move the torch with the mouse…' },
    };
  }

  enter() { super.enter(); this.found = 0; this.radius = 0.11; }

  update(dt) {
    super.update(dt);
    const u = this.ctx.post.uniforms, d = this.ctx.director;
    const p = this.pointerUv();
    const face = d.toScreen(d.worldAt(this.art, this.meaning.face[0], this.meaning.face[1], 'mid'));
    const asp = window.innerWidth / window.innerHeight;
    const dist = Math.hypot((face.x - p.x) * asp, face.y - p.y);
    if (dist < this.radius * 0.8) this.found += dt;
    const shock = smooth(0, 0.6, this.found);
    // once the face is found, the torch flares and the darkness pulses like a heartbeat
    this.radius = 0.11 + 0.1 * shock;
    const beat = shock * Math.max(0, Math.sin(this.t * 7.5)) ** 8;
    u.uDarkness.value = (0.96 - 0.15 * beat) * this.k;
    u.uTorch.value.set(p.x, p.y, this.radius, 1);
    u.uSpot.value.w = 0;
    u.uVignette.value = Math.max(u.uVignette.value, 0.5 + 0.4 * beat);
    if (shock > 0.9 && !this._r) {
      this._r = true;
      this.ctx.ui.reveal({ tr: 'Goya bu sahneyi, Madrid yakınındaki evinin yemek odası duvarına boyadı.', en: 'Goya painted this scene on the dining-room wall of his house near Madrid.' });
    }
  }
}

const TYPES = { gaze: Gaze, lantern: Lantern, order: Order, torch: Torch };

/** The experience for an artwork (or null if it has none). */
export function createExperience(art, ctx) {
  const T = TYPES[art.motifsDoc?.meaning?.type];
  return T ? new T(art, ctx) : null;
}
