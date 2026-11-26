// Downloads an artwork's public-domain reproduction from Wikimedia Commons.
//
//   node tools/fetch-artwork.mjs <id> [--full] [--force]
//
// The Commons file name comes from assets/artworks.json (source.commons_file).
// The Commons API reports the original size, licence and a server-side
// downscale of that SAME file at source.width px (default 3840); browsers
// cannot use 10 000+ px textures, so that downscale is saved as
// assets/artworks/<id>/painting.jpg. --full also fetches the untouched
// original into assets/artworks/<id>/source/ (git-ignored).
// Never substitutes anything: if the download fails, it says where to put the file.
import { mkdir, writeFile, stat, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const UA = 'prado-course-project/0.1 (educational, non-commercial)';
const API = 'https://commons.wikimedia.org/w/api.php';

/** Commons imageinfo (size, mime, licence, scaled URL) for one file. */
export async function commonsInfo(file, width) {
  const q = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', titles: `File:${file}`,
    prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: String(width),
  });
  const res = await fetch(`${API}?${q}`, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Commons API HTTP ${res.status}`);
  const page = (await res.json()).query.pages[0];
  if (page.missing || !page.imageinfo) throw new Error(`File:${file} not found on Commons`);
  const ii = page.imageinfo[0];
  const meta = ii.extmetadata ?? {};
  return {
    width: ii.width, height: ii.height, mime: ii.mime,
    url: ii.url, thumbUrl: ii.thumburl, thumbWidth: ii.thumbwidth, thumbHeight: ii.thumbheight,
    page: ii.descriptionurl,
    licence: meta.LicenseShortName?.value, artist: meta.Artist?.value?.replace(/<[^>]+>/g, ''),
  };
}

async function download(url, dest) {
  console.log(`GET ${url}`);
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, buf);
  console.log(`-> ${dest} (${(buf.length / 1e6).toFixed(1)} MB)`);
}

const exists = (p) => stat(p).then(() => true, () => false);

/**
 * Post-process a downloaded reproduction (never alters the picture itself):
 *  - trim_margins: crop black scan margins found by threshold + boundingRect
 *    (src/vision/margins.js), never by hand-typed numbers;
 *  - re-encode very large JPEGs (> 4 MB) at quality 92 so the browser loads fast.
 */
async function postprocess(path, def) {
  const sharp = (await import('sharp')).default;
  const before = (await stat(path)).size;
  let img = sharp(await readFile(path));
  let note = '';
  if (def.source.trim_margins) {
    const { loadCvNode } = await import('./cv-node.mjs');
    const { matFromBuffer } = await import('../src/cv/matUtils.js');
    const { contentRect } = await import('../src/vision/margins.js');
    const cv = await loadCvNode();
    const { data, info } = await img.clone().removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const m = matFromBuffer(cv, data, info.width, info.height, 3);
    const r = contentRect(cv, m);
    m.delete();
    console.log(`margins: content ${r.width}×${r.height} at (${r.x}, ${r.y}) of ${info.width}×${info.height}${r.trimmed ? ' → trimmed' : ' → none found'}`);
    if (r.trimmed) { img = img.extract({ left: r.x, top: r.y, width: r.width, height: r.height }); note = 'trimmed'; }
  }
  if (note || before > 4e6) {
    const buf = await img.jpeg({ quality: 92, mozjpeg: true }).toBuffer();
    await writeFile(path, buf);
    console.log(`re-encoded ${(before / 1e6).toFixed(1)} MB -> ${(buf.length / 1e6).toFixed(1)} MB`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const id = process.argv[2];
  const registry = JSON.parse(await readFile(join(ROOT, 'assets/artworks.json'), 'utf8')).artworks;
  const def = registry.find((a) => a.id === id);
  if (!def) {
    console.error(`usage: node tools/fetch-artwork.mjs <id>   (ids: ${registry.map((a) => a.id).join(', ')})`);
    process.exit(1);
  }
  const out = join(ROOT, `assets/artworks/${id}/painting.jpg`);
  const { commons_file: file, width = 3840 } = def.source;
  try {
    const info = await commonsInfo(file, width);
    console.log(`${file}: ${info.width}×${info.height} ${info.mime}, licence: ${info.licence}`);
    console.log(`aspect W/H = ${(info.width / info.height).toFixed(4)}; registry size ${def.size_cm.w}/${def.size_cm.h} = ${(def.size_cm.w / def.size_cm.h).toFixed(4)}`);
    if (await exists(out) && !process.argv.includes('--force')) console.log('already present:', out);
    else {
      await download(info.thumbUrl && info.thumbWidth < info.width ? info.thumbUrl : info.url, out);
      await postprocess(out, def);
    }
    if (process.argv.includes('--postprocess')) await postprocess(out, def);
    if (process.argv.includes('--full')) await download(info.url, join(ROOT, `assets/artworks/${id}/source/original${file.slice(file.lastIndexOf('.'))}`));
  } catch (err) {
    console.error(`\nDownload failed: ${err.message}`);
    console.error(`Please download "File:${file}" from Wikimedia Commons yourself and save it as:\n  ${out}`);
    process.exit(2);
  }
}
