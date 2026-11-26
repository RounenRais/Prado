// "1656" scene behind the canvas: the background plate (inpainted), the
// middle layer and the foreground layer (GrabCut masks) as planes at
// different depths in their own scene. It is rendered with the SAME camera
// into a render target that the painting shader samples in screen space, so
// the painting behaves like a window into the room Velázquez painted.
import * as THREE from 'three';

// Depth behind the picture plane (metres) at full separation.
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
   * @param painting   { group, width, height, center: Vector3 }
   * @param textures   { background, mid, front } THREE.Texture
   * @param viewDistance distance of the reference (focus) eye from the canvas
   */
  constructor(painting, textures, viewDistance) {
    this.painting = painting;
    this.D = viewDistance;
    this.scene = new THREE.Scene();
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
      this.scene.add(mesh);
      this.layers[key] = mesh;
    });
    this.setSeparation(0);
  }

  /** 0 = all layers on the picture plane, 1 = full depth. */
  setSeparation(s) {
    this.separation = s;
    const { width: w, height: h, center: c } = this.painting;
    for (const [key, mesh] of Object.entries(this.layers)) {
      const d = LAYER_DEPTHS[key] * s;
      const [sw, sh] = compensatedSize(w, h, this.D, d);
      mesh.scale.set(sw, sh, 1);
      mesh.position.set(c.x, c.y, c.z - d);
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
