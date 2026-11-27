// Convert a binary STL scan into a compact indexed mesh for the browser:
//   node tools/convert-stl.mjs <in.stl> <out.mesh>
// Vertices are welded (shared corners merged), positions quantised to 16 bit
// inside the bounding box, the tallest axis becomes +Y. Format:
//   u32 jsonLength | JSON {vertexCount, indexCount, min, max, up} | u16 positions × 3 | u32 indices
// Normals are recomputed in the browser. No geometry is invented or smoothed.
import { readFile, writeFile } from 'node:fs/promises';

const [inp, out] = process.argv.slice(2);
const buf = await readFile(inp);
const n = buf.readUInt32LE(80);
if (84 + n * 50 !== buf.length) throw new Error(`not a binary STL (${n} triangles, ${buf.length} bytes)`);
const raw = new Float32Array(n * 9);
for (let i = 0; i < n; i++) {
  const o = 84 + i * 50 + 12;               // skip the facet normal
  for (let k = 0; k < 9; k++) raw[i * 9 + k] = buf.readFloatLE(o + k * 4);
}
const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < raw.length; i += 3) for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], raw[i + a]); max[a] = Math.max(max[a], raw[i + a]); }
const ext = max.map((m, a) => m - min[a]);
const up = ext.indexOf(Math.max(...ext));    // the statue's height is its largest extent
// weld on the 16-bit grid
const q = (v, a) => Math.round(((v - min[a]) / (ext[a] || 1)) * 65535);
const map = new Map(), pos = [], idx = new Uint32Array(n * 3);
for (let i = 0; i < n * 3; i++) {
  const x = q(raw[i * 3], 0), y = q(raw[i * 3 + 1], 1), z = q(raw[i * 3 + 2], 2);
  const key = x * 4294967296 + y * 65536 + z;
  let id = map.get(key);
  if (id === undefined) { id = pos.length / 3; map.set(key, id); pos.push(x, y, z); }
  idx[i] = id;
}
const header = Buffer.from(JSON.stringify({ vertexCount: pos.length / 3, indexCount: idx.length, min, max, up, triangles: n }));
const len = Buffer.alloc(4); len.writeUInt32LE(header.length);
const pad = Buffer.alloc((4 - ((4 + header.length + pos.length * 2) % 4)) % 4);
await writeFile(out, Buffer.concat([len, header, Buffer.from(new Uint16Array(pos).buffer), pad, Buffer.from(idx.buffer)]));
console.log(`${n} triangles → ${pos.length / 3} vertices; up axis ${'xyz'[up]}; extent ${ext.map((e) => e.toFixed(1)).join(' × ')}; ${out}`);
