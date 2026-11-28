# Credits & licences

## Painting
**Diego Velázquez, *Las Meninas* (La familia de Felipe IV), 1656.** Museo del Prado, Madrid.
Oil on canvas. Velázquez died in 1660, so the work is in the **public domain** worldwide.

- File: *Las Meninas, by Diego Velázquez, from Prado in Google Earth.jpg* (26065 × 30000 px)
- Source page: https://commons.wikimedia.org/wiki/File:Las_Meninas,_by_Diego_Vel%C3%A1zquez,_from_Prado_in_Google_Earth.jpg
- Original image credit (per Commons): "The Prado in Google Earth", 7th zoom level.
- Licence on Commons: **Public domain** (faithful reproduction of a 2D public-domain work, PD-Art).
- `assets/artworks/las-meninas/painting.jpg` is Wikimedia's own server-side 3840 px downscale of that file:
  https://upload.wikimedia.org/wikipedia/commons/thumb/3/31/Las_Meninas,_by_Diego_Vel%C3%A1zquez,_from_Prado_in_Google_Earth.jpg/3840px-Las_Meninas,_by_Diego_Vel%C3%A1zquez,_from_Prado_in_Google_Earth.jpg
- Fetched with `npm run fetch:artwork -- las-meninas` (`tools/fetch-artwork.mjs`).

**Francisco de Goya, *El 3 de mayo de 1808 en Madrid* ("Los fusilamientos"), 1814.** Museo del Prado (P000749*).
Oil on canvas, 268 × 347 cm*. Goya died in 1828: **public domain**.

- File: *El Tres de Mayo, by Francisco de Goya, from Prado in Google Earth.jpg* (30000 × 23131 px, W/H 1.2970 vs. 347/268 = 1.2948)
- Source page: https://commons.wikimedia.org/wiki/File:El_Tres_de_Mayo,_by_Francisco_de_Goya,_from_Prado_in_Google_Earth.jpg
- Licence on Commons: **Public domain** (PD-Art). Same Google Earth / Prado scan series as *Las Meninas*.
- `assets/artworks/goya-3-mayo/painting.jpg` is Wikimedia's 3840 px server-side downscale. The margin check
  (`src/vision/margins.js`: threshold + opening + `boundingRect`) found no black margins, so nothing was cropped.

**Diego Velázquez, *La rendición de Breda* ("Las lanzas"), 1634–1635.** Museo del Prado (P001172*).
Oil on canvas, 307 × 367 cm*. **Public domain**.

- File: *Velazquez-The Surrender of Breda.jpg* (3051 × 2516 px, W/H 1.2126 vs. 367/307 = 1.1954: the reproduction is
  about 1.4 % wider than the catalogue ratio; the app keeps the image's own ratio so nothing is stretched)
- Source page: https://commons.wikimedia.org/wiki/File:Velazquez-The_Surrender_of_Breda.jpg
- Licence on Commons: **Public domain** (PD-Art). It was the highest-resolution full reproduction found on Commons.
- `assets/artworks/breda/painting.jpg` is the original file re-encoded as JPEG q92 (9.3 → 2.6 MB), same pixel dimensions.

**Francisco de Goya, *Saturno* ("Saturn Devouring His Son"), c. 1820–1823**, one of the Black Paintings, mural
transferred to canvas. Museo del Prado (P000763*). 143.5 × 81.4 cm*. **Public domain**.

- File: *Francisco de Goya, Saturno devorando a su hijo (1819-1823).jpg* (1661 × 3051 px, W/H 0.5444 vs. 81.4/143.5 = 0.5672:
  the reproduction is about 4 % narrower than the catalogue ratio; the app keeps the image's own ratio)
- Source page: https://commons.wikimedia.org/wiki/File:Francisco_de_Goya,_Saturno_devorando_a_su_hijo_(1819-1823).jpg
- Licence on Commons: **Public domain** (PD-Art).
- `assets/artworks/saturn/painting.jpg` is the original file re-encoded as JPEG q92 (7.9 → 1.8 MB).

\* Inventory numbers and sizes are taken from **Wikidata** (P217 with collection = Museo del Prado; P2048/P2049):
Q1091086, Q1133420, Q1150997, Q208758. museodelprado.es refuses automated requests (HTTP 403), so they could not
be checked against the Prado's own pages; they are marked `verify` in `assets/artworks.json`.

## Sculptures (3D scans)
Both are photogrammetry/structured-light scans of **plaster casts**, used as scanned: the geometry is not
edited, smoothed or completed (no generated shapes). Only scale (to the real height) and orientation are set.

- **Venus de Milo (Aphrodite of Milos)**, c. 150–125 BC, attributed to Alexandros of Antioch; marble original in
  the Louvre. Scan of the plaster cast KAS434, Royal Cast Collection (Den Kongelige Afstøbningssamling),
  **SMK – National Gallery of Denmark**. Licence: **CC0 1.0** (SMK Open; stated on SMK's Sketchfab page).
  Source: https://api.smk.dk/api/v1/download-3d/h128nk52f_KAS434_small.stl (274,272 triangles).
  `assets/sculptures/venus-de-milo/model.mesh` is that STL with shared vertices welded and positions stored
  as 16-bit integers (`tools/convert-stl.mjs`); no triangle is added or removed.
- **The Greek Slave (model)**, Hiram Powers, 1843, plaster and metal pins, **Smithsonian American Art Museum**.
  Scan by Smithsonian 3D Digitization, file `greek-slave-plaster-cast-150k-2048-medium.glb` (Draco-compressed),
  https://3d-api.si.edu/content/document/3d_package:8edffe56-c358-4c3a-a61f-019f615ccef0/ . Smithsonian 3D
  models are released as **Smithsonian Open Access (CC0)**; the object page returned HTTP 403 to automated
  requests, so **verify** the rights text in a browser before redistributing.
- **Michelangelo, The Dying Slave** (c. 1513–16, Louvre), **The Young Slave** and **The Bearded Slave**
  (c. 1525–30, Galleria dell'Accademia, Florence): scans of the plaster casts KAS87, KAS2360 and KAS2359 in the
  Royal Cast Collection, **SMK – National Gallery of Denmark**. Licence: **Public Domain Mark 1.0** (SMK Open API,
  `public_domain: true`). Sources (the "small" STL of each, ~400k triangles):
  https://api.smk.dk/api/v1/download-3d/dv13zz66c_KAS87_small.stl ,
  https://api.smk.dk/api/v1/download-3d/8p58pj78x_KAS2360_small.stl ,
  https://api.smk.dk/api/v1/download-3d/70795d22k_KAS2359_small.stl ; converted with `tools/convert-stl.mjs` as above.
  The marble block shown in their tours is a plain box sized from each scan's bounds.
- The Draco decoder in `public/vendor/draco/` is copied from three.js (`examples/jsm/libs/draco/gltf`), Apache 2.0.

## Derived images
Everything in `assets/artworks/<id>/derived/` is computed from that artwork's painting by classical image-processing
algorithms (see `docs/ALGORITHMS.md`). Nothing is hand-painted or AI-generated. This includes the
rectified room planes and figure billboards of *Las Meninas* (`derived/tip/`), the background plates and the
light-source positions. The only hand-made inputs are the rough motif polygons/seeds and the TIP hints
(back-wall rectangle, vanishing-point hint, room depth) in each `motifs.json`, read off the paintings on a
coordinate grid.

## Gallery materials
Walls, plaster, parquet, wood, gilding and canvas weave are generated procedurally at runtime
(`src/gallery/proceduralTextures.js`, value-noise / fBm on a 2D canvas). No external textures are used.

## Software
- three.js — MIT licence.
- Typeface: Archivo and Archivo Narrow (Omnibus-Type), SIL Open Font License 1.1, bundled via
  `@fontsource/archivo` and `@fontsource/archivo-narrow`.
- OpenCV.js 4.12 via `@techstark/opencv-js` — Apache 2.0 (bundled locally in `public/vendor/opencv.js`).
- `haarcascade_frontalface_default.xml` — from the OpenCV repository (`data/haarcascades`),
  Intel License Agreement for Open Source Computer Vision Library (BSD-style),
  https://github.com/opencv/opencv/blob/4.x/data/haarcascades/haarcascade_frontalface_default.xml

## Test fixture
`tests/e2e/fixtures/face.y4m` (generated, git-ignored) is made by `tools/make-face-video.mjs` from
Velázquez's self-portrait **cropped from the public-domain painting above**: no photos of real
people, nothing generated by AI.
