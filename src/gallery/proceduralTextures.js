// Procedural textures for the gallery, generated on a 2D canvas at runtime.
// No external image files: value noise + fractal Brownian motion (fBm) only.
import * as THREE from 'three';

/** Small deterministic PRNG (mulberry32) so textures look the same each run. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Tileable 2D value noise over a `period`×`period` lattice.
 * Returns noise(x, y) in [0, 1]; x and y are in lattice units.
 */
export function makeValueNoise(seed, period = 64) {
  const rnd = mulberry32(seed);
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i++) grid[i] = rnd();
  const smooth = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = smooth(x - xi), yf = smooth(y - yi);
    const x0 = ((xi % period) + period) % period, y0 = ((yi % period) + period) % period;
    const x1 = (x0 + 1) % period, y1 = (y0 + 1) % period;
    const a = grid[y0 * period + x0], b = grid[y0 * period + x1];
    const c = grid[y1 * period + x0], d = grid[y1 * period + x1];
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
}

/** Fractal Brownian motion: sum of `octaves` noise layers, normalised to [0,1]. */
export function fbm(noise, x, y, octaves = 5) {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(x * freq, y * freq);
    norm += amp; amp *= 0.5; freq *= 2;
  }
  return sum / norm;
}

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function toTexture(c, { srgb = true, repeat = [1, 1] } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Fill a canvas pixel-by-pixel. fn(u, v) -> [r, g, b] (0..255). */
function paint(c, fn) {
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(c.width, c.height);
  const n = c.width;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const [r, g, b] = fn(x / n, y / n);
      const i = (y * n + x) * 4;
      img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * Lime-plaster wall: low-frequency mottling plus fine grain.
 * Returns { map, bump } textures.
 */
/** `mottle`: strength of the broad trowel clouds (0.3 = old lime wash, 0.08 = a flat painted wall). */
export function plasterTextures(baseRGB = [92, 38, 36], size = 512, repeat = [4, 2], mottle = 0.3) {
  const P = 32;
  const n1 = makeValueNoise(11, P), n2 = makeValueNoise(12, P * 4);
  const map = paint(canvas(size), (u, v) => {
    const low = fbm(n1, u * P, v * P, 4);          // broad trowel mottling
    const fine = fbm(n2, u * P * 4, v * P * 4, 3); // sand grain
    const k = 1.01 + mottle * (low - 0.5) + 0.07 * (fine - 0.5);
    return baseRGB.map((c) => Math.min(255, c * k));
  });
  const bump = paint(canvas(size), (u, v) => {
    const h = fbm(n2, u * P * 4, v * P * 4, 3) * 255;
    return [h, h, h];
  });
  return { map: toTexture(map, { repeat }), bump: toTexture(bump, { srgb: false, repeat }) };
}

/**
 * Oak plank parquet. Planks are 1/4 of the tile wide, 1 tile long with
 * staggered joints; each plank gets its own tone and a stretched-noise grain.
 */
export function parquetTextures(size = 1024, repeat = [5, 5]) {
  const n = makeValueNoise(7, 64);
  const rows = 14;                        // planks across the tile
  const rnd = mulberry32(99);
  const tones = Array.from({ length: rows * 4 }, () => 0.84 + rnd() * 0.2);
  const offsets = Array.from({ length: rows }, () => rnd());
  const plank = (u, v) => {
    const row = Math.floor(v * rows);
    const along = (u + offsets[row]) % 1;
    const seg = Math.floor(along * 2);    // two planks per row per tile
    const lv = v * rows - row;            // 0..1 across the plank
    const la = along * 2 - seg;           // 0..1 along the plank
    return { id: row * 2 + seg, lv, la, row };
  };
  const gapW = 0.012;
  const map = paint(canvas(size), (u, v) => {
    const p = plank(u, v);
    const tone = tones[p.id % tones.length];
    // grain: noise stretched strongly along the plank direction
    const g = fbm(n, u * 6 + p.id * 3.7, v * 220 + p.id * 1.3, 4);
    const rings = 0.5 + 0.5 * Math.sin((v * rows * 9 + g * 6 + p.id) * Math.PI);
    let k = tone * (0.78 + 0.22 * g + 0.08 * rings);
    const gap = p.lv < gapW || p.lv > 1 - gapW || p.la < gapW * 0.5 || p.la > 1 - gapW * 0.5;
    if (gap) k *= 0.35;
    return [124 * k, 102 * k, 78 * k];   // aged, lightly limed oak
  });
  const bump = paint(canvas(size), (u, v) => {
    const p = plank(u, v);
    const gap = p.lv < gapW || p.lv > 1 - gapW || p.la < gapW * 0.5 || p.la > 1 - gapW * 0.5;
    const g = fbm(n, u * 6 + p.id * 3.7, v * 220 + p.id * 1.3, 3);
    const h = gap ? 0 : 180 + 60 * g;
    return [h, h, h];
  });
  const rough = paint(canvas(256), (u, v) => {
    const r = 140 + 60 * fbm(n, u * 20, v * 20, 3);
    return [r, r, r];
  });
  return {
    map: toTexture(map, { repeat }),
    bump: toTexture(bump, { srgb: false, repeat }),
    roughness: toTexture(rough, { srgb: false, repeat }),
  };
}

/** Dark stained wood for wainscot, bench and skirting. */
export function darkWoodTexture(size = 512, repeat = [1, 1]) {
  const n = makeValueNoise(21, 64);
  const map = paint(canvas(size), (u, v) => {
    const g = fbm(n, u * 4, v * 120, 4);
    const k = 0.7 + 0.4 * g;
    return [52 * k, 32 * k, 22 * k];
  });
  return toTexture(map, { repeat });
}

/** Fine noise used as a bump map on the gilded frame (worn gold leaf). */
export function gildingBump(size = 256) {
  const n = makeValueNoise(31, 64);
  const c = paint(canvas(size), (u, v) => {
    const h = 255 * fbm(n, u * 64, v * 64, 4);
    return [h, h, h];
  });
  return toTexture(c, { srgb: false });
}

/**
 * Linen canvas weave (used behind the underdrawing stage). Two sinusoidal
 * thread families modulated by noise so threads look irregular.
 * Returns an HTMLCanvasElement so it can also be used by OpenCV / shaders.
 */
export function canvasWeave(size = 1024, threads = 180) {
  const n = makeValueNoise(41, 128);
  return paint(canvas(size), (u, v) => {
    const jx = fbm(n, u * 40, v * 3, 3) * 0.6;
    const jy = fbm(n, u * 3, v * 40, 3) * 0.6;
    const wx = 0.5 + 0.5 * Math.sin((u * threads + jy) * Math.PI * 2);
    const wy = 0.5 + 0.5 * Math.sin((v * threads + jx) * Math.PI * 2);
    const over = (Math.floor(u * threads) + Math.floor(v * threads)) % 2 === 0;
    const w = over ? 0.6 * wx + 0.4 * wy : 0.4 * wx + 0.6 * wy;
    const slub = fbm(n, u * 8, v * 8, 3);
    const k = 0.78 + 0.16 * w + 0.1 * slub;
    return [204 * k, 188 * k, 160 * k];
  });
}

/**
 * Museum wall label, drawn as text on a canvas.
 * lines: array of { text, font, color }.
 */
export function labelTexture(lines, w = 1024, h = 512) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#efe9dd';
  ctx.fillRect(0, 0, w, h);
  let y = 90;
  for (const l of lines) {
    ctx.font = l.font;
    ctx.fillStyle = l.color || '#2b2420';
    ctx.fillText(l.text, 70, y);
    y += l.gap || 70;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
