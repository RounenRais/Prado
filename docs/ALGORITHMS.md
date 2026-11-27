# Algorithms — feature → OpenCV function(s) → purpose

Applies to all four artworks (`assets/artworks.json`); per-artwork outputs live in
`assets/artworks/<id>/derived/` with a `manifest.json` that records the OpenCV calls and timings.

Every image shown in the app is either the real painting or **computed from it** by the
classical algorithms below. No deep learning, no training, no generated images.
The only pre-trained component is the Viola–Jones Haar cascade for face detection
(isolated in `src/vision/trackerWorker.js`; `?tracker=skin` replaces it with a model-free tracker).

Where it runs: **B** = in the browser at load / per frame, **O** = offline in
`tools/build-derived.mjs` (Node + the same OpenCV.js WASM and the same source modules).

## Painting stages (t = 0 → 1)

| Feature | OpenCV function(s) | Purpose | Where | Code |
|---|---|---|---|---|
| Analysis copy | `resize (INTER_AREA)` | Downscale the 3840 px reproduction to 2048 px on the long side (anti-aliased) | B, O | `src/cv/matUtils.js` `fitLongSide` |
| **Stage 0 – Today** | `cvtColor(RGB→Lab)`, `split`, `CLAHE(clip 1.6, 8×8).apply`, `GaussianBlur`, `addWeighted`, `merge`, `cvtColor(Lab→RGB)` | Contrast-limited adaptive histogram equalisation **on L only** + unsharp/high-pass so brushwork and craquelure read; colours untouched | B | `src/vision/stages/restore.js` `todayStage` |
| **Stage 1 – Original colours (SIMULATION)** | `cvtColor(RGB→Lab)`, `mean`, `Mat.convertTo` (per-channel gain/offset), histogram percentiles, `merge` | Partial **gray-world** correction of a\* and b\* (removes the yellow/brown cast of aged varnish), slight chroma gain, 0.5–99.5 % stretch of L. Labelled *simulation* in the UI | B | `restoreStage` |
| **Stage 2 – Painting in reverse** | `bilateralFilter` (1–4 passes), `cvtColor(RGB→Lab)`, `kmeans(k = 64/16/8/4, KMEANS_PP_CENTERS)`, nearest-centre labelling, `medianBlur` (on the label image), `cvtColor(Lab→RGB)` | Edge-preserving smoothing + colour quantisation; fewer colours = the picture "un-paints" into colour masses. k-means is fitted on a 360 px sample, every pixel is then assigned to its nearest centre. The median runs on lightness-ordered labels so no new colours appear | O | `src/vision/stages/kmeans.js` |
| **Stage 3 – Underdrawing: edges** | `cvtColor(→GRAY)`, `CLAHE(2.0)`, `bilateralFilter`, `Canny` (thresholds 0.67/1.33 × median), `Sobel` x/y + `magnitude` + `normalize`, `threshold` (strongest 6 %), **Zhang–Suen thinning**, `bitwise_or`, `connectedComponentsWithStats` | An edge sketch: Canny lines ∪ thinned Sobel ridges, specks removed. OpenCV.js has no `ximgproc.thinning`, so Zhang–Suen is implemented on the Mat buffer | O | `src/vision/stages/sketch.js` |
| **Stage 3 – Stroke order** | `findContours(RETR_LIST, CHAIN_APPROX_NONE)`, `erode` (grey min-filter), `dilate`, `GaussianBlur`, `merge` | Each contour gets a time slot ∝ √length (long outlines first); time advances along the contour points. The time map is spread with a min-filter so mip-mapping stays valid; the shader reveals a pixel when `time < progress` | O + shader | `sketchStage`, `strokeSchedule`, `src/timeline/paintingShader.js` |
| Canvas weave | – (procedural value noise / fBm) | Linen texture under the underdrawing | B | `src/gallery/proceduralTextures.js` `canvasWeave` |
| **Stage 4 – Figure masks** | `fillPoly` (polygon → trimap), `dilate` (probable-background band), `distanceTransform` (sure-foreground core), `circle` (seed scribbles), **`grabCut(GC_INIT_WITH_MASK, 5 iter)`**, `morphologyEx(OPEN/CLOSE)`, `connectedComponentsWithStats`, `floodFill` (hole filling), `resize` | Rough hand-placed polygons only *initialise* GrabCut; the final masks are computed (GMM colour models + graph cut). Falls back to the polygon if GrabCut keeps < 35 % of it | O | `src/vision/layers.js` `grabCutMotif` |
| Layer mattes | `erode` + `GaussianBlur`, `split`/`merge` (RGBA) | Feathered alpha for the foreground (layer 0) and middle (layer 1) planes | O | `featherMask`, `extractLayers` |
| **Background plate** | `pyrDown`/`pyrUp` push-pull (normalised convolution), `GaussianBlur` + **`distanceTransformWithLabels`** (mirrored detail), **`inpaint(INPAINT_TELEA)`** on the seam band, `copyMakeBorder(BORDER_REFLECT_101)` | Fills the holes the figures leave: smooth pyramid fill inside large holes; then the high-frequency detail (I − blur) of the known pixel mirrored across the nearest hole border (2q − p) is added back, so brushwork continues instead of a flat blob; Telea along the borders. The outer scan edge is replaced by a reflected interior so the plate can be shown with mirrored overscan | O | `pushPullFill`, `mirrorDetail`, `inpaintBackground`, `reflectBorder` |
| Motif label map | label written per motif mask (JS masked write, see notes) | One byte per pixel = which motif it belongs to (hit-testing + highlight glow) | O | `extractLayers` |
| Mask check image | `threshold`, `subtract`, `findContours`, `drawContours`, `polylines`, `addWeighted` | `docs/img/mask-overlay-<id>.jpg`: computed masks vs. the initial polygons, for visual verification | O | `tools/build-derived.mjs` |

## Getting the reproductions

| Feature | OpenCV function(s) | Purpose | Where | Code |
|---|---|---|---|---|
| Black scan margins | `cvtColor(→GRAY)`, `threshold`, `morphologyEx(OPEN 9×9)`, `boundingRect` (of the mask) | Content rectangle of a reproduction whose border may be black; cropped only if a real margin is found (none was, for the four files used) | O | `src/vision/margins.js`, `tools/fetch-artwork.mjs` |

## Diving into the painting

| Feature | OpenCV function(s) / method | Purpose | Where | Code |
|---|---|---|---|---|
| **Light source** (god-ray origin) | `cvtColor(→GRAY)`, `GaussianBlur`, `bitwise_and` (figures excluded, except motifs marked `emits_light`), `threshold` (top 1.5 % but ≥ 75 % of the max), `morphologyEx(OPEN, CLOSE)`, **`connectedComponentsWithStats`**, `mean`, **`moments`** | The brightest sizeable region's centroid: the doorway in *Las Meninas*, the lantern in *3rd of May*, the sky in *Breda*; *Saturn* has none (mean below 90 → no rays) | O | `src/vision/lightSource.js` |
| God rays | screen-space radial blur toward the projected light (32 samples, decay 0.955) | Shafts of light from the source found above | B (shader) | `src/dive/postfx.js` |
| **Line segments** | `CLAHE`, `GaussianBlur`, `Canny`, **`HoughLinesP`**; segments on figures removed (`bitwise_and` with an eroded non-figure mask) | Candidate room edges | O | `src/vision/vanishingPoint.js` `detectSegments` |
| **Vanishing point** | angle filter (drop |θ| < 12° and > 78°: those edges are parallel to the picture plane), **RANSAC** (hypothesis = intersection of two random segments inside the back wall; score = total length of segments whose direction points at it within 1.2°), weighted least squares on the inliers | One-point perspective centre. Accepted only with ≥ 8 inliers; on *Las Meninas* (dark, few receding edges) it finds 5, so the hand-placed hint is used — `docs/img/vp-overlay.jpg` shows both | O | `ransacVanishingPoint`, `refineLeastSquares` |
| Back wall | horizontal / vertical Hough segments voted in 2-px bins within ±2.5 % of each edge of `tip.backWall` | Snaps the rough inner rectangle to real edges | O | `refineBackWall` |
| **Box geometry** (Tour Into the Picture, Horry et al. 1997) | – (pure geometry) | Eye E = the focus pose. Back corners `E + λ_b(C − E)`; floor, ceiling, side walls each contain one back edge and the receding direction r = (VP − E)/|VP − E|. Everything reprojects onto the painting from E. λ_b is art-directed (room plausible, not metric) | B + O | `src/vision/tip.js` `tipGeometry` |
| **Plane rectification** | **`getPerspectiveTransform`** (image quad → plane rectangle), **`warpPerspective`** (painting, figure mask, "inside the image" mask) | A fronto-parallel texture per plane | O | `src/vision/tipRectify.js` |
| Hole filling in rectified space | push-pull + mirrored detail + `inpaint(TELEA)` (as the plate) | Floor/ceiling/wall textures are stationary once rectified, so they fill far better than in the perspective image. A plane with < 15 % known pixels (left wall, behind the big canvas) takes the mirrored, darkened opposite wall | O | `rectifyPlanes` |
| Plate from planes | `warpPerspective(WARP_INVERSE_MAP)` of each filled plane, `fillPoly` region masks | The new *Las Meninas* background plate (also used by the time-travel layers): `docs/img/plate-before-after-las-meninas.jpg` | O | `rectifyPlanes` |
| **Figure depth** (floor law) | ray–plane intersection | A figure whose feet touch the floor at image row y stands at λ = ((Q − E)·n)/((C − E)·n); with the eye on the VP axis this is λ = λ_b (y_b − y_h)/(y − y_h), i.e. **depth ∝ 1 / (y − y_horizon)** | B + O | `floorLambda`, `billboard` |
| Billboards | `compare (label == id)`, `boundingRect`, `erode` + `GaussianBlur` (matte), `split`/`merge` | One RGBA cut-out per figure, standing at its floor depth, parallel to the canvas | O + B | `cutFigures`, `src/dive/tipRoom.js` |
| Dive camera | – (pure) | Dolly from the focus distance D toward the canvas; inside-fov rule keeps the middle layer's width framed (dolly-zoom); the canvas fills the screen at the switch distance D·d_mid / (F(D + d_mid) − D), where the scene is drawn directly; the plate is scaled so it covers the end view | B | `src/dive/diveMath.js` |
| Atmosphere | – (procedural) | Candle flicker (3-octave smooth noise on exposure and warmth), film grain, drift, ≤ 0.4 % breathing, `THREE.Points` dust with perspective size | B | `src/dive/atmosphere.js`, `postfx.js` |

## Meaning experiences (inside the painting)

| Feature | OpenCV function(s) / method | Purpose | Where | Code |
|---|---|---|---|---|
| Rifles (*3rd of May*) | `CLAHE(1.0)`, `Canny(50/150)`, **`HoughLinesP`** inside the squad's barrel band, angle filter −15°…10° | 12 barrel segments; drawn in 3D from the squad layer and extended until they meet the man in white | O + B | `tools/build-derived.mjs --only=meaning`, `src/meaning/experiences.js` |
| Lances vs pikes (*Breda*) | same Hough, then tilt-from-vertical statistics (count, mean, s.d.) and a 3° histogram | Spanish side: 63 segments, mean tilt 2.7°; Dutch side: 7 segments, 13° — order vs. defeat, shown as lines and a chart | O + B | same |
| Lantern / torch / spotlight | screen-space darkness with up to two soft light pools (post pass) | You hold the lantern (*3rd of May*) or a torch (*Saturn*); the painting's own light (from the light-source detection) stays lit | B | `src/dive/postfx.js` |
| Gaze (*Las Meninas*) | – (annotated eye points on the TIP billboards) | Gaze lines from the figures who look out of the picture re-aim at the viewer every frame; the mirror shows the webcam image (warm, blurred "silvering" shader) | B | `Gaze` |

The low CLAHE clip limit matters: with the default contrast boost, Hough mostly finds the
±45° twill of the canvas weave instead of brush-painted lines.

## Head tracking and interaction

| Feature | OpenCV function(s) | Purpose | Where | Code |
|---|---|---|---|---|
| Face detection (default) | `cvtColor(RGBA→GRAY)`, `equalizeHist`, **`CascadeClassifier.detectMultiScale`** (Viola–Jones, `haarcascade_frontalface_default.xml`) | Largest face box on a 320×240 frame, ~15 Hz, in a Web Worker | B (worker) | `src/vision/trackerWorker.js` |
| Fallback tracker (`?tracker=skin`) | `cvtColor(RGB→HSV)`, `inRange` ×2 (red hue wraps), `absdiff` + `threshold` (frame differencing), `addWeighted` (motion history), `morphologyEx`, `findContours(RETR_EXTERNAL)`, `contourArea`, `boundingRect` | No trained model at all: skin pixels that moved recently → largest blob → trimmed to a face-like aspect | B (worker) | `src/vision/fallbackTracker.js` |
| Smoothing | – (One Euro filter) | Adaptive low-pass: no jitter when still, low lag when moving. (OpenCV.js 4.12 does not expose `KalmanFilter`.) | B | `src/vision/oneEuro.js` |
| Calibration | – (median over 2 s, stillness check) | Baseline face centre and width; restarts if the user moves or leans | B | `src/vision/calibration.js` |
| Lean → time | – (dead-zone + hysteresis state machine) | Face width / baseline > 1.10 → travel toward 1656; < 0.92 → back to today | B | `LeanController` |
| "Screen as a window" | – (off-axis / asymmetric frustum) | Head offset → eye position; frustum through a fixed virtual screen in the painting plane | B | `src/gallery/offAxis.js` |
| Motif highlight | `inRange` (label == id), **`findContours(RETR_EXTERNAL)`**, `approxPolyDP`, `contourArea` | Outline of the hovered motif, derived at runtime from its computed mask | B | `src/vision/motifs.js` |

## Notes on OpenCV.js 4.12

- `Mat.clone()` is bound to the C++ copy constructor: it returns a header that **shares** the
  pixel buffer. All copies use `cloneMat()` (`mat_clone`).
- Masked writes (`copyTo(dst, mask)`, `setTo(v, mask)`) are done in JS (`copyMasked`,
  `setMasked`) after they were seen writing into a Mat that shared memory with the destination.
- No `ximgproc.thinning` (Zhang–Suen implemented in JS), no `KalmanFilter` (One Euro filter).

## Test fixtures

| Feature | Tool | Purpose |
|---|---|---|
| Fake webcam clip | `sharp` crop/resize of Velázquez's face **from the painting**, RGB→YUV 4:2:0 | `tests/e2e/fixtures/face.y4m` for Chromium's `--use-file-for-fake-video-capture` (neutral → sway → lean in → lean back) |
