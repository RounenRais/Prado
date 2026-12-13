// The painting's time-travel material.
// A MeshStandardMaterial (so the gallery spotlights still light the canvas)
// whose colour lookup is replaced by a stage blend driven by uniforms that
// JS computes from t (see transitions.js):
//   seg 0: today → restore (simulation)
//   seg 1: restore → k-means 64 → 16 → 8 → 4 ("painting in reverse")
//   seg 2: colour masses fade to canvas weave while strokes are drawn
//   seg 3: underdrawing → 1656 layered scene (portal render target, unlit)
import * as THREE from 'three';
import { segmentAt, kmeansBlend, sketchProgress, sceneProgress, smoothstep } from './transitions.js';

/**
 * @param {Record<string, THREE.Texture>} tex  today, restore, k64, k16, k8, k4, strokes, weave
 * @param {THREE.Texture} portalTexture  render target texture of the layer scene
 */
export function createPaintingMaterial(tex, portalTexture) {
  const uniforms = {
    uSeg: { value: 0 },
    uMix0: { value: 0 },
    uKFrom: { value: 0 }, uKTo: { value: 1 }, uKMix: { value: 0 },
    uPaint: { value: 1 }, uDraw: { value: 0 },
    uSceneMix: { value: 0 }, uPortalGain: { value: 1.3 },
    uToday: { value: tex.today }, uRestore: { value: tex.restore },
    uK64: { value: tex.k64 }, uK16: { value: tex.k16 }, uK8: { value: tex.k8 }, uK4: { value: tex.k4 },
    uStrokes: { value: tex.strokes }, uWeave: { value: tex.weave },
    uWeaveRepeat: { value: new THREE.Vector2(3.5 * tex.aspect, 3.5) },
    uInk: { value: new THREE.Color(0x3a2a1e) },
    uPortal: { value: portalTexture },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uHighlight: { value: tex.labels ?? null }, uHighlightId: { value: 0 }, uHighlightAmt: { value: 0 },
    // classical-CV viewing aids: attention (saliency) overlay and pseudo-relief raking light
    uSal: { value: tex.saliency ?? tex.labels ?? null }, uSalAmt: { value: 0 },
    uRelief: { value: 0 }, uReliefLight: { value: new THREE.Vector3(0.5, 0.5, 0.45) },
    uTexel: { value: new THREE.Vector2(1 / 2048, 1 / 2048) },
  };

  const mat = new THREE.MeshStandardMaterial({
    map: tex.today,          // keeps three's UV varyings (vMapUv) alive
    roughness: 0.9, metalness: 0, envMapIntensity: 0,
    emissive: 0xffffff, emissiveIntensity: 1,
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        uniform int uSeg;
        uniform float uMix0, uKMix, uPaint, uDraw, uSceneMix, uPortalGain;
        uniform int uKFrom, uKTo;
        uniform sampler2D uToday, uRestore, uK64, uK16, uK8, uK4, uStrokes, uWeave, uPortal, uHighlight;
        uniform vec2 uWeaveRepeat, uResolution;
        uniform vec3 uInk;
        uniform float uHighlightId, uHighlightAmt;
        uniform sampler2D uSal;
        uniform float uSalAmt, uRelief;
        uniform vec3 uReliefLight;
        uniform vec2 uTexel;

        // pseudo-height = smoothed luminance of the painting (a brush-stroke relief, NOT measured geometry)
        float paintHeight(vec2 uv) {
          vec3 c = texture2D(uToday, uv).rgb;
          return dot(c, vec3(0.299, 0.587, 0.114));
        }
        vec3 reliefNormal(vec2 uv) {
          vec2 e = uTexel * 2.6;
          float dx = paintHeight(uv + vec2(e.x, 0.0)) - paintHeight(uv - vec2(e.x, 0.0))
                   + 0.5 * (paintHeight(uv + vec2(2.0 * e.x, 0.0)) - paintHeight(uv - vec2(2.0 * e.x, 0.0)));
          float dy = paintHeight(uv + vec2(0.0, e.y)) - paintHeight(uv - vec2(0.0, e.y))
                   + 0.5 * (paintHeight(uv + vec2(0.0, 2.0 * e.y)) - paintHeight(uv - vec2(0.0, 2.0 * e.y)));
          return normalize(vec3(-dx * 1.7, -dy * 1.7, 1.0));
        }

        vec3 kimg(int i, vec2 uv) {
          if (i == 0) return texture2D(uRestore, uv).rgb;
          if (i == 1) return texture2D(uK64, uv).rgb;
          if (i == 2) return texture2D(uK16, uv).rgb;
          if (i == 3) return texture2D(uK8, uv).rgb;
          return texture2D(uK4, uv).rgb;
        }

        // Underdrawing: canvas weave + strokes whose time (R) is below uDraw.
        vec3 sketchColor(vec2 uv) {
          vec3 weave = texture2D(uWeave, uv * uWeaveRepeat).rgb;
          vec2 st = texture2D(uStrokes, uv).rg;          // r = stroke time, g = coverage
          float drawn = 1.0 - smoothstep(uDraw - 0.02, uDraw, st.r);
          float ink = clamp(st.g * 1.4, 0.0, 1.0) * drawn;
          return mix(weave, uInk, ink * 0.88);
        }
      `)
      .replace('#include <map_fragment>', /* glsl */`
        vec2 puv = vMapUv;
        vec3 stageCol;
        if (uSeg == 0) {
          stageCol = mix(texture2D(uToday, puv).rgb, texture2D(uRestore, puv).rgb, uMix0);
        } else if (uSeg == 1) {
          stageCol = mix(kimg(uKFrom, puv), kimg(uKTo, puv), uKMix);
        } else {
          stageCol = mix(sketchColor(puv), texture2D(uK4, puv).rgb, uPaint);
        }
        vec3 reliefN = vec3(0.0, 0.0, 1.0);
        if (uRelief > 0.001) {
          reliefN = reliefNormal(puv);
          vec3 Ln = normalize(uReliefLight);
          float shade = clamp(dot(reliefN, Ln) / max(Ln.z, 0.2), 0.3, 1.8);
          stageCol *= mix(1.0, shade, uRelief);
        }
        if (uSalAmt > 0.001) {
          float sv = texture2D(uSal, puv).r;
          stageCol *= mix(1.0, 0.28 + 0.72 * smoothstep(0.1, 0.9, sv), uSalAmt);     // dim what the eye skips
          stageCol += vec3(1.0, 0.52, 0.12) * smoothstep(0.55, 1.0, sv) * 0.5 * uSalAmt;   // warm glow where it lands
        }
        diffuseColor.rgb *= stageCol * (1.0 - uSceneMix);
      `)
      .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
        // The 1656 scene is seen "through" the canvas: sample the portal
        // render target at this fragment's screen position (unlit).
        vec3 portalCol = texture2D(uPortal, gl_FragCoord.xy / uResolution).rgb;
        totalEmissiveRadiance = portalCol * uPortalGain * uSceneMix;
        // Motif highlight: glow inside the hovered motif's mask (label map).
        float lbl = floor(texture2D(uHighlight, puv).r * 255.0 + 0.5);
        float inMotif = (uHighlightId > 0.5 && abs(lbl - uHighlightId) < 0.5) ? 1.0 : 0.0;
        totalEmissiveRadiance += vec3(0.16, 0.12, 0.05) * inMotif * uHighlightAmt;
        if (uRelief > 0.001) {
          vec3 Hh = normalize(normalize(uReliefLight) + vec3(0.0, 0.0, 1.0));
          totalEmissiveRadiance += vec3(1.0, 0.93, 0.8) * pow(max(dot(reliefN, Hh), 0.0), 40.0) * 0.18 * uRelief * (1.0 - uSceneMix);
        }
      `);
  };
  mat.customProgramCacheKey = () => 'prado-painting-v2';

  return { material: mat, uniforms };
}

/** Push the stage state for time t into the uniforms (pure math lives in transitions.js). */
export function applyTime(uniforms, t) {
  const { seg, u } = segmentAt(t);
  uniforms.uSeg.value = seg;
  uniforms.uMix0.value = seg === 0 ? smoothstep(0, 1, u) : 1;
  if (seg === 1) {
    const k = kmeansBlend(u);
    uniforms.uKFrom.value = k.from; uniforms.uKTo.value = k.to; uniforms.uKMix.value = k.mix;
  }
  if (seg === 2) {
    const s = sketchProgress(u);
    uniforms.uPaint.value = s.paint; uniforms.uDraw.value = s.draw;
  } else if (seg === 3) {
    uniforms.uPaint.value = 0; uniforms.uDraw.value = 1.05;
  }
  const scene = seg === 3 ? sceneProgress(u) : { mix: 0, separation: 0 };
  uniforms.uSceneMix.value = scene.mix;
  return { seg, u, separation: scene.separation, sceneMix: scene.mix };
}
