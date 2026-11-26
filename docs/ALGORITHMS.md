# Algorithms — feature → OpenCV function(s) → purpose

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
| **Background plate** | `pyrDown`/`pyrUp` push-pull (normalised convolution), **`inpaint(INPAINT_TELEA)`** on the seam band | Fills the holes the figures leave: smooth pyramid fill inside large holes, Telea fast-marching inpainting along the borders to continue the surrounding texture | O | `pushPullFill`, `inpaintBackground` |
| Motif label map | `setTo(label, mask)` | One byte per pixel = which motif it belongs to (hit-testing + highlight glow) | O | `extractLayers` |
| Mask check image | `threshold`, `subtract`, `findContours`, `drawContours`, `polylines`, `addWeighted` | `docs/img/mask-overlay-<id>.jpg`: computed masks vs. the initial polygons, for visual verification | O | `tools/build-derived.mjs` |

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

## Test fixtures

| Feature | Tool | Purpose |
|---|---|---|
| Fake webcam clip | `sharp` crop/resize of Velázquez's face **from the painting**, RGB→YUV 4:2:0 | `tests/e2e/fixtures/face.y4m` for Chromium's `--use-file-for-fake-video-capture` (neutral → sway → lean in → lean back) |
