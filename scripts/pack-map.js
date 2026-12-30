#!/usr/bin/env node
/* Packs what the map loads first into one file a third the size:   node scripts/pack-map.js
 *
 *   graph/{xy,tree,links,lang,meta,edgekind,quiet,drawn,langmask,names}.bin  →  graph/map.pack
 *
 * The .bin files are what the other scripts read and write; the app reads only the pack (unpack() in
 * graph.js is the other half of this file). Run it last, after build-map-geometry.js,
 * build-map-names.js and build-division-index.js. Everything is kept exactly, except that positions are rounded to 1/64.
 * Format: gzip of [Uint32 length][JSON {n, links, parts: [[name, bytes]…]}][parts…]. Numbers wider than
 * a byte are stored a byte-plane at a time; positions as the step from the parent's, a link's child as
 * the step from the link before it (links sorted by child, their order for one child unchanged). */
"use strict";
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const G = path.join(__dirname, "..", "graph"), bin = (f) => { const b = fs.readFileSync(path.join(G, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const N = JSON.parse(fs.readFileSync(path.join(G, "info.json"), "utf8")).n;
const xy = new Float32Array(bin("xy.bin")), tree = new Int32Array(bin("tree.bin")), links = new Int32Array(bin("links.bin")), kinds = new Uint8Array(bin("edgekind.bin")), L = links.length / 2;
const planes = (a) => { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), w = a.BYTES_PER_ELEMENT, n = a.length, o = Buffer.alloc(b.length); for (let i = 0; i < n; i++) for (let k = 0; k < w; k++) o[k * n + i] = b[i * w + k]; return o; };
const zig = (a) => Int32Array.from(a, (v) => (v << 1) ^ (v >> 31));
const q = Int32Array.from(xy, (v) => Math.round(v * 64)), step = (o) => { const a = new Int32Array(N); for (let i = 0; i < N; i++) a[i] = q[i * 2 + o] - (tree[i] >= 0 ? q[tree[i] * 2 + o] : 0); return planes(zig(a)); };
const order = Uint32Array.from({ length: L }, (_, k) => k).sort((a, b) => links[a * 2] - links[b * 2] || a - b);
const parts = {
  x: step(0), y: step(1), tree: planes(tree),
  child: planes(zig(Int32Array.from(order, (k, i) => links[k * 2] - (i ? links[order[i - 1] * 2] : 0)))), parent: planes(Int32Array.from(order, (k) => links[k * 2 + 1])),
  kind: Buffer.concat([Buffer.from(kinds.subarray(0, N)), Buffer.from(Uint8Array.from(order, (k) => kinds[N + k]))]),
  lang: planes(new Uint16Array(bin("lang.bin"))), meta: Buffer.from(bin("meta.bin")), quiet: Buffer.from(bin("quiet.bin")), drawn: Buffer.from(bin("drawn.bin")), mask: Buffer.from(bin("langmask.bin")), names: planes(new Int32Array(bin("names.bin"))),
};
let head = JSON.stringify({ n: N, links: L, parts: Object.entries(parts).map(([k, b]) => [k, b.length]) }); while ((head.length + 4) % 4) head += " ";
const len = Buffer.alloc(4); len.writeUInt32LE(head.length);
const out = zlib.gzipSync(Buffer.concat([len, Buffer.from(head), ...Object.values(parts)]), { level: 9 });
fs.writeFileSync(path.join(G, "map.pack"), out);
console.log("graph/map.pack: " + (out.length / 1e6).toFixed(1) + " MB for " + N + " points, " + L + " links");
