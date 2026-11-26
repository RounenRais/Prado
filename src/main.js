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
import { OffAxisCamera } from './gallery/offAxis.js';
import { HeadTracker, trackerMethodFromURL } from './vision/headTracker.js';
import { HeadControl } from './vision/headControl.js';
import { CalibrationOverlay } from './ui/calibrationOverlay.js';
import { motifContours, labelLookup, motifAt, Dwell } from './vision/motifs.js';
import { MotifHighlight } from './gallery/motifHighlight.js';
import { InfoCard } from './ui/infoCard.js';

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

  // --- head tracking (optional; mouse parallax + slider work without it) ---
  const tracker = new HeadTracker({ method: trackerMethodFromURL() });
  // The virtual screen is placed IN the painting's plane: the canvas stays
  // fixed on screen while the 1656 layers behind/in front of it shift.
  const head = new HeadControl(tracker, { screenDist: controls.focusDistance });
  new CalibrationOverlay(hud.root, tracker, head);
  const offAxis = new OffAxisCamera(camera, { screenDist: controls.focusDistance });
  tracker.addEventListener('face', (e) => {
    const { box, ms } = e.detail;
    debugHud.lastFace = box;
    debugHud.trackerMs = ms;
  });

  // --- motifs: label-map hit test, dwell, contour highlight, info card ----
  const motifs = (await (await fetch('/assets/motifs/las-meninas.json')).json()).motifs;
  const contours = motifContours(cv, stages.labels.image, motifs.length);
  const lookup = labelLookup(stages.labels.image);
  const highlight = new MotifHighlight(painting, contours);
  const card = new InfoCard(hud.root, motifs);
  const dwell = new Dwell({ dwell: 1.0 });
  const raycaster = new THREE.Raycaster();
  // Reticle: follows the mouse while it is being used, otherwise sits at the
  // screen centre (the "gaze" point that head motion moves across the painting).
  const pointer = { x: 0, y: 0, lastMove: -Infinity };
  window.addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.lastMove = performance.now(); });
  const updateMotifs = (dt, focused) => {
    let id = -1;
    const useMouse = performance.now() - pointer.lastMove < 2500;
    const px = useMouse ? pointer.x : window.innerWidth / 2;
    const py = useMouse ? pointer.y : window.innerHeight / 2;
    if (focused) {
      raycaster.setFromCamera(new THREE.Vector2((px / window.innerWidth) * 2 - 1, -(py / window.innerHeight) * 2 + 1), camera);
      const hit = raycaster.intersectObject(painting.canvasMesh, false)[0];
      if (hit?.uv) id = motifAt(lookup, hit.uv.x, hit.uv.y);
    }
    const st = dwell.update(id, dt);
    const active = focused ? st.active : -1;
    card.show(active);
    highlight.show(card.index);
    highlight.update(dt, renderer);
    uniforms.uHighlightId.value = card.index + 1;
    uniforms.uHighlightAmt.value = highlight.opacity;
    card.setReticle(px, py, st.progress, st.hover >= 0);
    return st;
  };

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
    const focused = isFocused();
    const h = head.update(dt, focused);
    if (h.timeDelta) time.nudge(h.timeDelta, 'lean');
    time.update(dt);
    if (focused) offAxis.apply(controls.focusPose.position, 0, h.eye);
    else offAxis.release();
    state.motif = updateMotifs(dt, focused);

    const st = applyTime(uniforms, time.value);
    state.stage = st;
    if (st.sceneMix > 0) {
      portal.setSeparation(st.separation);
      portal.render(renderer, camera);
    }
    renderer.render(scene, camera);

    debugHud.setStage(segmentAt(time.value).nearest);
    debugHud.tick();
    if (debugHud.visible) {
      const p = head.pose;
      debugHud.setTracker([
        `${tracker.method} · ${tracker.state}${head.calibrating ? ' · calibrating' : ''}`,
        head.calibrator.calibrated ? `lean: ${head.lean.state}${p ? ` · scale ${p.scale.toFixed(2)}` : ''}` : '',
        p ? `x ${p.x.toFixed(2)} y ${p.y.toFixed(2)} (face widths)` : '',
        `parallax: ${h.source} · detect ${debugHud.trackerMs?.toFixed?.(1) ?? '–'} ms`,
      ].filter(Boolean).join('\n'));
      if (tracker.video) debugHud.drawCamera(tracker.video, debugHud.lastFace);
    }
  });

  // Small debug/test API (used by Playwright).
  window.__prado = {
    ready: true, scene, camera, renderer, controls, painting, THREE, cv, stages, manifest,
    debugHud, time, portal, uniforms, state, tracker, head, offAxis, motifs, contours, card, dwell, pointer,
    /** Jump instantly to time t (tests/screenshots). */
    setTime(t) { time.set(t, 'api'); time.value = time.target; },
  };
}

boot().catch((err) => {
  console.error(err);
  const el = document.querySelector('.loader-step');
  if (el) el.textContent = `Error: ${err.message}`;
});
