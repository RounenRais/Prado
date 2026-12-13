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
 * Alpha map that fades a figure layer out over the last few % of the image
 * border: figures cut by the picture's edge dissolve instead of ending in a
 * hard line when the camera dives in and sees past the edge.
 */
function borderFeather(size = 256, edge = 0.035) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const f = (u) => Math.min(1, Math.min(u, 1 - u) / edge);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const a = Math.round(255 * f((x + 0.5) / size) * f((y + 0.5) / size));
    const i = 4 * (y * size + x);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = a; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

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
  constructor(painting, textures, viewDistance, depths = LAYER_DEPTHS, relief = null) {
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
    // 2.5D relief: a classical depth map (src/vision/depthPrior.js) displaces every layer plane along the rays of the
    // reference eye, so the focus view is unchanged and the surface only gains depth once the eye moves.
    this.relief = relief;
    this.reliefAmp = relief ? 1.55 * (relief.amp ?? 1) : 0;     // metres of depth for the full 0..1 range at separation 1
    this.reliefUniforms = {};

    // background: generous mirrored overscan, so diving in never shows its edge
    const order = [['background', 0.45], ['mid', 0], ['front', 0]];
    this.feather = borderFeather();
    // seen through the canvas (time travel) the figures stay intact up to the
    // border; the feathered map is swapped in only for the dive (same shader)
    this.noFeather = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    this.noFeather.needsUpdate = true;
    this.breath = { background: 1, mid: 1, front: 1 };
    this.focus = { labels: { value: null }, id: { value: 0 }, amt: { value: 0 } };
    order.forEach(([key, overscan], i) => {
      const t = textures[key];
      // background: mirrored wrap continues the room plausibly beyond its
      // edges (clamping would smear the border pixels into stripes)
      t.wrapS = t.wrapT = key === 'background' ? THREE.MirroredRepeatWrapping : THREE.ClampToEdgeWrapping;
      const SEG = relief ? 128 : 1;
      const geo = new THREE.PlaneGeometry(1 + 2 * overscan, 1 + 2 * overscan, SEG, SEG);
      // remap UVs so the overscanned rim samples outside [0,1] (mirrored) and
      // the inner [0,1] region stays aligned with the painting
      const uv = geo.attributes.uv;
      for (let j = 0; j < uv.count; j++) {
        uv.setXY(j, uv.getX(j) * (1 + 2 * overscan) - overscan, uv.getY(j) * (1 + 2 * overscan) - overscan);
      }
      const mat = new THREE.MeshBasicMaterial({
        map: t, transparent: key !== 'background', depthTest: false, depthWrite: false, toneMapped: false,
        alphaMap: key === 'background' ? null : this.noFeather,
      });
      // story focus: everything except the focused motif (label map) dims softly
      const ru = relief ? {
        uDepthTex: { value: relief.texture }, uRelD: { value: this.D }, uPlaneD: { value: 0 },
        uRelAmp: { value: 0 }, uMedian: { value: relief.medians?.[key] ?? 0.5 },
      } : null;
      if (ru) { relief.texture.wrapS = relief.texture.wrapT = THREE.MirroredRepeatWrapping; this.reliefUniforms[key] = ru; }
      mat.onBeforeCompile = (sh) => {
        if (ru) {
          Object.assign(sh.uniforms, ru);
          sh.vertexShader = sh.vertexShader
            .replace('void main() {', `uniform sampler2D uDepthTex; uniform float uRelD, uPlaneD, uRelAmp, uMedian;
              void main() {`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
              {
                // object space: x,y span the plane; the mesh sits at z = -d with scale (sw, sh). Displace by delta along
                // the ray from the focus eye E = (0,0,D): scale x,y by t and move z by -delta (the focus image is unchanged)
                vec2 duv = uv - 0.0;
                float dv = texture2D(uDepthTex, duv).r;
                float delta = uRelAmp * (dv - uMedian);
                float t = (uRelD + uPlaneD + delta) / (uRelD + uPlaneD);
                transformed = vec3(position.x * t, position.y * t, -delta);
              }`);
        }
        sh.uniforms.uFocusLabels = this.focus.labels;
        sh.uniforms.uFocusId = this.focus.id;
        sh.uniforms.uFocusAmt = this.focus.amt;
        sh.fragmentShader = sh.fragmentShader
          .replace('void main() {', `uniform sampler2D uFocusLabels; uniform float uFocusId, uFocusAmt;
            float isFocus(vec2 uv) { return abs(floor(texture2D(uFocusLabels, clamp(uv, 0.0, 1.0)).r * 255.0 + 0.5) - uFocusId) < 0.5 ? 1.0 : 0.0; }
            void main() {`)
          .replace('#include <map_fragment>', `#include <map_fragment>
            if (uFocusAmt > 0.001) {
              float o = 0.006;
              float f = (isFocus(vMapUv) * 2.0 + isFocus(vMapUv + vec2(o, 0.0)) + isFocus(vMapUv - vec2(o, 0.0)) + isFocus(vMapUv + vec2(0.0, o)) + isFocus(vMapUv - vec2(0.0, o))) / 6.0;
              diffuseColor.rgb *= mix(1.0, mix(0.28, 1.12, f), uFocusAmt);
            }`);
      };
      mat.customProgramCacheKey = () => (relief ? 'layer-focus-relief-v1' : 'layer-focus-v1');
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = i;
      mesh.name = `layer-${key}`;
      this.anchor.add(mesh);
      this.layers[key] = mesh;
    });
    this.setSeparation(0);
  }

  /** Fade figure layers out at the image border (dive) or not (time travel). */
  setFeather(on) {
    for (const key of ['mid', 'front']) this.layers[key].material.alphaMap = on ? this.feather : this.noFeather;
  }

  /** 0 = all layers on the picture plane, 1 = full depth. */
  setSeparation(s) {
    this.separation = s;
    const d = {};
    for (const key of Object.keys(this.layers)) d[key] = this.depths[key] * s;
    this.setLayout(d);
  }

  /**
   * Place every layer at an explicit depth (metres behind the picture plane),
   * size-compensated for the focus eye distance D so that from the focus pose
   * the composition is exactly the painting. this.breath (per layer, ~1 ± 0.004)
   * is the tiny 'alive' scale used inside the dive.
   */
  setLayout(depths) {
    this.layout = depths;
    const { width: w, height: h } = this.painting;
    for (const [key, mesh] of Object.entries(this.layers)) {
      const d = depths[key];
      const [sw, sh] = compensatedSize(w, h, this.D, d);
      const b = this.breath[key] ?? 1;
      mesh.scale.set(sw * b, sh * b, 1);
      mesh.position.set(0, 0, -d);   // local: behind the canvas = -z
      const ru = this.reliefUniforms[key];
      if (ru) { ru.uPlaneD.value = d; ru.uRelD.value = this.D; ru.uRelAmp.value = this.reliefAmp * (this.separation ?? 0); }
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
    this.feather.dispose();
    this.noFeather.dispose();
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
