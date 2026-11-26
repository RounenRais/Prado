// Entry point: builds the gallery, loads the painting and runs the render loop.
import * as THREE from 'three';
import { createScene } from './gallery/scene.js';
import { buildRoom, buildLights } from './gallery/room.js';
import { buildPainting } from './gallery/painting.js';
import { GalleryControls } from './gallery/controls.js';
import { createHud } from './ui/hud.js';

export const PAINTING_URL = '/assets/paintings/las-meninas.jpg';

function loadTexture(url, onProgress) {
  return new Promise((resolve, reject) => {
    new THREE.TextureLoader().load(url, resolve, onProgress, reject);
  });
}

async function boot() {
  const hud = createHud(document.getElementById('ui'));
  const { renderer, scene, camera } = createScene(document.getElementById('scene'));

  hud.progress(0.05, 'load.painting');
  const tex = await loadTexture(PAINTING_URL);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();

  hud.progress(0.5, 'load.scene');
  await new Promise((r) => setTimeout(r, 0)); // let the progress bar paint
  buildRoom(scene);
  const painting = buildPainting(scene, tex);
  buildLights(scene, painting.group);

  const controls = new GalleryControls(camera, renderer.domElement, painting);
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
  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.1);
    controls.update(dt);
    renderer.render(scene, camera);
  });

  // Small debug/test API (used by Playwright).
  window.__prado = { ready: true, scene, camera, renderer, controls, painting, THREE };
}

boot().catch((err) => {
  console.error(err);
  const el = document.querySelector('.loader-step');
  if (el) el.textContent = `Error: ${err.message}`;
});
