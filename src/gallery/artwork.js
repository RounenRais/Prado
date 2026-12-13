// One wall-mounted artwork: canvas mesh, gilded frame, wall plaque, its own
// 1656-style LayerPortal, lazily loaded stage textures, motifs and the
// time-travel material. Everything is in the artwork's LOCAL frame (canvas at
// the group origin, facing local +z), so any wall position/yaw works.
//
// Lifecycle:  build(scene)        → plain lit canvas with the painting ("today")
//             loadStages(cv, …)   → stage images, motifs, portal, time material
//             activate()/deactivate() → swap time material ↔ plain material
//             disposeStages()     → free GPU memory again (LRU in the manager)
import * as THREE from 'three';
import { gildingBump, labelTexture } from './proceduralTextures.js';
import { loadTexture, makeTexture } from './textures.js';
import { artworkUrl, wallNormal, focusDistance } from './registry.js';
import { LayerPortal } from './layerPortal.js';
import { MotifHighlight } from './motifHighlight.js';
import { loadStageAssets } from '../vision/stageAssets.js';
import { motifContours, labelLookup } from '../vision/motifs.js';
import { createPaintingMaterial } from '../timeline/paintingShader.js';
import { getLang } from '../ui/i18n.js';
import { TipRoom } from '../dive/tipRoom.js';

export class Artwork {
  /** @param def entry of assets/artworks.json */
  constructor(def) {
    this.def = def;
    this.id = def.id;
    this.yaw = def.wall.yaw ?? 0;
    this.stagesState = 'none';   // 'none' | 'loading' | 'ready'
    this.active = false;
    this.lastUsed = 0;
  }

  url(file) { return artworkUrl(this.id, file); }

  /** Localised display title (tr/en). */
  title(lang = getLang()) { return this.def.title[lang] ?? this.def.title.en; }

  /** Load the reproduction as a texture (sRGB, anisotropic). */
  async loadImage(renderer) {
    const tex = await loadTexture(this.url('painting.jpg'));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    this.texture = tex;
    return tex;
  }

  /** Build the group (canvas + stretcher + frame + plaque) and add it to `scene`. */
  build(scene) {
    const group = new THREE.Group();
    group.name = `artwork-${this.id}`;
    group.position.fromArray(this.def.wall.position);
    group.rotation.y = this.yaw;

    // Height = real height; width follows the image's own aspect ratio so the
    // picture is never stretched (the reported ratio can be checked in tests).
    const img = this.texture.image;
    const h = this.def.size_cm.h / 100, w = h * (img.width / img.height);
    this.width = w; this.height = h;

    this.plainMaterial = new THREE.MeshStandardMaterial({ map: this.texture, roughness: 0.9, metalness: 0, envMapIntensity: 0 });
    const canvasMesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.plainMaterial);
    canvasMesh.name = 'paintingCanvas';
    canvasMesh.receiveShadow = true;
    canvasMesh.userData.artwork = this;
    group.add(canvasMesh);

    // Stretcher depth behind the canvas (visible from oblique angles).
    const back = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05),
      new THREE.MeshStandardMaterial({ color: 0x1b1410, roughness: 0.9 }));
    back.position.z = -0.026;
    group.add(back);
    group.add(buildFrame(w, h));

    const label = buildLabel(this.def);
    label.position.set(w / 2 + 0.75, 1.45 - this.def.wall.position[1], 0);
    group.add(label);

    scene.add(group);
    group.updateMatrixWorld(true);
    this.group = group;
    this.canvasMesh = canvasMesh;
    this.center = group.getWorldPosition(new THREE.Vector3());
    const n = wallNormal(this.yaw);
    this.normal = new THREE.Vector3(n.x, n.y, n.z);
    return group;
  }

  /** Camera pose that frames the whole frame, straight in front of the canvas. */
  focusPose(fovDeg) {
    const dist = focusDistance(this.height, fovDeg);
    return {
      distance: dist,
      position: this.center.clone().addScaledVector(this.normal, dist),
      yaw: this.yaw, pitch: 0,
    };
  }

  /**
   * Load the stage images (live CLAHE/restore + precomputed derived files),
   * motifs, contours and build the portal + time material. Idempotent.
   */
  async loadStages({ cv, renderer, weave, viewDistance, onProgress = () => {} }) {
    if (this.stagesState === 'ready') return;
    if (this._loading) return this._loading;
    this.stagesState = 'loading';
    this._loading = (async () => {
      const { stages, manifest } = await loadStageAssets(cv, this.texture.image, onProgress, this.url('derived/'));
      const motifsDoc = await (await fetch(this.url('motifs.json'))).json();
      this.stages = stages;
      this.manifest = manifest;
      this.motifs = motifsDoc.motifs;
      this.motifsDoc = motifsDoc;
      this.contours = motifContours(cv, stages.labels.image, this.motifs.length);
      this.lookup = labelLookup(stages.labels.image);

      const T = (key, kind) => makeTexture(stages[key].image, renderer, kind);
      this.portal = new LayerPortal(this, {
        background: T('background'), mid: T('mid'), front: T('front'),
      }, viewDistance, this.def.dive?.depths, stages.depth ? {
        texture: T('depth', 'data'), medians: manifest.depth?.medians, amp: manifest.depth?.amp ?? 1,
      } : null);
      const { material, uniforms } = createPaintingMaterial({
        today: T('today'), restore: T('restore'),
        k64: T('kmeans64'), k16: T('kmeans16'), k8: T('kmeans8'), k4: T('kmeans4'),
        strokes: T('strokes', 'data'), labels: T('labels', 'labels'), weave,
        saliency: stages.saliency ? T('saliency', 'data') : null,
        aspect: this.width / this.height,
      }, this.portal.rt.texture);
      this.timeMaterial = material;
      this.uniforms = uniforms;
      uniforms.uTexel.value.set(1 / stages.today.image.width, 1 / stages.today.image.height);
      this.portal.focus.labels.value = uniforms.uHighlight.value;   // story focus uses the label map
      this.highlight = new MotifHighlight(this, this.contours);
      // Tour-Into-the-Picture room for the dive (Las Meninas)
      if (this.def.dive?.mode === 'tip' && manifest.tip) this.tipRoom = await TipRoom.load(this, renderer, viewDistance);
      this.stagesState = 'ready';
      this._loading = null;
      if (this.active) this.canvasMesh.material = this.timeMaterial;
    })();
    return this._loading;
  }

  /** Use the time-travel material (only the focused artwork does). */
  activate() {
    this.active = true;
    this.lastUsed = performance.now();
    if (this.stagesState === 'ready') this.canvasMesh.material = this.timeMaterial;
  }

  deactivate() {
    this.active = false;
    this.canvasMesh.material = this.plainMaterial;
    this.highlight?.show(-1);
  }

  /** Free stage textures, portal and time material (keeps the plain canvas). */
  disposeStages() {
    if (this.stagesState !== 'ready') return;
    this.deactivate();
    const seen = new Set();
    for (const u of Object.values(this.uniforms)) {
      const v = u.value;
      if (v?.isTexture && v !== this.uniforms.uWeave.value && !seen.has(v)) { seen.add(v); v.dispose(); }
    }
    this.timeMaterial.dispose();
    this.portal.dispose();
    this.highlight.dispose();
    this.tipRoom?.dispose();
    this.stages = this.timeMaterial = this.uniforms = this.portal = this.highlight = this.tipRoom = null;
    this.stagesState = 'none';
  }
}

/**
 * A Spanish 17th-century style frame, as many in the Prado: a wide
 * ebonised (black-stained) moulding between two narrow gilt fillets — the
 * sight edge next to the canvas and the outer lip. Each part is a
 * rectangle with a rectangular hole, extruded with a rounded bevel.
 */
function buildFrame(w, h) {
  // moulding width scales down for small pictures (Saturn) and caps at 20 cm
  const B = Math.min(0.2, 0.11 * Math.min(w, h) + 0.07);
  const frame = new THREE.Group();
  const bump = gildingBump();
  // worn water gilding: warm, not brassy, and rubbed (rough) rather than mirror-like
  const gold = new THREE.MeshStandardMaterial({
    color: 0x8a6b3a, metalness: 0.8, roughness: 0.48, bumpMap: bump, bumpScale: 0.05,
  });
  const slipGold = gold;
  // ebonised pear wood: near-black, a soft waxed sheen
  const ebony = new THREE.MeshStandardMaterial({
    color: 0x1a1511, metalness: 0, roughness: 0.38, bumpMap: bump, bumpScale: 0.015,
  });

  const ring = (iw, ih, border, depth, bevel, mat) => {
    const ow = iw + 2 * border, oh = ih + 2 * border;
    const shape = new THREE.Shape();
    shape.moveTo(-ow / 2, -oh / 2); shape.lineTo(ow / 2, -oh / 2);
    shape.lineTo(ow / 2, oh / 2); shape.lineTo(-ow / 2, oh / 2); shape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-iw / 2, -ih / 2); hole.lineTo(-iw / 2, ih / 2);
    hole.lineTo(iw / 2, ih / 2); hole.lineTo(iw / 2, -ih / 2); hole.closePath();
    shape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel,
      bevelSegments: 4, curveSegments: 4,
    });
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  };

  const slip = ring(w - 0.004, h - 0.004, 0.035, 0.02, 0.006, slipGold);
  slip.position.z = -0.01;
  frame.add(slip);
  const outer = ring(w + 0.07, h + 0.07, B, 0.07, 0.025, ebony);
  outer.position.z = -0.03;
  frame.add(outer);
  const lip = ring(w + 0.07 + 2 * B, h + 0.07 + 2 * B, 0.035, 0.035, 0.012, gold);
  lip.position.z = -0.03;
  frame.add(lip);
  frame.name = 'frame';
  return frame;
}

/** Format centimetres the Spanish way (decimal comma), as on Prado labels. */
export const cm = (v) => String(v).replace('.', ',');

/** Wall plaque text lines from the registry entry (Spanish, like the Prado's labels). */
export function labelLines(def) {
  const lines = [
    { text: `${def.artist} (${def.artist_life})`, font: '700 54px Archivo, Arial, sans-serif', gap: 80 },
    { text: def.title.es, font: '500 76px Archivo, Arial, sans-serif', gap: 64 },
  ];
  if (def.subtitle?.es) lines.push({ text: def.subtitle.es, font: '400 40px Archivo, Arial, sans-serif', gap: 70 });
  lines.push(
    { text: `${def.date} · ${def.medium.es} · ${cm(def.size_cm.h)} × ${cm(def.size_cm.w)} cm`, font: '400 36px Archivo, Arial, sans-serif', gap: 56 },
    { text: `Museo Nacional del Prado, ${def.inventory}`, font: '400 32px Archivo, Arial, sans-serif', color: '#6b5f55' },
  );
  return lines;
}

function buildLabel(def) {
  const tex = labelTexture(labelLines(def));
  const plaque = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.21, 0.01),
    [null, null, null, null, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }), null]
      .map((m) => m || new THREE.MeshStandardMaterial({ color: 0xd8d0c0 })),
  );
  plaque.name = 'label';
  return plaque;
}

/**
 * Put every wall plaque where it can be read. The default spot (0.75 m right of the canvas) lands on the NEXT painting
 * on a crowded wall, so for each painting we measure the free wall to its right and left (frame to frame, same wall):
 *   - room on the right  -> default spot, or the middle of the gap if that is tighter;
 *   - else room on the left -> middle of that gap;
 *   - else below the frame, right-aligned (never lower than the baseboard).
 * Call once after all paintings are built.
 */
export function layoutLabels(paintings) {
  const PLAQUE_W = 0.42, MARGIN = 0.1;
  const frameOf = (a) => a.width / 2 + Math.min(0.2, 0.11 * Math.min(a.width, a.height) + 0.07) + 0.105;   // outer frame half-width (see buildFrame)
  const axis = (a) => ({ x: Math.cos(a.yaw), z: -Math.sin(a.yaw) });
  const placed = [];
  for (const a of paintings) {
    const label = a.group.getObjectByName('label');
    if (!label) continue;
    const ax = axis(a), n = a.normal;
    const u = (b) => b.center.x * ax.x + b.center.z * ax.z;            // position along the wall
    const d = (b) => b.center.x * n.x + b.center.z * n.z;              // distance of its wall plane
    const mates = paintings.filter((b) => b !== a && Math.abs(Math.cos(b.yaw - a.yaw) - 1) < 1e-3 && Math.abs(d(b) - d(a)) < 0.3);
    const need = PLAQUE_W + 2 * MARGIN;
    let gapR = Infinity, gapL = Infinity;
    for (const b of mates) {
      const du = u(b) - u(a);
      if (du > 0) gapR = Math.min(gapR, du - frameOf(b) - frameOf(a));
      else gapL = Math.min(gapL, -du - frameOf(b) - frameOf(a));
    }
    const edge = frameOf(a), cy = a.def.wall.position[1], yMid = 1.45 - cy;
    if (gapR >= need) label.position.set(Math.min(a.width / 2 + 0.75, edge + Math.min(gapR / 2, 0.55)), yMid, 0);
    else if (gapL >= need) label.position.set(-(edge + Math.min(gapL / 2, 0.55)), yMid, 0);   // open wall on that side: do not run off to infinity
    else label.position.set(a.width / 2 - 0.75, Math.max(0.5, cy - a.height / 2 - 0.62) - cy, 0.02);
    placed.push({ id: a.id, gapR: +gapR.toFixed(2), gapL: +gapL.toFixed(2), x: +label.position.x.toFixed(2), y: +(label.position.y + cy).toFixed(2) });
    a.group.updateMatrixWorld(true);
  }
  return placed;
}
