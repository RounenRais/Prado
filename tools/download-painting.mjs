// Downloads the public-domain reproduction of Las Meninas from Wikimedia Commons.
//
// Source file: "Las Meninas, by Diego Velázquez, from Prado in Google Earth.jpg"
// (26065 × 30000 px, ~267 MB, Public domain). The original is far too large for
// a browser texture, so by default we fetch Wikimedia's own server-side
// downscale of that SAME file (3840 px wide). Pass --full to also fetch the
// untouched original into assets/paintings/source/ (git-ignored).
//
// Usage: node tools/download-painting.mjs [--full]
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const UA = 'prado-course-project/0.1 (educational, non-commercial)';
const FILE = 'Las_Meninas,_by_Diego_Velázquez,_from_Prado_in_Google_Earth.jpg';
const ENC = encodeURIComponent(FILE).replace(/%2C/g, ',');
export const ORIGINAL_URL = `https://upload.wikimedia.org/wikipedia/commons/3/31/${ENC}`;
export const THUMB_URL = `https://upload.wikimedia.org/wikipedia/commons/thumb/3/31/${ENC}/3840px-${ENC}`;

async function download(url, dest) {
  console.log(`GET ${url}`);
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, buf);
  console.log(`-> ${dest} (${(buf.length / 1e6).toFixed(1)} MB)`);
}

const out = join(ROOT, 'assets/paintings/las-meninas.jpg');
try { await stat(out); console.log('already present:', out); }
catch { await download(THUMB_URL, out); }

if (process.argv.includes('--full')) {
  await download(ORIGINAL_URL, join(ROOT, 'assets/paintings/source/las-meninas-original.jpg'));
}
