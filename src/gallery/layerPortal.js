// "1656" scene behind the canvas: the background plate (inpainted), the
// middle layer and the foreground layer (GrabCut masks) as planes at
// different depths in their own scene. It is rendered with the SAME camera
// into a render target that the painting shader samples in screen space, so
// the painting behaves like a window into the room Velázquez painted.
import * as THREE from 'three';

// Default depth behind the picture plane (metres) at full separation; each
// artwork can override it in assets/artworks.json (dive.depths).
// Negative = in front of the plane (the foreground figures step out a little).
export const LAYER_DEPTHS = { background: 2.4, mid: 0.8, front: -0.12 };

/**
 * Size of a plane at depth d behind the picture plane so that, seen from an
 * eye at distance D in front of the plane, it projects exactly onto the
 * painting (w × h). Pure function.
 */
export function compensatedSize(w, h, D, d) {
  const s = (D + d) / D;
  return [w * s, h * s];
}

export class LayerPortal {
  /**
   * @param painting   { group, width, height } (the canvas sits at the group origin, facing local +z)
   * @param textures   { background, mid, front } THREE.Texture
   * @param viewDistance distance of the reference (focus) eye from the canvas
   * @param depths     optional per-artwork layer depths (see LAYER_DEPTHS)
   */
  constructor(painting, textures, viewDistance, depths = LAYER_DEPTHS) {
    this.painting = painting;
    this.D = viewDistance;
    this.depths = { ...LAYER_DEPTHS, ...depths };
    this.scene = new THREE.Scene();
    // The layers live in the artwork's local frame: this anchor mirrors the
    // artwork group's world transform, so any wall position/orientation works.
    this.anchor = new THREE.Group();
    this.anchor.matrixAutoUpdate = false;
    this.scene.add(this.anchor);
    this.syncAnchor();
    this.scene.background = new THREE.Color(0x0d0a08);
    this.rt = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType });
    this.rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
    this.layers = {};
    this.separation = 0;

    const order = [['background', 0.18], ['mid', 0], ['front', 0]];
    order.forEach(([key, overscan], i) => {
      const t = textures[key];
      // background: mirrored wrap continues the room plausibly beyond its
      // edges (clamping would smear the border pixels into stripes)
      t.wrapS = t.wrapT = key === 'background' ? THREE.MirroredRepeatWrapping : THREE.ClampToEdgeWrapping;
      const geo = new THREE.PlaneGeometry(1 + 2 * overscan, 1 + 2 * overscan);
      // remap UVs so the overscanned rim samples outside [0,1] (mirrored) and
      // the inner [0,1] region stays aligned with the painting
      const uv = geo.attributes.uv;
      for (let j = 0; j < uv.count; j++) {
        uv.setXY(j, uv.getX(j) * (1 + 2 * overscan) - overscan, uv.getY(j) * (1 + 2 * overscan) - overscan);
      }
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        map: t, transparent: key !== 'background', depthTest: false, depthWrite: false, toneMapped: false,
      }));
      mesh.renderOrder = i;
      mesh.name = `layer-${key}`;
      this.anchor.add(mesh);
      this.layers[key] = mesh;
    });
    this.setSeparation(0);
  }

  /** 0 = all layers on the picture plane, 1 = full depth. */
  setSeparation(s) {
    this.separation = s;
    const { width: w, height: h } = this.painting;
    for (const [key, mesh] of Object.entries(this.layers)) {
      const d = this.depths[key] * s;
      const [sw, sh] = compensatedSize(w, h, this.D, d);
      mesh.scale.set(sw, sh, 1);
      mesh.position.set(0, 0, -d);   // local: behind the canvas = -z
    }
  }

  /** Copy the artwork group's world matrix (call if the artwork moves). */
  syncAnchor() {
    const g = this.painting.group;
    g.updateWorldMatrix(true, false);
    this.anchor.matrix.copy(g.matrixWorld);
    this.anchor.matrixWorldNeedsUpdate = true;
  }

  dispose() {
    this.rt.dispose();
    for (const mesh of Object.values(this.layers)) {
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.dispose();
    }
  }

  setSize(width, height) { this.rt.setSize(width, height); }

  render(renderer, camera) {
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(this.scene, camera);
    renderer.setRenderTarget(prev);
  }
}
