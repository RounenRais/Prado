# Project: Prado 3D — "Time Travel Through Las Meninas"

## Context
I'm a student building a course project for an Image Processing class. Build an interactive web museum experience around Velázquez's *Las Meninas* (1656, Museo del Prado). The user explores a small, elegant 3D gallery, looks at the painting, and uses their webcam (head tracking) to (a) get a "screen as a window" parallax effect and (b) travel back in time through the painting's history via image-processing-driven animations. The project must clearly showcase classical image processing techniques. It should feel magical in a live demo.

## HARD CONSTRAINTS (read carefully)
1. NO YOLO or any deep-learning detector. NO model training. NO custom ML. Only classical image processing / computer vision via OpenCV.js.
2. A pre-trained classical Haar cascade (Viola–Jones) is allowed for face detection ONLY. Isolate it in `src/vision/headTracker.js` behind a small interface, and ALSO implement a fallback tracker (HSV skin-color segmentation + largest contour + frame differencing) that can be switched on with a flag, in case Haar is not acceptable.
3. NO AI-GENERATED IMAGES anywhere, ever. The painting must be a real public-domain reproduction (Velázquez died in 1660). Download the highest-resolution version from Wikimedia Commons (search "Las Meninas" file on commons.wikimedia.org) or another legitimately public-domain source. If you cannot download it (network restrictions), STOP and tell me the exact path where I should place the file (`assets/paintings/las-meninas.jpg`). Never substitute generated or placeholder art. Record source URL and license in `assets/CREDITS.md`.
4. Everything else visual (walls, parquet floor, frame, lights) must be built procedurally in three.js (geometry, canvas-generated noise textures, shaders) or use CC0 textures (Poly Haven / ambientCG) with credit in CREDITS.md.
5. Every derived image (underdrawing sketch, color-quantized layers, figure masks, inpainted background) must be COMPUTED from the real painting by image-processing algorithms, either at runtime or by an offline script in `tools/`. Never hand-painted or AI-made.
6. Stack: plain JavaScript (ES modules), Vite, three.js, `@techstark/opencv-js` (vendor/bundle locally, do not depend on a CDN at runtime). Webcam via getUserMedia (localhost is fine). Everything must degrade gracefully: with no camera or no permission, mouse + keyboard + on-screen slider fully work.

## The experience
A continuous time value t ∈ [0, 1] drives shader-based cross-fades between stages. t=0 is "today", t=1 is "1656, the painting's world".

- Stage 0 — Today: painting as photographed; subtle varnish/craquelure feel (e.g., high-pass/texture emphasis via CLAHE on the L channel).
- Stage 1 — Original colors: SIMULATED removal of yellowed varnish (gray-world / per-channel gain correction in LAB, mild contrast restoration). Label it "simulation" in the UI; do not claim it is the real original.
- Stage 2 — Painting in reverse: K-means color quantization (cv.kmeans) at decreasing k (e.g., 64 → 16 → 8 → 4) combined with bilateral/median smoothing, so the painting "un-paints" itself into color masses.
- Stage 3 — Underdrawing: Canny/Sobel edge map with morphological thinning, revealed progressively as animated strokes (e.g., ordered by connected components via cv.findContours) over a procedurally generated canvas-weave texture.
- Stage 4 — 1656 layered scene: foreground / mid / background layers extracted from the painting itself that separate in depth and respond to head parallax (see Layer extraction).

### Layer extraction (no ML)
Define rough polygons per figure/object in `assets/motifs/las-meninas.json` (normalized 0–1 coordinates): Infanta Margarita Teresa, the two meninas, Velázquez at his easel, the dwarfs Maribarbola and Nicolasito Pertusato with the mastiff, Marcela de Ulloa and the guardadamas, José Nieto in the doorway, the mirror, the back of the large canvas. Refine each region with `cv.grabCut` (mask/rect init), feather edges, and fill the holes left in the background with `cv.inpaint` (Telea or Navier-Stokes). IMPORTANT: view the painting image yourself (Read tool on the image) to place polygons accurately, then verify by rendering a mask overlay screenshot and fixing misalignments.

### Head tracking and control
- Face center x/y → off-axis (asymmetric frustum) camera so the screen behaves like a window into the gallery and the painting layers shift with correct parallax.
- Smooth with a One Euro filter (or Kalman via cv.KalmanFilter). Run detection at ~15 Hz on a downscaled grayscale frame, in a Web Worker if feasible.
- Calibration at start: "Stand neutral for 2 seconds" → store baseline face size and center.
- Leaning in (face width ratio above baseline) moves t toward 1 (travel back in time); leaning back returns toward 0. Use a deadzone and hysteresis so it doesn't jitter.
- Fallbacks: on-screen time slider, mouse wheel, Q/E keys.

### Motifs (historical hotspots)
Each motif in the JSON: `{ id, name_tr, name_en, polygon, blurb_tr, blurb_en }`. When the center reticle rests on a motif for ~1 second, highlight its contour (derive it from the mask via cv.findContours) and show an info card. Content must be FACTUAL and concise. Do not invent claims; if unsure, leave a `// VERIFY` comment and tell me. Include at least: the mirror reflecting Philip IV and Mariana of Austria, Velázquez's self-portrait and the Cross of Santiago, the Infanta, the meninas, the dwarfs and the mastiff, the figure in the doorway, the large canvas seen from behind.

### Gallery
A simple, elegant museum room: procedural walls, parquet floor, frame geometry around the painting, warm spotlights, soft shadows. Keep the painting at its real aspect ratio (approx. 318 × 276 cm). WASD + mouse-look (pointer lock) or click-to-focus; approaching the painting enters "focus mode" where time travel is active.

### CV Debug HUD (toggle with the D key)
Show the live webcam preview with the detected face box, tracker state, FPS, and thumbnails of the intermediate images for the current stage (edge map, k-means result, masks), each captioned with the OpenCV functions used. This is for demonstrating the course techniques.

## Stretch goals (ask me before starting any of these)
AR recognition mode: the user holds a printed or on-screen Las Meninas up to the webcam; ORB/AKAZE features + BFMatcher with ratio test + `cv.findHomography` (RANSAC) → overlay motif labels on the live feed.

## Engineering requirements
- Dispose every `cv.Mat` / `cv.MatVector` (avoid memory leaks). Wrap OpenCV usage in small helper modules.
- Analysis images downscaled to about 2048 px on the long side; heavy stage images precomputed at load with a progress bar, cached as textures; render at a smooth 60 fps.
- Small, commented modules with this structure:
  - `src/gallery/` (scene, room, painting, controls)
  - `src/vision/` (headTracker, fallbackTracker, stages: sketch/kmeans/restore, layers, motifs)
  - `src/timeline/` (time value, shaders, transitions)
  - `src/ui/` (info card, slider, debug HUD, TR/EN toggle)
  - `assets/` (paintings, motifs, CREDITS.md)
  - `tools/` (offline scripts)
  - `docs/ALGORITHMS.md`: a table of feature → OpenCV function(s) → purpose.
- UI language: Turkish by default, with an English toggle.

## Testing (you must verify your own work)
- Use Playwright with Chromium and a fake webcam (`--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-video-capture=<file>`) to exercise the head-tracking pipeline. If a face video can't be obtained legitimately, unit-test the tracker with a still face image and mock the stream.
- Take screenshots of every stage (t = 0, 0.25, 0.5, 0.75, 1) and of the parallax at different head positions, look at them yourself, and fix visual problems.
- Unit-test pure functions (filters, calibration math, mask utilities).

## Process
1. First reply with a short plan and the final file tree. Don't write code until I confirm.
2. Then build in phases, committing after each:
   (1) scaffold + gallery + painting;
   (2) stage image generation + debug view;
   (3) time-travel shader + slider;
   (4) head tracking + parallax + lean-in;
   (5) motifs;
   (6) polish + README with run instructions + `docs/ALGORITHMS.md`.
3. After each phase give me a 3–5 line summary and tell me exactly what to look at or try.
4. If something is blocked (network, missing asset, ambiguous requirement), ask me instead of faking it.