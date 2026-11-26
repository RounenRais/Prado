// Fetches and derives every artwork in assets/artworks.json, one after another.
//   node tools/build-all.mjs [--only=kmeans,sketch,layers]   (extra args go to build-derived)
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { artworks } = JSON.parse(await readFile(join(ROOT, 'assets/artworks.json'), 'utf8'));
const extra = process.argv.slice(2);
const run = (script, args) => {
  const r = spawnSync(process.execPath, [join(ROOT, 'tools', script), ...args], { stdio: 'inherit', cwd: ROOT });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
for (const a of artworks) {
  console.log(`\n=== ${a.id} ===`);
  run('fetch-artwork.mjs', [a.id]);
  run('build-derived.mjs', [`--art=${a.id}`, ...extra]);
}
