# Prado 3D — Time Travel Through *Las Meninas*

An interactive museum experience built for an Image Processing course. Walk into a small
procedural gallery and stand in front of Velázquez's *Las Meninas* (1656). Then travel back
in time through the painting, from today's varnished surface to a layered "1656" scene you
can look into by moving your head. Every effect is driven by **classical image processing
with OpenCV.js**. There is no deep learning, no model training and no generated images.

The algorithm table is in [`docs/ALGORITHMS.md`](docs/ALGORITHMS.md). Sources and licences
are in [`assets/CREDITS.md`](assets/CREDITS.md).

## Run it

Requirements: Node 20+ (developed on Node 24). A webcam is optional.

```bash
npm install
npm run dev            # http://localhost:5173
```

Everything needed is in the repo: the painting, the precomputed stage images and a local copy
of OpenCV.js. To regenerate them:

```bash
npm run fetch:artwork -- las-meninas   # Wikimedia Commons, public domain (add --full for the original)
npm run vendor:opencv       # copies opencv.js into public/vendor + downloads the Haar cascade
npm run build:derived -- --art=las-meninas   # k-means, underdrawing, GrabCut layers, inpainting (~30 s)
npm run build:all           # fetch + derive every artwork in assets/artworks.json
npm run build && npm run preview   # production build
```

## Controls

| | |
|---|---|
| Click + **WASD** / arrows, mouse | walk and look (pointer lock) |
| Walk toward the painting, **F** or double-click | enter **focus mode**; time travel is active there |
| **Esc / S** | leave focus mode |
| Slider, mouse **wheel**, **Q / E** | move through time: Today → Original colours (simulation) → Painting in reverse → Underdrawing → 1656 |
| **Head tracking** button | starts the webcam, then stand neutral for 2 s to calibrate |
| Lean in / lean back | travel toward 1656 / return to today |
| Move your head (or the mouse without a camera) | parallax: the painting is a window into the 1656 room |
| Rest the reticle (mouse or screen centre) on a figure ~1 s | contour highlight + info card |
| **C** | recalibrate |
| **D** (or the **CV** button) | CV debug HUD: camera, face box, tracker state, FPS, intermediate images with their OpenCV calls. While walking with a locked pointer, D strafes, so use the button |
| **TR / EN** | language (Turkish is the default) |
| `?tracker=skin` | use the model-free fallback tracker instead of the Haar cascade |

Without a camera, or if permission is denied, everything still works with the mouse, wheel,
keys and slider.

## How it works (short)

1. **Today**: CLAHE on the L channel of Lab plus a high-pass term brings out the surface texture.
2. **Original colours (simulation)**: a partial gray-world correction of a\*/b\* in Lab
   removes the yellow varnish cast; L is stretched. This is an illustration, *not* the real original.
3. **Painting in reverse**: bilateral smoothing + `cv.kmeans` at k = 64 → 16 → 8 → 4.
4. **Underdrawing**: Canny ∪ Zhang–Suen-thinned Sobel ridges. Strokes are drawn in an order
   derived from `cv.findContours`, over a procedural canvas weave.
5. **1656**: the figures are cut out with `cv.grabCut` (initialised from rough polygons in
   `assets/artworks/las-meninas/motifs.json`), and the background is filled with push-pull +
   `cv.inpaint`. The three layers sit at different depths behind the canvas and are rendered
   through a screen-space "portal", so head motion gives true parallax.

Head tracking runs in a Web Worker at about 15 Hz on 320×240 frames. The pipeline is Haar
cascade → 2 s calibration → One Euro filter → off-axis camera and lean controller.

## Project layout

```
src/cv/          OpenCV loader (browser), Mat helpers (scope/auto-delete, polygon masks)
src/gallery/     scene, room, registry, artwork (canvas + frame + plaque + per-artwork stages), controls, off-axis camera, layer portal, motif highlight
src/vision/      stages/{restore,kmeans,sketch}, layers (GrabCut/inpaint), motifs,
                 headTracker + trackerWorker (Haar), fallbackTracker (skin), calibration, oneEuro
src/timeline/    time value, transitions (pure), painting shader
src/ui/          i18n (TR/EN), HUD/loader, slider, info card, calibration overlay, CV debug HUD
assets/          artworks.json (registry), artworks/<id>/{painting.jpg, motifs.json, derived/}, CREDITS.md
public/          vendored opencv.js, Haar cascade XML
tools/           fetch-artwork, build-all, vendor-opencv, build-derived, make-face-video, screenshot
tests/unit/      Vitest (filters, calibration, lean, off-axis, masks, stages on synthetic images)
tests/e2e/       Playwright (gallery, all stages, head tracking with a fake webcam, motifs)
docs/            ALGORITHMS.md, img/mask-overlay-<id>.jpg
```

## Tests

```bash
npm test                          # unit tests (Vitest), incl. OpenCV stages on synthetic images
npm run make:face-video           # once: builds tests/e2e/fixtures/face.y4m (git-ignored)
npm run test:e2e                  # Playwright + Chromium + fake webcam; reuses a running dev server
```

The fake webcam clip uses Velázquez's own face cropped **from the public-domain painting**,
animated as neutral → sway → lean in → lean back. No photos of real people are used.
Screenshots of every stage, the parallax views and the motif cards are saved to
`tests/e2e/__screens__/`.

> Note: headless Chromium renders WebGL in software (SwiftShader) on the same CPU as the
> tracker worker. The head-tracking test therefore uses a small viewport while it tracks.
> With a real GPU this is not needed.

## Design decisions and limitations

- **OpenCV.js 4.12** (`@techstark/opencv-js@4.12.0-release.1`): the 5.0 build dropped
  `CascadeClassifier` and only ships the DNN face detector, which is not allowed here.
  4.12 has neither `ximgproc.thinning` nor `KalmanFilter`, so Zhang–Suen thinning and a
  One Euro filter are implemented in JS.
- The heavy stages (k-means, GrabCut, inpainting) are **precomputed** by `tools/build-derived.mjs`
  with the same modules the browser uses. The light stages (CLAHE, restoration) run live at load.
- The inpainted background is smooth rather than detailed inside the large holes. It is only
  seen in narrow slivers behind the shifting figures.
- The motif polygons were placed by reading the painting on a coordinate grid. GrabCut refines
  them, and `docs/img/mask-overlay-las-meninas.jpg` shows the result. Heads use small seed circles because
  they are thin protrusions of the polygons.

## Facts to double-check before presenting

- Wall label size: 318 × 276 cm is the commonly cited figure; the Prado lists 320.5 × 281.5 cm
  (`src/gallery/painting.js`, `// VERIFY`).
- Velázquez's Cross of Santiago: he was admitted to the Order in 1659, so it was added later.
  Who painted it, and whether before or after his death in 1660, is debated, so the blurb only
  says "later" (`assets/artworks/las-meninas/motifs.json`, `verify` field).
- Mari Bárbola as "German-born" and Nicolasito Pertusato as "Italian-born" are the usual
  descriptions; worth a quick check against the Prado's own text.
