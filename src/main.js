// Entry point: loads the artwork registry, builds the gallery and every
// artwork, wires the time value (slider / wheel / Q-E / head lean) to the
// focused artwork and runs the loop.
import * as THREE from 'three';
import { createScene } from './gallery/scene.js';
import { buildRoom } from './gallery/room.js';
import { GalleryLights } from './gallery/lights.js';
import { Minimap } from './ui/minimap.js';
import { addStrings, t } from './ui/i18n.js';
import { Artwork } from './gallery/artwork.js';
import { loadRegistry } from './gallery/registry.js';
import { GalleryControls } from './gallery/controls.js';
import { canvasWeave } from './gallery/proceduralTextures.js';
import { createHud } from './ui/hud.js';
import { DebugHud } from './ui/debugHud.js';
import { TimeSlider } from './ui/slider.js';
import { loadOpenCV } from './cv/cvLoader.js';
import { TimeValue } from './timeline/timeValue.js';
import { applyTime } from './timeline/paintingShader.js';
import { segmentAt } from './timeline/transitions.js';
import { OffAxisCamera } from './gallery/offAxis.js';
import { HeadTracker, trackerMethodFromURL } from './vision/headTracker.js';
import { HeadControl } from './vision/headControl.js';
import { CalibrationOverlay } from './ui/calibrationOverlay.js';
import { motifAt, Dwell } from './vision/motifs.js';
import { InfoCard } from './ui/infoCard.js';

addStrings({
  tr: { 'load.artwork': 'Eser hazırlanıyor' },
  en: { 'load.artwork': 'Preparing artwork' },
});

async function boot() {
  const hud = createHud(document.getElementById('ui'));
  const { renderer, scene, camera } = createScene(document.getElementById('scene'));

  hud.progress(0.05, 'load.painting');
  const defs = await loadRegistry();
  const artworks = defs.map((d) => new Artwork(d));
  await Promise.all(artworks.map((a) => a.loadImage(renderer)));

  hud.progress(0.15, 'load.cv');
  const cv = await loadOpenCV();

  hud.progress(0.2, 'load.scene');
  await new Promise((r) => setTimeout(r, 0)); // let the progress bar paint
  buildRoom(scene);
  for (const a of artworks) a.build(scene);
  const lights = new GalleryLights(scene, artworks);

  const controls = new GalleryControls(camera, renderer.domElement, artworks);
  const weave = new THREE.CanvasTexture(canvasWeave(1024));
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
  weave.colorSpace = THREE.SRGBColorSpace;

  const loadStages = (a, onProgress) => a.loadStages({
    cv, renderer, weave, viewDistance: a.focusPose(camera.fov).distance, onProgress,
  });
  // Stage textures stay resident for the two most recently focused artworks
  // (LRU of 2); the others fall back to their plain 'today' canvas.
  const KEEP = 2;
  const evict = () => {
    const ready = artworks.filter((o) => o.stagesState === 'ready' && o !== controls.target)
      .sort((x, y) => y.lastUsed - x.lastUsed);
    for (const o of ready.slice(KEEP - 1)) o.disposeStages();
  };
  const pill = document.createElement('div');
  pill.className = 'art-loading';
  pill.innerHTML = '<span></span><div class="bar"><div class="fill"></div></div>';
  hud.root.appendChild(pill);
  const showLoading = (a, p) => {
    pill.classList.toggle('on', p < 1);
    pill.querySelector('span').textContent = `${t('load.artwork')} · ${a.title()}`;
    pill.querySelector('.fill').style.width = `${Math.round(p * 100)}%`;
  };
  // The starting artwork (the one you face) is prepared up front.
  await loadStages(controls.target, (p, key) => hud.progress(0.2 + 0.65 * p, key));
  controls.target.activate();

  const debugHud = new DebugHud(hud.root, controls.target.stages);
  debugHud.setStage(0);
  debugHud.canToggleWithKey = () => !(controls.mode === 'walk' && controls.locked);

  const time = new TimeValue();
  const isFocused = () => controls.mode === 'focus';
  const slider = new TimeSlider(hud.root, time, isFocused);
  slider.setPeriod(controls.target.def.dive?.label_year ?? controls.target.def.date);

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
  // (all per artwork: the focused one supplies motifs, label map and contours)
  const card = new InfoCard(hud.root, controls.target.motifs);
  const dwell = new Dwell({ dwell: 1.0 });
  const raycaster = new THREE.Raycaster();
  // Reticle: follows the mouse while it is being used, otherwise sits at the
  // screen centre (the "gaze" point that head motion moves across the painting).
  const pointer = { x: 0, y: 0, lastMove: -Infinity };
  window.addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.lastMove = performance.now(); });
  const updateMotifs = (dt, focused, art) => {
    let id = -1;
    const useMouse = performance.now() - pointer.lastMove < 2500;
    const px = useMouse ? pointer.x : window.innerWidth / 2;
    const py = useMouse ? pointer.y : window.innerHeight / 2;
    if (focused) {
      raycaster.setFromCamera(new THREE.Vector2((px / window.innerWidth) * 2 - 1, -(py / window.innerHeight) * 2 + 1), camera);
      const hit = raycaster.intersectObject(art.canvasMesh, false)[0];
      if (hit?.uv) id = motifAt(art.lookup, hit.uv.x, hit.uv.y);
    }
    const st = dwell.update(id, dt);
    const active = focused ? st.active : -1;
    card.show(active);
    art.highlight.show(card.index);
    art.highlight.update(dt, renderer);
    art.uniforms.uHighlightId.value = card.index + 1;
    art.uniforms.uHighlightAmt.value = art.highlight.opacity;
    card.setReticle(px, py, st.progress, st.hover >= 0);
    return st;
  };

  const resize = () => {
    const v = renderer.getDrawingBufferSize(new THREE.Vector2());
    for (const a of artworks) {
      if (a.stagesState !== 'ready') continue;
      a.uniforms.uResolution.value.copy(v);
      a.portal.setSize(v.x, v.y);
    }
  };
  resize();
  window.addEventListener('resize', resize);

  // Switching artworks: only the focused one carries the time-travel material.
  controls.addEventListener('targetchange', async (e) => {
    const a = e.detail;
    for (const o of artworks) if (o !== a) o.deactivate();
    a.activate();
    time.set(0, 'api'); time.value = 0;   // every artwork starts 'today'
    slider.setPeriod(a.def.dive?.label_year ?? a.def.date);
    head.setScreenDist(controls.focusDistance);
    if (a.stagesState !== 'ready') {
      showLoading(a, 0);
      await loadStages(a, (p) => showLoading(a, Math.min(0.99, p)));
      showLoading(a, 1);
      resize();
    }
    evict();
    if (controls.target !== a) return;
    debugHud.setStages(a.stages);
    card.setMotifs(a.motifs);
  });

  controls.addEventListener('modechange', (e) => {
    document.body.classList.toggle('focus', e.detail === 'focus');
    if (e.detail === 'focus') hud.setHint('hint.focus');
    else if (e.detail === 'walk') hud.setHint('hint.walk');
  });
  controls.addEventListener('lockchange', () => {
    if (controls.mode === 'walk') hud.setHint(controls.locked ? 'hint.locked' : 'hint.walk');
  });

  const minimap = new Minimap(hud.root, artworks, (a) => controls.teleportTo(a));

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
    const art = controls.target;
    lights.setShadowTarget(controls.mode === 'walk' ? controls.pickArtwork() : art);
    minimap.update(controls.position.x, controls.position.z, controls.yaw, controls.mode === 'walk' ? -1 : artworks.indexOf(art));
    const ready = art.stagesState === 'ready';
    const focused = isFocused() && ready;
    const h = head.update(dt, focused);
    if (h.timeDelta) time.nudge(h.timeDelta, 'lean');
    time.update(dt);
    if (focused) {
      const fp = controls.focusPose;
      offAxis.screenDist = fp.distance;
      offAxis.apply(fp.position, fp.yaw, h.eye);
    } else offAxis.release();
    if (ready) {
      state.motif = updateMotifs(dt, focused, art);
      const st = applyTime(art.uniforms, time.value);
      state.stage = st;
      if (st.sceneMix > 0) {
        art.portal.setSeparation(st.separation);
        art.portal.render(renderer, camera);
      }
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
    ready: true, scene, camera, renderer, controls, artworks, THREE, cv,
    debugHud, time, state, tracker, head, offAxis, card, dwell, pointer, lights, minimap,
    // the focused artwork and its per-artwork data
    get painting() { return controls.target; },
    get stages() { return controls.target.stages; },
    get manifest() { return controls.target.manifest; },
    get portal() { return controls.target.portal; },
    get uniforms() { return controls.target.uniforms; },
    get motifs() { return controls.target.motifs; },
    get contours() { return controls.target.contours; },
    /** Jump instantly to time t (tests/screenshots). */
    setTime(t) { time.set(t, 'api'); time.value = time.target; },
  };
}

boot().catch((err) => {
  console.error(err);
  const el = document.querySelector('.loader-step');
  if (el) el.textContent = `Error: ${err.message}`;
});
