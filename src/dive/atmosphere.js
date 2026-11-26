// Floating dust motes inside the painting: THREE.Points, additive, size-
// attenuated, drifting slowly through the depth of the layered scene so they
// show real parallax. A procedural soft-disc sprite (no image files).
import * as THREE from 'three';

function discTexture(size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Deterministic pseudo-random numbers (mulberry32), so tests/screens are stable. */
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class DustMotes {
  /**
   * @param box {w, h, zNear, zFar}: volume in the artwork's local frame
   *            (z = 0 is the picture plane, negative = behind it)
   */
  constructor({ w, h, zNear, zFar }, { count = 700, seed = 7 } = {}) {
    const r = rng(seed);
    const pos = new Float32Array(count * 3), phase = new Float32Array(count), size = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[3 * i] = (r() - 0.5) * w;
      pos[3 * i + 1] = (r() - 0.5) * h;
      pos[3 * i + 2] = zNear + (zFar - zNear) * r();
      phase[i] = r() * Math.PI * 2;
      size[i] = 0.4 + r() * r() * 1.6;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    this.uniforms = {
      uTime: { value: 0 }, uAlpha: { value: 0 }, uMap: { value: discTexture() },
      uScale: { value: 400 }, uColor: { value: new THREE.Color(1.0, 0.86, 0.62) },
      uBox: { value: new THREE.Vector3(w, h, zFar - zNear) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, depthTest: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: /* glsl */`
        attribute float aPhase; attribute float aSize;
        uniform float uTime, uScale; uniform vec3 uBox;
        varying float vTw;
        void main() {
          vec3 p = position;
          // slow Brownian-looking drift + a gentle downward settle, wrapped in the box
          p.x += 0.05 * sin(uTime * 0.21 + aPhase * 3.1) + 0.03 * sin(uTime * 0.53 + aPhase);
          p.y += 0.04 * sin(uTime * 0.17 + aPhase * 2.3) - mod(uTime * 0.012 + aPhase, 1.0) * 0.12;
          p.z += 0.05 * sin(uTime * 0.13 + aPhase * 1.7);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uScale * 0.006 / max(0.05, -mv.z), 1.0, 18.0);
          vTw = 0.55 + 0.45 * sin(uTime * (0.6 + aPhase * 0.15) + aPhase * 5.0);  // glint
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uMap; uniform float uAlpha; uniform vec3 uColor;
        varying float vTw;
        void main() {
          float a = texture2D(uMap, gl_PointCoord).a;
          gl_FragColor = vec4(uColor * a * uAlpha * vTw * 0.55, 1.0);
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    this.points.name = 'dust';
  }

  update(time, alpha, pixelHeight) {
    this.uniforms.uTime.value = time;
    this.uniforms.uAlpha.value = alpha;
    this.uniforms.uScale.value = pixelHeight;
    this.points.visible = alpha > 0.001;
  }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
    this.uniforms.uMap.value.dispose();
  }
}

/** Smooth 1-D value noise in [-1, 1] (for candle flicker). Pure. */
export function flickerNoise(t, seed = 0) {
  const h = (n) => { const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}

/** Candlelight: exposure wobble + warmth from three octaves of smooth noise. Pure. */
export function candle(t) {
  const n = 0.6 * flickerNoise(t * 2.1, 1) + 0.3 * flickerNoise(t * 5.3, 2) + 0.1 * flickerNoise(t * 11.7, 3);
  return { exposure: 1 + 0.07 * n, warmth: 0.5 + 0.5 * flickerNoise(t * 0.7, 4) };
}
