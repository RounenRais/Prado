// Entry point: loads the painting and the stage images, builds the gallery,
// wires the time value (slider / wheel / Q-E / head lean) and runs the loop.
import * as THREE from 'three';
import { createScene } from './gallery/scene.js';
import { buildRoom, buildLights } from './gallery/room.js';
import { buildPainting } from './gallery/painting.js';
import { GalleryControls } from './gallery/controls.js';
import { LayerPortal } from './gallery/layerPortal.js';
import { canvasWeave } from './gallery/proceduralTextures.js';
import { createHud } from './ui/hud.js';
import { DebugHud } from './ui/debugHud.js';
import { TimeSlider } from './ui/slider.js';
import { loadOpenCV } from './cv/cvLoader.js';
import { loadStageAssets } from './vision/stageAssets.js';
import { TimeValue } from './timeline/timeValue.js';
import { createPaintingMaterial, applyTime } from './timeline/paintingShader.js';
import { segmentAt } from './timeline/transitions.js';

export const PAINTING_URL = '/assets/paintings/las-meninas.jpg';

function loadTexture(url) {
  return new Promise((resolve, reject) => new THREE.TextureLoader().load(url, resolve, undefined, reject));
}

/** Wrap an image/canvas as a texture. kind: 'color' | 'data' | 'labels'. */
function makeTexture(image, renderer, kind = 'color') {
  const tex = image instanceof HTMLCanvasElement ? new THREE.CanvasTexture(image) : new THREE.Texture(image);
  tex.needsUpdate = true;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (kind === 'color') tex.colorSpace = THREE.SRGBColorSpace;
  if (kind === 'labels') {
    tex.magFilter = tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
  }
  return tex;
}

async function boot() {
  const hud = createHud(document.getElementById('ui'));
  const { renderer, scene, camera } = createScene(document.getElementById('scene'));

  hud.progress(0.05, 'load.painting');
  const tex = await loadTexture(PAINTING_URL);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();

  hud.progress(0.15, 'load.cv');
  const cv = await loadOpenCV();
  const { stages, manifest } = await loadStageAssets(cv, tex.image,
    (p, key) => hud.progress(0.2 + 0.6 * p, key));
  const debugHud = new DebugHud(hud.root, stages);
  debugHud.setStage(0);

  hud.progress(0.85, 'load.scene');
  await new Promise((r) => setTimeout(r, 0)); // let the progress bar paint
  buildRoom(scene);
  const painting = buildPainting(scene, tex);
  buildLights(scene, painting.group);

  const controls = new GalleryControls(camera, renderer.domElement, painting);
  debugHud.canToggleWithKey = () => !(controls.mode === 'walk' && controls.locked);

  // --- time travel ---------------------------------------------------------
  const T = (key, kind) => makeTexture(stages[key].image, renderer, kind);
  const weave = new THREE.CanvasTexture(canvasWeave(1024));
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
  weave.colorSpace = THREE.SRGBColorSpace;
  const portal = new LayerPortal(painting, {
    background: T('background'), mid: T('mid'), front: T('front'),
  }, controls.focusDistance);
  const { material, uniforms } = createPaintingMaterial({
    today: T('today'), restore: T('restore'),
    k64: T('kmeans64'), k16: T('kmeans16'), k8: T('kmeans8'), k4: T('kmeans4'),
    strokes: T('strokes', 'data'), labels: T('labels', 'labels'), weave,
    aspect: painting.width / painting.height,
  }, portal.rt.texture);
  painting.canvasMesh.material.dispose();
  painting.canvasMesh.material = material;

  const time = new TimeValue();
  const isFocused = () => controls.mode === 'focus';
  const slider = new TimeSlider(hud.root, time, isFocused);

  const resize = () => {
    const v = renderer.getDrawingBufferSize(new THREE.Vector2());
    uniforms.uResolution.value.copy(v);
    portal.setSize(v.x, v.y);
  };
  resize();
  window.addEventListener('resize', resize);

  controls.addEventListener('modechange', (e) => {
    document.body.classList.toggle('focus', e.detail === 'focus');
    if (e.detail === 'focus') hud.setHint('hint.focus');
    else if (e.detail === 'walk') hud.setHint('hint.walk');
  });
  controls.addEventListener('lockchange', () => {
    if (controls.mode === 'walk') hud.setHint(controls.locked ? 'hint.locked' : 'hint.walk');
  });

  hud.progress(1);
  hud.done();

  const timer = new THREE.Timer();
  timer.connect(document);
  const state = { stage: null };
  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.1);
    controls.update(dt);
    slider.update(dt);
    time.update(dt);

    const st = applyTime(uniforms, time.value);
    state.stage = st;
    if (st.sceneMix > 0) {
      portal.setSeparation(st.separation);
      portal.render(renderer, camera);
    }
    renderer.render(scene, camera);

    debugHud.setStage(segmentAt(time.value).nearest);
    debugHud.tick();
  });

  // Small debug/test API (used by Playwright).
  window.__prado = {
    ready: true, scene, camera, renderer, controls, painting, THREE, cv, stages, manifest,
    debugHud, time, portal, uniforms, state,
    /** Jump instantly to time t (tests/screenshots). */
    setTime(t) { time.set(t, 'api'); time.value = time.target; },
  };
}

boot().catch((err) => {
  console.error(err);
  const el = document.querySelector('.loader-step');
  if (el) el.textContent = `Error: ${err.message}`;
});
