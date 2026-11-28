// A free-standing sculpture on a pedestal: a real 3D scan (photogrammetry,
// public domain / CC0), scaled to its real height. It shares the small
// interface the hall uses for artworks (group, center, normal, width, height,
// yaw, focusPose, title) so lights, the floor plan, teleport and click-to-go
// all work; in focus it is presented by a slow cinematic tour (src/story/sculptureTour.js).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { labelTexture, plasterTextures } from './proceduralTextures.js';
import { wallNormal } from './registry.js';
import { getLang } from '../ui/i18n.js';

const PEDESTAL_H = 0.62;

/** Parse the compact .mesh written by tools/convert-stl.mjs. */
export function parseMesh(buffer) {
  const dv = new DataView(buffer);
  const n = dv.getUint32(0, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, n)));
  const posOff = 4 + n, posBytes = meta.vertexCount * 6;
  const q = new Uint16Array(buffer.slice(posOff, posOff + posBytes));
  const idxOff = posOff + posBytes + ((4 - ((posOff + posBytes) % 4)) % 4);
  const idx = new Uint32Array(buffer.slice(idxOff, idxOff + meta.indexCount * 4));
  const pos = new Float32Array(meta.vertexCount * 3);
  for (let i = 0; i < pos.length; i++) {
    const a = i % 3;
    pos[i] = meta.min[a] + (q[i] / 65535) * (meta.max[a] - meta.min[a]);
  }
  return { pos, idx, meta };
}

let draco = null;
function gltfLoader() {
  const l = new GLTFLoader();
  if (!draco) { draco = new DRACOLoader(); draco.setDecoderPath('/vendor/draco/'); }
  l.setDRACOLoader(draco);
  return l;
}

export class Sculpture {
  constructor(def) {
    this.def = def;
    this.id = def.id;
    this.kind = 'sculpture';
    this.yaw = def.yaw ?? 0;
    this.stagesState = 'none';
    this.lastUsed = 0;
  }

  url(file) { return `/assets/sculptures/${this.id}/${file}`; }
  title(lang = getLang()) { return this.def.title[lang] ?? this.def.title.en; }

  async load() {
    const d = this.def;
    let obj;
    if (d.file.endsWith('.mesh')) {
      const { pos, idx, meta } = parseMesh(await (await fetch(this.url(d.file))).arrayBuffer());
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      g.computeVertexNormals();
      // the scan's up axis becomes +y
      if (meta.up === 2) g.rotateX(-Math.PI / 2);
      if (meta.up === 0) g.rotateZ(Math.PI / 2);
      // plaster: warm white, matt
      obj = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xe9e2d6, roughness: 0.82, metalness: 0 }));
    } else {
      const gltf = await gltfLoader().loadAsync(this.url(d.file));
      obj = gltf.scene;
      obj.traverse((o) => { if (o.isMesh && o.material) { o.material.envMapIntensity = 0.4; } });
    }
    if (d.rotate_deg) obj.rotation.y = THREE.MathUtils.degToRad(d.rotate_deg);
    // real height, standing on y = 0, centred on its footprint
    const box = new THREE.Box3().setFromObject(obj);
    const s = d.height_cm / 100 / (box.max.y - box.min.y);
    obj.scale.setScalar(s);
    obj.updateMatrixWorld(true);
    box.setFromObject(obj);
    const c = box.getCenter(new THREE.Vector3());
    obj.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.statue = obj;
    this.size = box.getSize(new THREE.Vector3());
  }

  build(scene) {
    const g = new THREE.Group();
    g.name = `sculpture-${this.id}`;
    g.position.fromArray(this.def.position);
    g.rotation.y = this.yaw;
    // pedestal: dark stone block with a lighter cap
    const fw = Math.max(this.size.x, this.size.z) * 1.15 + 0.2;
    const ped = new THREE.Mesh(new THREE.BoxGeometry(fw, PEDESTAL_H, fw), new THREE.MeshStandardMaterial({ color: 0x3b3530, roughness: 0.6 }));
    ped.position.y = PEDESTAL_H / 2;
    ped.castShadow = ped.receiveShadow = true;
    g.add(ped);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(fw + 0.06, 0.04, fw + 0.06), new THREE.MeshStandardMaterial({ color: 0x8c847a, roughness: 0.5 }));
    cap.position.y = PEDESTAL_H + 0.02;
    cap.receiveShadow = true;
    g.add(cap);
    this.statue.position.y += PEDESTAL_H + 0.04;
    g.add(this.statue);
    // plaque on the pedestal's front face
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.21), new THREE.MeshStandardMaterial({ map: labelTexture(this.labelLines()), roughness: 0.8 }));
    lab.position.set(0, PEDESTAL_H * 0.55, fw / 2 + 0.002);
    lab.name = 'label';
    g.add(lab);
    scene.add(g);
    g.updateMatrixWorld(true);
    this.group = g;
    this.width = this.size.x;
    this.height = this.size.y;
    this.baseY = PEDESTAL_H + 0.04;
    this.center = new THREE.Vector3(0, this.baseY + this.height / 2, 0).applyMatrix4(g.matrixWorld);
    const n = wallNormal(this.yaw);
    this.normal = new THREE.Vector3(n.x, 0, n.z);
    this.canvasMesh = this.statue;   // what a click on it hits
    // gallery spotlights aim at the middle of the figure, not at the floor
    this.lightTarget = new THREE.Object3D();
    this.lightTarget.position.set(0, this.baseY + this.height * 0.55, 0);
    g.add(this.lightTarget);
    this.def.title.tr ??= this.def.title.en;
    if (this.def.tour?.some((b) => b.block)) this._buildBlock();
  }

  labelLines() {
    const d = this.def;
    return [
      { text: d.artist, font: '700 46px Archivo, Arial, sans-serif', gap: 74 },
      { text: d.title.orig ?? d.title.en, font: '500 66px Archivo, Arial, sans-serif', gap: 60 },
      { text: `${d.date} · ${d.medium.en}`, font: '400 34px Archivo, Arial, sans-serif', gap: 52 },
      { text: d.collection, font: '400 30px Archivo, Arial, sans-serif', color: '#6b5f55' },
    ];
  }

  /** Camera pose in front of the statue framing it whole. */
  focusPose(fovDeg) {
    const h = this.height * 1.25;
    const dist = h / 2 / Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2) + 0.4;
    const pos = this.center.clone().addScaledVector(this.normal, dist);
    return { distance: dist, position: pos, yaw: this.yaw, pitch: 0 };
  }

  /**
   * The block of marble the figure is cut from: a plain box around the scan's
   * bounds (nothing figure-shaped is invented). A vertical cut plane moves
   * from the front of the block to its back: in front of it the statue, behind
   * it the stone — Vasari's image of a model lifted out of draining water.
   * The statue's material always carries the clip plane (parked in front of
   * everything) so showing the block never recompiles a shader.
   */
  _buildBlock() {
    // bounds in the group's own frame (local z = the direction the statue faces)
    const inv = this.group.matrixWorld.clone().invert(), b = new THREE.Box3();
    this.statue.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.computeBoundingBox();
      b.union(o.geometry.boundingBox.clone().applyMatrix4(inv.clone().multiply(o.matrixWorld)));
    });
    b.expandByScalar(0.06);
    b.min.y = this.baseY + 0.005;
    this.blockBox = b;
    const st = plasterTextures([188, 186, 182], 512, [1, 2]);   // a greyer, unworked marble than the cast
    const stone = (opts) => new THREE.MeshStandardMaterial({ map: st.map, bumpMap: st.bump, bumpScale: 0.4, roughness: 0.8, transparent: true, opacity: 0, depthWrite: false, ...opts });
    this.statueClip = new THREE.Plane(new THREE.Vector3(0, 0, 1), 1e3);
    this.blockClip = new THREE.Plane(new THREE.Vector3(0, 0, -1), 1e3);
    this.statue.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) { m.clippingPlanes = [this.statueClip]; m.clipShadows = true; } });
    const size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    this.block = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), stone({ clippingPlanes: [this.blockClip], clipShadows: true }));
    this.block.position.copy(c);
    // the fresh-cut face, riding on the plane
    this.cutFace = new THREE.Mesh(new THREE.PlaneGeometry(size.x, size.y), stone({ color: 0xfff8ec, emissive: 0x2a2418, roughness: 0.5, side: THREE.DoubleSide }));
    this.cutFace.position.set(c.x, c.y, b.max.z);
    for (const m of [this.block, this.cutFace]) { m.visible = false; m.renderOrder = 5; this.group.add(m); }
  }

  /**
   * amt: opacity of the stone (0 = no block); cut: 0 = the cut is at the block's
   * front (all stone), 1 = at its back (the whole statue is free).
   */
  setBlock(amt, cut) {
    if (!this.block) return;
    const b = this.blockBox, z = THREE.MathUtils.lerp(b.max.z, b.min.z, cut);
    const show = amt > 0.003;
    this.block.visible = this.cutFace.visible = show && cut < 0.999;
    this.block.material.opacity = Math.min(1, amt * 1.05);
    this.block.material.depthWrite = this.cutFace.material.depthWrite = amt > 0.98;
    this.block.material.transparent = this.cutFace.material.transparent = amt <= 0.98;
    this.cutFace.material.opacity = this.block.material.opacity;
    this.block.castShadow = amt > 0.5;
    this.cutFace.position.z = z;
    // world-space planes: statue keeps local z >= cut, the block keeps z <= cut
    const m = this.group.matrixWorld;
    if (show) {
      this.statueClip.set(new THREE.Vector3(0, 0, 1), -z).applyMatrix4(m);
      this.blockClip.set(new THREE.Vector3(0, 0, -1), z).applyMatrix4(m);
    } else {
      this.statueClip.set(new THREE.Vector3(0, 0, 1), 1e3);   // park: clips nothing
    }
  }

  activate() { this.active = true; this.lastUsed = performance.now(); }
  deactivate() { this.active = false; }
  disposeStages() {}
}
