// One screen-space pass for the dive: the frame (gallery or the layered
// scene) is rendered into a linear HDR target, then a full-screen shader adds
//   - god rays: radial blur toward the painting's light source (found with
//     classical CV: threshold + connected components + moments),
//   - the warm bloom pulse and radial "dust streaks" at the picture plane,
//   - candlelight exposure/colour-temperature flicker, vignette, film grain,
// and finally tone mapping + sRGB output (as the renderer does on screen).
import * as THREE from 'three';

export class DivePost {
  constructor() {
    this.rt = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType });
    this.uniforms = {
      tScene: { value: this.rt.texture },
      uRes: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uVignette: { value: 0 },
      uExposure: { value: 1 },
      uWarmth: { value: 0 },
      uGrain: { value: 0 },
      uFlash: { value: 0 },
      uStreaks: { value: 0 },
      uGodPos: { value: new THREE.Vector2(0.5, 0.3) },
      uGodAmt: { value: 0 },
      // meaning experiences: darkness with up to two soft light pools (torch / spotlight)
      uDarkness: { value: 0 },
      uTorch: { value: new THREE.Vector4(0.5, 0.5, 0.18, 0) },   // x, y (uv), radius (screen heights), strength
      uSpot: { value: new THREE.Vector4(0.5, 0.5, 0.12, 0) },
      uTorchColor: { value: new THREE.Color(1.0, 0.82, 0.55) },
      uFrame: { value: new THREE.Vector4(0, 0, 1, 1) },   // painting rectangle on screen (uv)
      uFrameAmt: { value: 0 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      depthTest: false, depthWrite: false,
      vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */`
        uniform sampler2D tScene;
        uniform vec2 uRes, uGodPos;
        uniform float uTime, uVignette, uExposure, uWarmth, uGrain, uFlash, uStreaks, uGodAmt, uDarkness;
        uniform vec4 uTorch, uSpot, uFrame;
        uniform float uFrameAmt;
        uniform vec3 uTorchColor;
        varying vec2 vUv;
        float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
        float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
        void main() {
          vec3 col = texture2D(tScene, vUv).rgb;
          // dust streaks: zoom blur from the centre while crossing the picture plane
          if (uStreaks > 0.01) {
            vec3 acc = vec3(0.0);
            for (int i = 0; i < 14; i++) {
              float s = 1.0 - float(i) / 14.0 * 0.16 * uStreaks;
              acc += texture2D(tScene, (vUv - 0.5) * s + 0.5).rgb;
            }
            col = mix(col, acc / 14.0, clamp(uStreaks, 0.0, 1.0) * 0.85);
          }
          // god rays: march toward the light source and gather bright samples
          if (uGodAmt > 0.001) {
            vec2 delta = (vUv - uGodPos) / 32.0;
            vec2 uv = vUv;
            float decay = 1.0;
            vec3 rays = vec3(0.0);
            for (int i = 0; i < 32; i++) {
              uv -= delta;
              vec3 s = texture2D(tScene, clamp(uv, 0.0, 1.0)).rgb;
              rays += s * max(0.0, luma(s) - 0.32) * decay;
              decay *= 0.955;
            }
            col += rays * uGodAmt * 0.11 * vec3(1.0, 0.9, 0.72);
          }
          // darkness pierced by a torch / spotlight (meaning experiences)
          if (uDarkness > 0.001) {
            vec2 asp = vec2(uRes.x / uRes.y, 1.0);
            float t1 = uTorch.w * (1.0 - smoothstep(uTorch.z * 0.35, uTorch.z, length((vUv - uTorch.xy) * asp)));
            float t2 = uSpot.w * (1.0 - smoothstep(uSpot.z * 0.35, uSpot.z, length((vUv - uSpot.xy) * asp)));
            float lit = clamp(t1 + t2, 0.0, 1.0);
            col *= mix(1.0 - uDarkness, 1.0, lit) * mix(vec3(1.0), uTorchColor * 1.25, t1 * uDarkness * 0.6);
          }
          // the painting floats in darkness: fade everything outside its rectangle
          if (uFrameAmt > 0.001) {
            float e = 0.012;
            float inside = smoothstep(uFrame.x - e, uFrame.x + e, vUv.x) * smoothstep(uFrame.z + e, uFrame.z - e, vUv.x)
                         * smoothstep(uFrame.y - e, uFrame.y + e, vUv.y) * smoothstep(uFrame.w + e, uFrame.w - e, vUv.y);
            col *= mix(1.0, inside, uFrameAmt);
          }
          // candlelight: exposure flicker and a warmer white balance
          col *= uExposure;
          col *= mix(vec3(1.0), vec3(1.07, 0.99, 0.86), uWarmth);
          // warm bloom pulse at the crossing
          float lum = luma(col);
          col += vec3(1.0, 0.76, 0.46) * uFlash * (0.3 + 0.55 * lum);
          // vignette (aspect-correct)
          float r = length((vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0));
          col *= 1.0 - uVignette * smoothstep(0.32, 0.98, r);
          // film grain
          col += (hash(vUv * uRes + fract(uTime * 7.31) * 113.0) - 0.5) * uGrain;
          gl_FragColor = vec4(max(col, 0.0), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  setSize(w, h) { this.rt.setSize(w, h); this.uniforms.uRes.value.set(w, h); }

  /** Render `scene` with `camera` through the effect pass to the screen. */
  render(renderer, scene, camera) {
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(prev);
    renderer.render(this.scene, this.camera);
  }

  dispose() { this.rt.dispose(); this.material.dispose(); this.quad.geometry.dispose(); }
}
