// Entry point: loads the artwork registry, builds the gallery and every
// artwork, wires the time value (slider / wheel / Q-E / head lean) to the
// focused artwork and runs the loop.
import * as THREE from 'three';
import '@fontsource/archivo/400.css';
import '@fontsource/archivo/400-italic.css';
import '@fontsource/archivo/500.css';
import '@fontsource/archivo/700.css';
import '@fontsource/archivo-narrow/500.css';
import '@fontsource/archivo-narrow/600.css';
import { createScene } from './gallery/scene.js';
import { buildRoom } from './gallery/room.js';
import { GalleryLights } from './gallery/lights.js';
import { Minimap } from './ui/minimap.js';
import { addStrings, t } from './ui/i18n.js';
import { Artwork, layoutLabels } from './gallery/artwork.js';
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
import { motifAt } from './vision/motifs.js';
import { InfoCard } from './ui/infoCard.js';
import { DiveValue } from './dive/diveValue.js';
import { DiveDirector } from './dive/diveDirector.js';
import { AutoJourney } from './dive/autoJourney.js';
import { DiveUi } from './ui/diveUi.js';
import { EffectsUi } from './ui/effectsUi.js';
import { STAGES } from './timeline/transitions.js';
import { StoryUi } from './ui/storyUi.js';
import { StoryPlayer } from './story/storyPlayer.js';
import { Sculpture } from './gallery/sculpture.js';
import { SculptureTour } from './story/sculptureTour.js';
import { Hotspots } from './ui/hotspots.js';
import { StoryPanel } from './ui/storyPanel.js';

addStrings({
  tr: { 'load.artwork': 'Eser hazırlanıyor' },
  en: { 'load.artwork': 'Preparing artwork' },
});

async function boot() {
  const hud = createHud(document.getElementById('ui'));
  const { renderer, scene, camera } = createScene(document.getElementById('scene'));
  const GALLERY_FOV = camera.fov;   // the dive changes camera.fov; geometry always uses this

  hud.progress(0.05, 'load.painting');
  const defs = await loadRegistry();
  const paintings = defs.map((d) => new Artwork(d));
  // free-standing sculptures (real 3D scans) in the court
  const sdefs = await fetch('/assets/sculptures.json').then((r) => (r.ok ? r.json() : { sculptures: [] })).then((j) => j.sculptures);
  const sculptures = sdefs.map((d) => new Sculpture(d));
  await Promise.all([...paintings.map((a) => a.loadImage(renderer)), ...sculptures.map((x) => x.load())]);
  // everything you can walk up to and click: paintings first, then sculptures
  const artworks = [...paintings, ...sculptures];
  const isSculpture = (a) => a?.kind === 'sculpture';

  hud.progress(0.15, 'load.cv');
  const cv = await loadOpenCV();

  hud.progress(0.2, 'load.scene');
  await new Promise((r) => setTimeout(r, 0)); // let the progress bar paint
  // the wall labels are drawn into canvases: their typeface must be loaded first
  await Promise.all(['700 54px Archivo', '500 76px Archivo', '400 40px Archivo']
    .map((f) => document.fonts?.load(f))).catch(() => {});
  const room = buildRoom(scene);
  for (const a of artworks) a.build(scene);
  const labelLayout = layoutLabels(paintings);   // plaques never on a neighbour's frame
  const lights = new GalleryLights(scene, artworks);

  const controls = new GalleryControls(camera, renderer.domElement, artworks);
  const weave = new THREE.CanvasTexture(canvasWeave(1024));
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
  weave.colorSpace = THREE.SRGBColorSpace;

  const loadStages = (a, onProgress) => a.loadStages({
    cv, renderer, weave, viewDistance: a.focusPose(GALLERY_FOV).distance, onProgress,
  });
  // Stage textures stay resident for the two most recently focused artworks
  // (LRU of 2); the others fall back to their plain 'today' canvas.
  const KEEP = 2;
  const evict = () => {
    const ready = artworks.filter((o) => o.stagesState === 'ready' && o !== controls.target)
      .sort((x, y) => y.lastUsed - x.lastUsed);
    for (const o of ready.slice(KEEP - 1)) { director.release(o); o.disposeStages(); }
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
  const dive = new DiveValue({ duration: 6 });
  const journey = new AutoJourney();
  const slider = new TimeSlider(hud.root, time, () => isFocused() && !dive.active && !journey.active);
  slider.setPeriod(controls.target.def.dive?.label_year ?? controls.target.def.date);

  // --- head tracking (optional; mouse parallax + slider work without it) ---
  const tracker = new HeadTracker({ method: trackerMethodFromURL() });
  // The virtual screen is placed IN the painting's plane: the canvas stays
  // fixed on screen while the 1656 layers behind/in front of it shift.
  const head = new HeadControl(tracker, { screenDist: controls.focusDistance });
  const calib = new CalibrationOverlay(hud.root, tracker, head);
  const offAxis = new OffAxisCamera(camera, { screenDist: controls.focusDistance });
  tracker.addEventListener('face', (e) => {
    const { box, ms } = e.detail;
    debugHud.lastFace = box;
    debugHud.trackerMs = ms;
  });

  // --- dive into the painting + auto journey ---------------------------------
  const director = new DiveDirector({ renderer, camera, scene, lights, offAxis, galleryFov: GALLERY_FOV });
  const diveUi = new DiveUi(hud.root);
  const fxUi = new EffectsUi(hud.root);
  // animated narration ("story"), once you are inside the painting
  const storyUi = new StoryUi(hud.root);
  let story = null;
  const endStory = () => {
    if (!story) return;
    story.stop(); story = null;
    document.body.classList.remove('story');
  };
  // narrated walk around a sculpture, while one is in focus
  let tour = null;
  const endTour = () => {
    if (!tour) return;
    tour.stop(); tour = null;
    document.body.classList.remove('story', 'sculpture');
  };
  const periodOf = (a) => a.def.dive?.label_year ?? a.def.date;
  diveUi.setYear(periodOf(controls.target));
  controls.galleryFov = GALLERY_FOV;
  controls.exitBlocked = () => dive.active || journey.active;
  let returnToToday = false, pendingJourney = false;
  const canEnter = () => isFocused() && controls.target.stagesState === 'ready' && time.value >= 0.98;
  const enterDive = () => { if (canEnter() && !dive.active) { returnToToday = false; dive.play(1); } };
  const backToToday = () => { if (dive.active) { returnToToday = true; dive.play(0); } };
  const startJourney = () => {
    if (dive.active || isSculpture(controls.target)) return;
    if (!isFocused()) { pendingJourney = true; controls.enterFocus(); return; }
    time.set(0, 'auto'); time.value = 0;
    journey.start();
  };
  dive.addEventListener('done', (e) => {
    if (e.detail === 0 && returnToToday) { returnToToday = false; time.set(0, 'ui'); }
  });
  journey.addEventListener('caption', (e) => {
    const id = STAGES[e.detail].id;
    const title = id === 'scene1656' ? String(periodOf(controls.target)) : t(`stage.${id}`);
    diveUi.showCaption(title, t(`stage.${id}.d`));
  });
  journey.addEventListener('end', (e) => {
    if (e.detail === 'dive') { time.set(1, 'auto'); time.value = 1; enterDive(); }
  });
  diveUi.addEventListener('enter', enterDive);
  diveUi.addEventListener('back', backToToday);
  diveUi.addEventListener('auto', startJourney);
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
    if (story && (e.code === 'ArrowRight' || e.code === 'Space')) { story.next(); e.preventDefault(); return; }
    if (story && e.code === 'ArrowLeft') { story.prev(); e.preventDefault(); return; }
    if (tour && (e.code === 'ArrowRight' || e.code === 'Space')) { tour.next(); e.preventDefault(); return; }
    if (tour && e.code === 'ArrowLeft') { tour.prev(); e.preventDefault(); return; }
    if (e.code === 'KeyJ') startJourney();
    else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') {
      if (journey.active) { journey.skip(); e.preventDefault(); }
      else if (canEnter() && !dive.active) { enterDive(); e.preventDefault(); }
    } else if (e.code === 'Escape' || e.code === 'Backspace') {
      if (journey.active) journey.cancel();
      else if (dive.active) backToToday();
    }
  });

  // --- motifs: label-map hit test, hover outline, info card on CLICK -------
  // (all per artwork: the focused one supplies motifs, label map and contours)
  const card = new InfoCard(hud.root, controls.target.motifs);
  let hoverId = -1;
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
    hoverId = id;
    if (!focused && card.index >= 0) card.show(-1);
    // hovering only outlines a figure; the card opens when it is clicked
    const shown = card.index >= 0 ? card.index : id;
    art.highlight.show(shown);
    art.highlight.update(dt, renderer);
    art.uniforms.uHighlightId.value = shown + 1;
    art.uniforms.uHighlightAmt.value = art.highlight.opacity;
    card.setReticle(px, py, 0, id >= 0);
    return { hover: id, active: card.index };
  };

  // Clicks: in the hall, clicking an artwork (canvas, frame or wall label)
  // takes you to it; in focus mode, clicking a figure opens its card.
  const artOf = (o) => { while (o) { const a = artworks.find((x) => x.group === o); if (a) return a; o = o.parent; } return null; };
  renderer.domElement.addEventListener('click', (e) => {
    if (controls.mode === 'focus') {
      if (tour) { tour.click(); return; }
      if (story) { story.next(); return; }
      if (dive.active || journey.active) return;
      card.dismissed = undefined;
      card.show(hoverId);
      return;
    }
    if (controls.mode !== 'walk' || e.target.closest?.('.hotspot, .story-panel')) return;   // (i) icons / panel are not clicks on the scene
    const ndc = controls.locked ? new THREE.Vector2(0, 0)
      : new THREE.Vector2((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    raycaster.far = 14;
    // walls take part in the test: a statue behind a wall is not clickable through it
    const hit = raycaster.intersectObjects([...artworks.map((a) => a.group), room], true)[0];
    raycaster.far = Infinity;
    const a = hit && artOf(hit.object);
    if (a) controls.enterFocus(a);
  });

  const resize = () => {
    const v = renderer.getDrawingBufferSize(new THREE.Vector2());
    for (const a of artworks) {
      if (a.stagesState !== 'ready') continue;
      a.uniforms.uResolution.value.copy(v);
      a.portal.setSize(v.x, v.y);
    }
    director.setSize(v.x, v.y);
  };
  resize();
  window.addEventListener('resize', resize);

  // Switching artworks: only the focused one carries the time-travel material.
  controls.addEventListener('targetchange', async (e) => {
    const a = e.detail;
    endStory();
    endTour();
    if (dive.active || director.state) { dive.set(0); for (const o of paintings) director.reset(o); }
    journey.cancel();
    card.show(-1);
    if (isSculpture(a)) {
      for (const o of artworks) if (o !== a) o.deactivate();
      a.activate();
      return;
    }
    diveUi.setYear(periodOf(a));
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
  });

  const minimap = new Minimap(hud.root, artworks, (a) => controls.teleportTo(a));
  // (i) hotspots beside every work + the story panel they open (src/ui/hotspots.js, storyPanel.js)
  const storyPanel = new StoryPanel(hud.root, { goTo: (a) => controls.enterFocus(a), menu: hud.menu });
  const hotspots = new Hotspots(hud.root, {
    camera, controls, artworks, occluder: room, panel: storyPanel, menu: hud.menu,
    busy: () => !!(tour || story || dive.active || journey.active),
  });

  // --- the title menu: loading screen first, then the way in -----------------
  const menu = hud.menu;
  hud.progress(1);
  // a slow look along the hall behind the menu, until the visit begins
  const attract = { on: true, t: 0, settle: 0 };
  menu.ready(artworks, {
    onStart: (first) => { if (first && attract.on) { attract.on = false; attract.settle = 1; } },
    onPick: (a) => { attract.on = false; attract.settle = 0; controls.teleportTo(a); },
  });
  // Esc in the hall (pointer already free, nothing else open) brings the menu back
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || menu.isOpen || controls.mode !== 'walk' || controls.locked || tour || story || dive.active) return;
    menu.open();
  });
  // automated browsers (the test suite) go straight in; ?menu=1 forces the menu
  const q = new URLSearchParams(location.search);
  if (q.get('menu') === '0' || (navigator.webdriver && q.get('menu') !== '1')) { attract.on = false; menu.close(); }

  const timer = new THREE.Timer();
  timer.connect(document);
  const state = { stage: null };
  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.1);
    if (menu.isOpen) controls.keys.clear();
    if (attract.on && controls.mode === 'walk') {
      attract.t += dt;
      controls.yaw = 0.16 + Math.sin(attract.t * 0.09) * 0.07;
      controls.pitch = 0.04 + Math.sin(attract.t * 0.06) * 0.015;
    } else if (attract.settle > 0 && controls.mode === 'walk') {
      attract.settle = Math.max(0, attract.settle - dt * 0.7);
      controls.yaw *= 1 - Math.min(1, dt * 2.2); controls.pitch *= 1 - Math.min(1, dt * 2.2);
    }
    controls.update(dt);
    hotspots.update(dt);
    slider.update(dt);
    const art = controls.target;
    if (isSculpture(art)) {
      // --- a sculpture: the tour owns camera and light while it is in focus
      if (isFocused()) {
        if (!tour) {
          const st = new SculptureTour(art, { camera, controls, lights, ui: storyUi, dom: renderer.domElement });
          if (st.ok) { tour = st; tour.start(); document.body.classList.add('story', 'sculpture'); }
        }
        tour?.update(dt);
      } else {
        endTour();
        lights.setShadowTarget(controls.mode === 'walk' ? controls.pickArtwork() : art);
      }
      offAxis.release();
      document.body.classList.remove('diving');
      minimap.update(controls.position.x, controls.position.z, controls.yaw, controls.mode === 'walk' ? -1 : artworks.indexOf(art));
      renderer.render(scene, camera);
      debugHud.tick();
      return;
    }
    lights.setShadowTarget(controls.mode === 'walk' ? controls.pickArtwork() : art);
    minimap.update(controls.position.x, controls.position.z, controls.yaw, controls.mode === 'walk' ? -1 : artworks.indexOf(art));
    const ready = art.stagesState === 'ready';
    const focused = isFocused() && ready;
    if (pendingJourney && focused) { pendingJourney = false; startJourney(); }
    const h = head.update(dt, focused);
    const jt = journey.update(dt);
    if (jt !== null) time.set(jt, 'auto');
    else if (h.timeDelta && !dive.active) time.nudge(h.timeDelta, 'lean');
    time.update(dt);
    dive.update(dt);
    const diving = focused && dive.active;
    document.body.classList.toggle('diving', diving || journey.active);
    diveUi.update({
      focused, canEnter: canEnter(), diving, inside: diving && director.state?.inside, journey: journey.active,
    });
    state.dive = dive.value;
    if (diving) {
      // --- the cinematic: camera, lights, layers and atmosphere by the director
      updateMotifs(dt, false, art);
      state.stage = applyTime(art.uniforms, time.value);
      const st = director.update(dt, art, dive.value, h.eye);
      if (!story && st.inside && dive.target === 1 && dive.value > 0.97) {
        const sp = new StoryPlayer(art, { director, camera, renderer, post: director.post, tracker, ui: storyUi });
        if (sp.ok) { story = sp; story.start(); document.body.classList.add('story'); }
      } else if (story && (dive.target === 0 || dive.value < 0.9)) endStory();
      story?.update(dt);
      director.render(art);
    } else {
      endStory();
      if (director.state) director.reset(art);
      if (focused) {
        const fp = controls.focusPose;
        offAxis.screenDist = fp.distance;
        offAxis.apply(fp.position, fp.yaw, h.eye);
      } else offAxis.release();
      if (ready) {
        fxUi.update(dt, { focused: focused && !story && !isSculpture(art), art, paintings, pointer, W: window.innerWidth, H: window.innerHeight });
        state.motif = updateMotifs(dt, focused, art);
        const st = applyTime(art.uniforms, time.value);
        state.stage = st;
        if (st.sceneMix > 0) {
          art.portal.setSeparation(st.separation);
          art.portal.render(renderer, camera);
        }
      }
      renderer.render(scene, camera);
    }

    debugHud.setStage(segmentAt(time.value).nearest);
    debugHud.tick();
    if (debugHud.visible) {
      const p = head.pose;
      debugHud.setTracker([
        `${tracker.method} · ${tracker.state}${head.calibrating ? ' · calibrating' : ''}`,
        head.calibrator.calibrated ? `lean: ${head.lean.state}${p ? ` · scale ${p.scale.toFixed(2)}` : ''}` : '',
        p ? `x ${p.x.toFixed(2)} y ${p.y.toFixed(2)} (face widths)` : '',
        `parallax: ${h.source} · detect ${debugHud.trackerMs?.toFixed?.(1) ?? '–'} ms`,
        dive.active ? `dive ${dive.value.toFixed(2)} · ${art.tipRoom ? 'TIP room' : 'multiplane'}${director.state?.inside ? ' · inside' : ''}` : '',
        art.manifest?.light ? `light source (CC + moments): ${art.manifest.light.x.toFixed(2)}, ${art.manifest.light.y.toFixed(2)}${art.manifest.light.strength ? '' : ' · too dim, no rays'}` : '',
      ].filter(Boolean).join('\n'));
      if (tracker.video) debugHud.drawCamera(tracker.video, debugHud.lastFace);
    }
  });

  // Small debug/test API (used by Playwright).
  window.__prado = {
    ready: true, scene, camera, renderer, controls, artworks, THREE, cv,
    labelLayout, debugHud, time, state, tracker, head, offAxis, card, pointer, lights, minimap, menu, hotspots, storyPanel,
    // the focused artwork and its per-artwork data
    get painting() { return controls.target; },
    get stages() { return controls.target.stages; },
    get manifest() { return controls.target.manifest; },
    get portal() { return controls.target.portal; },
    get uniforms() { return controls.target.uniforms; },
    get motifs() { return controls.target.motifs; },
    get contours() { return controls.target.contours; },
    dive, journey, director, diveUi, get story() { return story; }, get tour() { return tour; }, sculptures, paintings,
    /** Jump instantly to time t (tests/screenshots). */
    setTime(t) { time.set(t, 'api'); time.value = time.target; },
    /** Jump instantly to dive value d (tests/screenshots; needs focus and t = 1). */
    setDive(d) { dive.set(d); },
  };
}

boot().catch((err) => {
  console.error(err);
  const el = document.querySelector('.loader-step');
  if (el) el.textContent = `Error: ${err.message}`;
});
