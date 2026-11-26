# Credits & licences

## Painting
**Diego Velázquez, *Las Meninas* (La familia de Felipe IV), 1656.** Museo del Prado, Madrid.
Oil on canvas. Velázquez died in 1660, so the work is in the **public domain** worldwide.

- File: *Las Meninas, by Diego Velázquez, from Prado in Google Earth.jpg* (26065 × 30000 px)
- Source page: https://commons.wikimedia.org/wiki/File:Las_Meninas,_by_Diego_Vel%C3%A1zquez,_from_Prado_in_Google_Earth.jpg
- Original image credit (per Commons): "The Prado in Google Earth", 7th zoom level.
- Licence on Commons: **Public domain** (faithful reproduction of a 2D public-domain work, PD-Art).
- `assets/paintings/las-meninas.jpg` is Wikimedia's own server-side 3840 px downscale of that file:
  https://upload.wikimedia.org/wikipedia/commons/thumb/3/31/Las_Meninas,_by_Diego_Vel%C3%A1zquez,_from_Prado_in_Google_Earth.jpg/3840px-Las_Meninas,_by_Diego_Vel%C3%A1zquez,_from_Prado_in_Google_Earth.jpg
- Fetched with `npm run fetch:painting` (`tools/download-painting.mjs`).

## Derived images
Everything in `assets/derived/` is computed from the painting above by classical image-processing
algorithms (see `docs/ALGORITHMS.md`). Nothing is hand-painted or AI-generated.

## Gallery materials
Walls, plaster, parquet, wood, gilding and canvas weave are generated procedurally at runtime
(`src/gallery/proceduralTextures.js`, value-noise / fBm on a 2D canvas). No external textures are used.

## Software
- three.js — MIT licence.
- OpenCV.js 4.12 via `@techstark/opencv-js` — Apache 2.0 (bundled locally in `public/vendor/opencv.js`).
- `haarcascade_frontalface_default.xml` — from the OpenCV repository (`data/haarcascades`),
  Intel License Agreement for Open Source Computer Vision Library (BSD-style),
  https://github.com/opencv/opencv/blob/4.x/data/haarcascades/haarcascade_frontalface_default.xml
