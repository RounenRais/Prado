// The "Tour Into the Picture" room for Las Meninas in three.js: five planes
// (back wall, floor, ceiling, side walls) textured with the rectified,
// hole-filled planes computed offline (src/vision/tipRectify.js), plus one
// billboard per figure standing at the depth of its floor contact point.
// Geometry comes from the same pure function the builder used (tip.js), in
// the artwork's local frame, so from the focus pose it reprojects exactly
// onto the painting.
import * as THREE from 'three';
import { tipGeometry, billboard } from '../vision/tip.js';
import { loadTexture } from '../gallery/textures.js';

function quad(corners, material) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(corners.flat(), 3));
  // texture row 0 = image top: corner 0 (top-left) gets v = 1 (flipY textures)
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
  g.setIndex([0, 3, 1, 1, 3, 2]);
  g.computeBoundingSphere();
  return new THREE.Mesh(g, material);
}

export class TipRoom {
  /** Load tip.json + textures for `art` (stages must be loaded: manifest.tip). */
  static async load(art, renderer, D) {
    const base = art.url('derived/');
    const doc = await (await fetch(base + art.manifest.tip)).json();
    const tex = async (file) => {
      const t = await loadTexture(base + file);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      return t;
    };
    const planes = {}, figs = {};
    await Promise.all([
      ...Object.entries(doc.planes).map(async ([k, p]) => { planes[k] = await tex(p.file); }),
      ...doc.figures.map(async (f) => { figs[f.id] = await tex(f.file); }),
    ]);
    return new TipRoom(art, doc, planes, figs, D);
  }

  constructor(art, doc, planeTex, figTex, D) {
    this.art = art; this.doc = doc; this.D = D;
    const { width: w, height: h } = art;
    const tip = { vp: doc.vp, backWall: doc.backWall, depth: doc.depth, margin: doc.margin };
    this.tip = tip;
    this.geom = tipGeometry(tip, w, h, D);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d0a08);
    this.anchor = new THREE.Group();
    this.anchor.matrixAutoUpdate = false;
    this.scene.add(this.anchor);
    art.group.updateWorldMatrix(true, false);
    this.anchor.matrix.copy(art.group.matrixWorld);
    this.anchor.matrixWorldNeedsUpdate = true;
    this.textures = [...Object.values(planeTex), ...Object.values(figTex)];

    this.planes = {};
    for (const [name, pl] of Object.entries(this.geom.planes)) {
      const mat = new THREE.MeshBasicMaterial({ map: planeTex[name], side: THREE.DoubleSide, toneMapped: false });
      const m = quad(pl.corners3d, mat);
      m.name = `tip-${name}`;
      m.renderOrder = 0;
      this.anchor.add(m);
      this.planes[name] = m;
    }

    // billboards, far to near (transparent, painter's order)
    this.figures = doc.figures.map((f) => ({ f, bb: billboard(this.geom, tip, f.bbox, f.contact, w, h) }))
      .sort((a, b) => b.bb.depth - a.bb.depth)
      .map(({ f, bb }, i) => {
        const mat = new THREE.MeshBasicMaterial({
          map: figTex[f.id], transparent: true, depthWrite: false, depthTest: false, toneMapped: false, side: THREE.DoubleSide,
        });
        const m = quad(bb.corners3d, mat);
        m.name = `tip-fig-${f.id}`;
        m.renderOrder = 10 + i;
        // breathing scales about the floor contact point
        const pivot = new THREE.Vector3(bb.center[0], bb.corners3d[3][1], bb.center[2]);
        m.geometry.translate(-pivot.x, -pivot.y, -pivot.z);
        m.position.copy(pivot);
        this.anchor.add(m);
        return { id: f.id, mesh: m, depth: bb.depth, lambda: bb.lambda, phase: i * 1.7 };
      });
  }

  /** Median figure depth behind the canvas (used for the dive's framing rule). */
  get midDepth() {
    const d = this.figures.map((f) => f.depth).sort((a, b) => a - b);
    return d.length ? d[Math.floor(d.length / 2)] : this.geom.backDepth / 2;
  }

  /** World-space point on the back wall for image coords (u, v) (god-ray origin). */
  backWallPoint(u, v, out = new THREE.Vector3()) {
    const { width: w, height: h } = this.art;
    const lb = this.tip.depth;
    out.set((u - 0.5) * w * lb, (0.5 - v) * h * lb, this.D * (1 - lb));
    return out.applyMatrix4(this.anchor.matrix);
  }

  /**
   * Story focus: the figure `id` stays lit, everything else dims (amt 0..1).
   * id null → nothing is singled out (only a gentle overall dim).
   */
  setFocus(id, amt) {
    const dim = 1 - 0.72 * amt;
    for (const m of Object.values(this.planes)) m.material.color.setScalar(id ? dim : 1 - 0.2 * amt);
    for (const f of this.figures) f.mesh.material.color.setScalar(id === f.id ? 1 + 0.12 * amt : (id ? dim : 1));
  }

  /** Tiny "alive" breathing of the figures (≤ amplitude, different phases). */
  breathe(t, amp) {
    for (const f of this.figures) {
      const s = 1 + amp * Math.sin(t * (0.9 + 0.07 * f.phase) + f.phase);
      f.mesh.scale.set(s, s, 1);
    }
  }

  dispose() {
    this.anchor.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    for (const t of this.textures) t.dispose();
  }
}
