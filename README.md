# Prado 3D — Time Travel Through the Prado

An interactive museum experience built for an Image Processing course. Walk through a
procedural gallery hall with six public-domain paintings, and two sculpture rooms with five real 3D scans:

| # | Artwork | Where |
|---|---|---|
| 1 | Diego Velázquez, *Las Meninas*, 1656 | end wall (centrepiece) |
| 2 | Francisco de Goya, *The 3rd of May 1808 in Madrid*, 1814 | left long wall |
| 3 | Diego Velázquez, *The Surrender of Breda (Las lanzas)*, 1634–35 | right long wall, facing Goya |
| 4 | Francisco de Goya, *Saturn* (Black Paintings), c. 1820–23 | small dark alcove |
| 5 | Francisco de Goya, *The Dog* (Black Paintings), c. 1820–23 | alcove side wall |
| 6 | Fra Angelico, *The Annunciation*, c. 1425–26 | right long wall |
| 7 | *Venus de Milo* (Aphrodite of Milos), c. 150–125 BC, plaster cast | sculpture court (door in the left wall) |
| 8 | Hiram Powers, *The Greek Slave*, plaster model, 1843 | sculpture court |
| 9 | Michelangelo, *The Dying Slave*, c. 1513–16, plaster cast | Prisoners' room (door in the court's north wall) |
| 10 | Michelangelo, *The Young Slave*, c. 1525–30, plaster cast (unfinished original) | Prisoners' room |
| 11 | Michelangelo, *The Bearded Slave*, c. 1525–30, plaster cast (unfinished original) | Prisoners' room |

Paintings tell their meaning with an animated narration once you are inside them. The
sculptures have a different kind of telling: a **narrated walk around the statue**. The court
goes dark, one raking light circles the figure and pulls the form out of the shadow, and the
camera moves from beat to beat (drag to walk round yourself, wheel to step closer).
In the Prisoners' room one beat per statue tells **how it was carved**: a plain block of
marble appears around the figure and a cut moves through it from front to back, following
Vasari's image of a model lifted out of draining water. For the two unfinished Prisoners the
cut stops where Michelangelo stopped. The block is a box around the scan's bounds, and the
cut is a clipping plane; no figure geometry is generated.

In front of each painting you can travel back in time, from today's varnished surface to a
layered scene you look into by moving your head, and then **step inside the painting** in a
short animated sequence. Every effect is driven by **classical image processing with
OpenCV.js**. There is no deep learning, no model training and no generated images.

The algorithm table is in [`docs/ALGORITHMS.md`](docs/ALGORITHMS.md). Sources and licences
are in [`assets/CREDITS.md`](assets/CREDITS.md).

## Run it

Requirements: Node 20+ (developed on Node 24). A webcam is optional.

```bash
npm install
npm run dev            # http://localhost:5173
```

Everything needed is in the repo: the four reproductions, every precomputed image and a local
copy of OpenCV.js. To regenerate them:

```bash
npm run fetch:artwork -- <id>              # one reproduction from Wikimedia Commons (ids in assets/artworks.json)
npm run build:derived -- --art=<id>        # k-means, underdrawing, GrabCut layers, plate, light source, TIP room
npm run build:all                          # fetch + derive all four (~4 min)
npm run vendor:opencv                      # copies opencv.js into public/vendor + downloads the Haar cascade
npm run build && npm run preview           # production build
```

`build:derived` accepts `--only=kmeans,sketch,layers,light,tip` to rerun single steps.

## Controls

The screen shows no key hints: the visit opens on a **title menu** (it is also the loading
screen) with *Begin the visit*, *The works* (the catalogue by room — click a work to walk to it),
*About* and the language. The museum's name in the top-left opens it again, as does **Esc** in
the hall once the pointer is free. Automated browsers skip it (`?menu=1` forces it, `?menu=0`
hides it). The keys below all still work.

| | |
|---|---|
| Click + **WASD** / arrows, mouse | walk and look (pointer lock) |
| **Click** an artwork, its frame or its wall label (or **F**) | go to it: **focus mode** (it starts at "today"); walking close does nothing |
| **1 – 9**, the floor plan (bottom left, roman numerals) or the menu's catalogue | teleport to an artwork and focus it |
| Click a **sculpture** | narrated tour around it: → / ← / click step, drag orbits, wheel zooms, Esc leaves |
| **Esc / S** | leave focus mode |
| Slider, mouse **wheel**, **Q / E** | move through time: Today → Original colours (simulation) → Painting in reverse → Underdrawing → the painting's year |
| **Enter / Space** or **"1656'ya gir"** (at the end of the slider) | dive into the painting (~6 s) |
| **Esc / Backspace** or **"Bugüne dön"** | play the dive back and return to today |
| **J** or **Auto journey** | demo: all stages with captions (~16 s), then the dive. Space skips a stage, Esc cancels |
| **Head tracking** button | starts the webcam, then stand neutral for 2 s to calibrate |
| Lean in / lean back | travel toward the past / return to today |
| Move your head (or the mouse without a camera) | parallax, also inside the painting |
| Hover a figure / **click** it | contour highlight / info card |
| **C** | recalibrate |
| **D** (or the **CV** button) | CV debug HUD with the intermediate images and their OpenCV calls |
| **English / Türkçe** (top right or menu) | language (Turkish is the default) |
| `?tracker=skin` | model-free fallback tracker instead of the Haar cascade |
| `?quality=low` | no shadow maps, pixel ratio 1 (weak GPUs) |

Without a camera, or if permission is denied, everything still works with the mouse, wheel,
keys and slider.

## How it works (short)

Time travel, the same pipeline for every artwork:

1. **Today**: CLAHE on the L channel of Lab plus a high-pass term brings out the surface texture.
2. **Original colours (simulation)**: a partial gray-world correction of a\*/b\* in Lab removes the
   yellow varnish cast. This is an illustration, *not* the real original.
3. **Painting in reverse**: bilateral smoothing + `cv.kmeans` at k = 64 → 16 → 8 → 4.
4. **Underdrawing**: Canny ∪ Zhang–Suen-thinned Sobel ridges, drawn stroke by stroke in an order
   derived from `cv.findContours`.
5. **Layers**: figures cut out with `cv.grabCut` (initialised from rough polygons in each
   artwork's `motifs.json`), the background filled with push-pull + mirrored detail + `cv.inpaint`.
   The layers sit at different depths behind the canvas, so head motion gives true parallax.

The dive into the painting (a second value `dive` ∈ [0, 1], independent of time):

- The gallery lights fade, and the camera dollies toward the canvas with a dolly-zoom that keeps
  the middle ground framed. When the canvas fills the screen, a warm flash and dust streaks
  mark the crossing. From then on the painting's world is rendered full-screen with the main
  camera.
- **Multiplane** (3rd of May, Breda, Saturn): the GrabCut layers at believable depths. The plate is
  scaled so it always covers the view.
- **Tour Into the Picture** (Las Meninas): a real 3D room. Vanishing point from `HoughLinesP` +
  RANSAC, five planes rectified with `getPerspectiveTransform` + `warpPerspective` and filled in
  rectified space. Each figure is a billboard at the depth of its floor contact point
  (depth ∝ 1 / (y − y_horizon)).
- Inside, the scene is alive: candlelight flicker, film grain, slow drift, ≤ 0.4 % breathing,
  floating dust with parallax, and god rays from the painting's light source. The light source
  is found with threshold + `connectedComponentsWithStats` + `moments`.

Once inside, each painting has its own **interactive meaning experience**:
*Las Meninas* — you stand where the king and queen stand. The figures' gaze lines follow you,
and with the camera on, the mirror shows *you*. *3rd of May* — you hold the lantern in the
dark. The rifle lines found by `HoughLinesP` all lock onto the man in white, and the soldiers
never get a face. *Breda* — the upright Spanish lances vs. the few tilted Dutch pikes (Hough
lines + a tilt histogram), and a spotlight on the key. *Saturn* — search the darkness with a
torch until you find the face.

Head tracking runs in a Web Worker at about 15 Hz on 320×240 frames. The pipeline is Haar
cascade → 2 s calibration → One Euro filter → off-axis camera and lean controller.

## Project layout

```
src/cv/          OpenCV loader, Mat helpers (scope/auto-delete, cloneMat, masked copies, polygon masks)
src/gallery/     scene, hall + sculpture court (room.js), lights (shadow budget), registry, artwork, sculpture, controls,
                 off-axis camera, layer portal, motif highlight
src/dive/        diveMath (pure geometry/timing), diveValue, diveDirector, atmosphere (dust,
                 candle), postfx (god rays, flash, grain, vignette), tipRoom, autoJourney
src/vision/      stages/{restore,kmeans,sketch}, layers (GrabCut/plate), motifs, margins,
                 lightSource, vanishingPoint, tip (TIP geometry), tipRectify,
                 headTracker + trackerWorker (Haar), fallbackTracker (skin), calibration, oneEuro
src/timeline/    time value, transitions (pure), painting shader
src/story/       storyPlayer (narration inside a painting), sculptureTour (orbit, raking light, block cut)
src/ui/          i18n (TR/EN), HUD, slider, info card, calibration overlay, CV debug HUD, minimap, dive UI
assets/          artworks.json (registry), artworks/<id>/{painting.jpg, motifs.json, derived/}, CREDITS.md
                 sculptures.json (court + tour beats), sculptures/<id>/model.{glb,mesh} (3D scans)
public/          vendored opencv.js, Haar cascade XML, Draco decoder (three.js)
tools/           convert-stl (STL scan → compact .mesh), fetch-artwork, build-derived, build-all, vendor-opencv, make-face-video, screenshot
tests/unit/      Vitest (geometry, filters, calibration, dive math, TIP, RANSAC, light source, masks …)
tests/e2e/       Playwright (gallery, hall, every artwork, stages, dive, head tracking, motifs)
docs/            ALGORITHMS.md, img/ (mask overlays, vp-overlay, plate before/after)
```

## Tests

```bash
npm test                          # unit tests (Vitest), incl. OpenCV on synthetic images
npm run make:face-video           # once: builds tests/e2e/fixtures/face.y4m (git-ignored)
npm run test:e2e                  # Playwright + Chromium + fake webcam; reuses a running dev server
```

The e2e suite takes screenshots of every artwork at t = 0 / 0.5 / 1 and dive = 0 / 0.25 / 0.5 /
0.75 / 1. It also captures the stages, the parallax views, the hall and the motif cards, all in
`tests/e2e/__screens__/`. The fake webcam clip uses Velázquez's own face cropped **from the
public-domain painting**. No photos of real people are used.

> Headless Chromium renders WebGL in software (SwiftShader), and it is fragment-bound: the
> suite uses a 960×600 viewport, and the head-tracking test uses `?quality=low` and a tiny
> viewport so the tracker worker gets CPU time. With a real GPU none of this is needed.

## Design decisions and limitations

- **OpenCV.js 4.12** (`@techstark/opencv-js@4.12.0-release.1`). The 5.0 build dropped
  `CascadeClassifier`. In 4.12, `Mat.clone()` returns a header that *shares* the pixel buffer,
  so `cloneMat()` (`mat_clone`) is used everywhere. Masked writes go through small JS helpers,
  because `copyTo(dst, mask)` on such shared Mats wrote into the source.
- The heavy stages (k-means, GrabCut, plates, TIP rectification) are **precomputed** by
  `tools/build-derived.mjs` with the same modules the browser uses.
- **Las Meninas' vanishing point**: its receding edges are dark and few, so RANSAC finds only 5
  supporting segments (it needs 8). The hand-placed hint, read from the ceiling/right-wall
  junction lines, is used, and `docs/img/vp-overlay.jpg` shows both. The **room depth** (back wall
  ≈ 12 m behind the canvas) is art-directed and plausible, not metric. The left wall is hidden
  behind the big canvas, so it is filled with the mirrored right wall.
- Filled plates are plausible, not true. They are only seen in slivers behind moving figures,
  and the before/after images are in `docs/img/plate-before-after-*.jpg`.
- Inside the multiplane dive the view is limited to the painting's width at the middle layer.
  Tall pictures are cropped vertically, and `dive.focus` chooses the region.
- The motif polygons were placed by reading each painting on a coordinate grid. GrabCut computes
  the final masks (`docs/img/mask-overlay-<id>.jpg`).

## Facts to double-check before presenting

museodelprado.es refuses automated requests, so catalogue data could not be read from it. The
inventory numbers and sizes below come from Wikidata and are marked `verify` in
`assets/artworks.json`.

- *Las Meninas* P001174, 318 × 276 cm. The Prado is reported to list 320.5 × 281.5 cm.
- *3rd of May* P000749, 268 × 347 cm. *Breda* P001172, 307 × 367 cm. *Saturn* P000763,
  143.5 × 81.4 cm (≈ 81.5 cm width on the Prado's site); dated 1820–1823, mural transferred to canvas.
- Las Meninas: the Cross of Santiago was added after 1659; who painted it is debated. Mari Bárbola
  "German-born", Nicolasito "Italian-born".
- 3rd of May: the stigma-like mark on the right palm of the man in white; the kneeling figure as
  a friar.
- Breda: the horse described as Spinola's.
- Saturn: transfer to canvas c. 1874–78 (Martínez Cubells), at the Prado since 1881 (d'Erlanger gift);
  painted in the dining room of the Quinta del Sordo (reveal text in the torch experience).
- Sculpture heights (`assets/sculptures.json`, `verify`): Venus de Milo 202 cm (Louvre's figure for the
  marble), Prisoners 228 / 256 / 259 cm (SMK's catalogue heights for the casts), Greek Slave model ≈ 167 cm (the scan's own extent, 66 in). The Smithsonian scan's rights text
  could not be fetched automatically (HTTP 403); check it says CC0 before redistributing.
- The reproductions' aspect ratios differ from the catalogue sizes by 1.4 % (Breda) and 4 %
  (Saturn). The app keeps each image's own ratio at the real height.
