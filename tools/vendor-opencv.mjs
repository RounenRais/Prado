// Copies opencv.js out of node_modules into public/vendor so the app never
// depends on a CDN at runtime, and fetches the classical Viola–Jones Haar
// cascade XML from the official OpenCV repository (4.x branch).
import { copyFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const src = require.resolve('@techstark/opencv-js/dist/opencv.js');
const dst = join(ROOT, 'public/vendor/opencv.js');
await mkdir(dirname(dst), { recursive: true });
await copyFile(src, dst);
console.log('copied', src, '->', dst);

const CASCADE_URL = 'https://raw.githubusercontent.com/opencv/opencv/4.x/data/haarcascades/haarcascade_frontalface_default.xml';
const cascade = join(ROOT, 'public/cascades/haarcascade_frontalface_default.xml');
try { await stat(cascade); console.log('cascade present'); }
catch {
  const res = await fetch(CASCADE_URL);
  if (!res.ok) throw new Error('cascade download failed: ' + res.status);
  await mkdir(dirname(cascade), { recursive: true });
  await writeFile(cascade, Buffer.from(await res.arrayBuffer()));
  console.log('downloaded cascade ->', cascade);
}
