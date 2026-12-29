#!/usr/bin/env node
/*
 * build-map-geometry.js: where every point sits, and which points are drawn. Reads only the served
 * graph (graph/labels.json, info.json, tree, links, lang, meta, quiet, fold), keeps every index, and
 * writes:
 *   graph/xy.bin      Float32 x,y per point
 *   graph/drawn.bin   bitset: drawn on the map. The rest are searchable and appear when visited:
 *                     derivatives (with their base word), words with no recorded relations, slang.
 *   graph/info.json   bounds, regions, trees, dust (the other fields pass through)
 *
 *   radius from a family's centre = time (log years before present), monotonic along every path
 *   angle  = the branch, in one fixed order in every family, then the bigger line first
 *   place  = families that share compounds or cross-links are packed together, by language group
 *
 * Needs no dumps, so geometry can change without rebuilding the reader:  node scripts/build-map-geometry.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const G = path.join(__dirname, "..", "graph");
const bin = (f) => { const b = fs.readFileSync(path.join(G, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const log = (s) => process.stderr.write(s + "\n");

const info = JSON.parse(fs.readFileSync(path.join(G, "info.json"), "utf8"));
const labels = JSON.parse(fs.readFileSync(path.join(G, "labels.json"), "utf8"));
const N = info.n, parent = new Int32Array(bin("tree.bin")), links = new Int32Array(bin("links.bin"));
const lang = new Uint16Array(bin("lang.bin")), meta = new Uint8Array(bin("meta.bin"));
const bits = (f) => { const b = new Uint8Array(bin(f)); return (i) => (b[i >> 3] >> (i & 7)) & 1; };
const quiet = bits("quiet.bin"), fold = bits("fold.bin");
const year = (i) => info.eras[lang[i]], fam = (i) => meta[i * 2];
const T = (y) => -Math.log(2400 - Math.min(y, 2000));   // graph.js draws the era rings with the same formula

// ---- what is drawn -----------------------------------------------------------------------------
const kidCount = new Int32Array(N);
for (let i = 0; i < N; i++) if (parent[i] >= 0) kidCount[parent[i]]++;
const topo = new Int32Array(N); let tn = 0;               // children before parents
{ const deg = kidCount.slice(); for (let i = 0; i < N; i++) if (!deg[i]) topo[tn++] = i;
  for (let k = 0; k < tn; k++) { const p = parent[topo[k]]; if (p >= 0 && !--deg[p]) topo[tn++] = p; } }
if (tn !== N) throw new Error("tree.bin has a cycle");
const linked = new Uint8Array(N); for (const x of links) linked[x] = 1;
const junk = (t) => /^\*?\[|\[(?:Term|script)|^[a-z]{2,3}(?:-[A-Z]{2})?:\S/.test(t);   // failed template output, "pt-BR:açaí"
const drawn = new Uint8Array(N);
for (let k = 0; k < N; k++) {
  const i = topo[k];
  if (!drawn[i] && !quiet(i) && !fold(i) && !junk(labels[i]) && (parent[i] >= 0 || kidCount[i] || linked[i])) drawn[i] = 1;
  if (drawn[i] && parent[i] >= 0) drawn[parent[i]] = 1;    // a line of descent is never broken
}
let nd = 0; for (let i = 0; i < N; i++) nd += drawn[i];
log(`${N} points, ${nd} drawn`);

// ---- one radial tree per family ----------------------------------------------------------------
const kids = Array.from({ length: N }, () => null);
for (let i = 0; i < N; i++) if (parent[i] >= 0) (kids[parent[i]] || (kids[parent[i]] = [])).push(i);
const leaves = new Float64Array(N), branch = new Uint8Array(N), xy = new Float32Array(N * 2), treeOf = new Int32Array(N).fill(-1);
for (let k = 0; k < N; k++) { const i = topo[k]; if (!drawn[i]) continue; if (!leaves[i]) leaves[i] = 1; const p = parent[i]; if (p >= 0) leaves[p] += leaves[i]; }
// the branch a line came through: English and older English take the colour of what they came from
for (let k = N - 1; k >= 0; k--) { const i = topo[k], p = parent[i]; branch[i] = fam(i) < 2 && p >= 0 ? branch[p] : fam(i); }
const ORDER = ["Older English", "English", "Germanic", "Celtic", "Latin & Romance", "Greek", "Other Indo-European", "Indo-Iranian", "Slavic & Baltic"];
const rank = info.families.map((n) => { const k = ORDER.indexOf(n); return k < 0 ? 99 : k; });
const SPACING = 1.0, MIN_GAP = 0.06;
const trees = [], raw = new Float64Array(N), a0 = new Float64Array(N), span = new Float64Array(N);
const dust = [];
for (let r = 0; r < N; r++) {
  if (parent[r] >= 0) continue;
  if (!drawn[r]) { if (!kidCount[r]) dust.push(r); else trees.push({ root: r, nodes: [r], R: 0.6, fam: fam(r), scale: 0, hidden: 1 }); continue; }
  const nodes = [r];
  for (let k = 0; k < nodes.length; k++) for (const c of kids[nodes[k]] || []) if (drawn[c]) nodes.push(c);
  const t = { root: r, nodes, R: 0.6, fam: fam(r), scale: 0, id: trees.length };
  for (const x of nodes) treeOf[x] = t.id;
  trees.push(t);
  if (nodes.length === 1) continue;
  const t0 = T(year(r)); let rim = 0;
  for (const x of nodes) if (x !== r) { raw[x] = Math.max(raw[parent[x]] + MIN_GAP, T(year(x)) - t0); rim = Math.max(rim, raw[x]); }
  t.scale = Math.max((leaves[r] * SPACING) / (2 * Math.PI) / Math.max(rim, 1e-6), 3.5, (0.8 * Math.sqrt(nodes.length)) / Math.max(rim, 1e-6));
  t.R = rim * t.scale + 1.5;
  a0[r] = -Math.PI; span[r] = 2 * Math.PI;
  for (const x of nodes) {
    const ang = a0[x] + span[x] / 2, rad = raw[x] * t.scale;
    xy[x * 2] = rad * Math.cos(ang); xy[x * 2 + 1] = rad * Math.sin(ang);
    const ks = (kids[x] || []).filter((c) => drawn[c]).sort((p, q) => rank[branch[p]] - rank[branch[q]] || leaves[q] - leaves[p] || p - q);
    const sum = ks.reduce((s, c) => s + leaves[c], 0); let start = a0[x];
    for (const c of ks) { a0[c] = start; span[c] = (span[x] * leaves[c]) / sum; start += span[c]; }
  }
}
trees.forEach((t, i) => (t.id = i));
log(`${trees.length} families, ${trees.filter((t) => t.nodes.length > 1).length} of two or more; ${dust.length} words stand alone`);

// ---- packing ---------------------------------------------------------------------------------------
const tAdj = new Map();
for (let k = 0; k < links.length; k += 2) {
  const a = treeOf[links[k]], b = treeOf[links[k + 1]]; if (a === b || a < 0 || b < 0) continue;
  for (const [p, q] of [[a, b], [b, a]]) { let m = tAdj.get(p); if (!m) tAdj.set(p, (m = new Map())); m.set(q, (m.get(q) || 0) + 1); }
}
// smallest circle round a set of circles, near enough: walk the centre toward the farthest one
function enclose(cs) {
  let x = 0, y = 0, w = 0; for (const c of cs) { const a = c.r * c.r; x += c.x * a; y += c.y * a; w += a; } x /= w; y /= w;
  let step = 0.5;
  for (let it = 0; it < 400; it++) { let far = null, d = -1; for (const c of cs) { const e = Math.hypot(c.x - x, c.y - y) + c.r; if (e > d) { d = e; far = c; } } x += (far.x - x) * step * 0.2; y += (far.y - y) * step * 0.2; step *= 0.98; }
  let r = 0; for (const c of cs) r = Math.max(r, Math.hypot(c.x - x, c.y - y) + c.r);
  return { x, y, r };
}
// largest first, then along the cross-links, each family set down beside the ones it is tied to and
// drawn in toward the middle, so the group stays round
function packRegion(list) {
  const inRegion = new Set(list.map((t) => t.id)), placed = new Set(), bySize = list.slice().sort((a, b) => b.R - a.R || a.id - b.id);
  const cell = 6, grid = new Map(), key = (x, y) => x * 100003 + y;
  const each = (x, y, R, f) => { const x1 = Math.floor((x + R) / cell), y1 = Math.floor((y + R) / cell); for (let gx = Math.floor((x - R) / cell); gx <= x1; gx++) for (let gy = Math.floor((y - R) / cell); gy <= y1; gy++) if (f(key(gx, gy)) === false) return false; return true; };
  const fits = (x, y, R) => each(x, y, R, (k) => { const L = grid.get(k); if (L) for (const o of L) { const dx = o.x - x, dy = o.y - y, m = o.R + R + 0.5; if (dx * dx + dy * dy < m * m) return false; } });
  const place = (t, ax, ay, from) => {
    const step = Math.max(0.6, Math.min(t.R, 40) * 0.35);
    for (let k = from; ; k++) {
      const rad = Math.sqrt(k) * step, th = k * 2.399963, x = ax + rad * Math.cos(th), y = ay + rad * Math.sin(th);
      if (!fits(x, y, t.R)) continue;
      t.x = x; t.y = y; each(x, y, t.R, (g) => { let L = grid.get(g); if (!L) grid.set(g, (L = [])); L.push(t); }); placed.add(t.id); return k;
    }
  };
  let si = 0; const frontier = [], resume = new Map();
  while (placed.size < list.length) {
    let t = null;
    while (frontier.length && !t) {
      let b = 0; for (let j = 1; j < frontier.length; j++) if (frontier[j][0] > frontier[b][0]) b = j;
      const q = frontier[b][1]; frontier[b] = frontier[frontier.length - 1]; frontier.pop(); if (!placed.has(q)) t = trees[q];
    }
    if (!t) { while (placed.has(bySize[si].id)) si++; t = bySize[si]; }
    let ax = 0, ay = 0, w = 0; const m = tAdj.get(t.id);
    if (m) for (const [q, c] of m) if (placed.has(q) && inRegion.has(q)) { ax += trees[q].x * c; ay += trees[q].y * c; w += c; }
    if (w) place(t, (ax / w) * 0.7, (ay / w) * 0.7, 0);
    else { const sk = t.R.toFixed(1); resume.set(sk, place(t, 0, 0, Math.max(0, (resume.get(sk) || 0) - 50))); }   // same-size families resume the spiral
    if (m) for (const [q, c] of m) if (inRegion.has(q) && !placed.has(q) && frontier.length < 4000) frontier.push([c, q]);
  }
  const e = enclose(list.map((t) => ({ x: t.x, y: t.y, r: t.R })));
  for (const t of list) { t.x -= e.x; t.y -= e.y; }
  return e.r;
}
const groups = info.families.map(() => []);
for (const t of trees) if (!t.hidden) groups[t.fam].push(t);
const regions = [];
groups.forEach((g, fi) => { if (g.length) { regions.push({ fi, r: packRegion(g) + 6, trees: g }); log(`  ${info.families[fi]}: ${g.length} families, radius ${regions[regions.length - 1].r.toFixed(0)}`); } });
const PIE = info.families.indexOf("Proto-Indo-European");
regions.sort((a, b) => (b.fi === PIE) - (a.fi === PIE) || b.r - a.r);
// Proto-Indo-European in the middle, the other groups round it, largest first: each as near the whole map's middle as it fits, leaning to its ties
const tie = (a, b) => { let s = 0; for (const t of a.trees) { const m = tAdj.get(t.id); if (m) for (const [q, c] of m) if (trees[q].fam === b.fi) s += c; } return s; };
const set = [];
for (const R of regions) {
  if (!set.length) { R.x = R.y = 0; set.push(R); continue; }
  const mid = enclose(set), ties = set.map((o) => tie(R, o)), tot = ties.reduce((a, b) => a + b, 0) || 1;
  let best = null;
  for (const o of set) for (let k = 0; k < 360; k++) {
    const d = o.r + R.r + 8, x = o.x + d * Math.cos((k * Math.PI) / 180), y = o.y + d * Math.sin((k * Math.PI) / 180);
    if (!set.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + R.r + 7.9)) continue;
    const pull = set.reduce((s, p, j) => s + (ties[j] / tot) * Math.hypot(p.x - x, p.y - y), 0);
    const cost = Math.max(mid.r, Math.hypot(x - mid.x, y - mid.y) + R.r) + 0.15 * pull;
    if (!best || cost < best.cost) best = { cost, x, y };
  }
  R.x = best.x; R.y = best.y; set.push(R);
}
const whole = enclose(set), treeOut = [];
for (const R of set) {
  R.x -= whole.x; R.y -= whole.y;
  for (const t of R.trees) {
    t.x += R.x; t.y += R.y;
    for (const n of t.nodes) { xy[n * 2] += t.x; xy[n * 2 + 1] += t.y; }
    if (t.nodes.length >= 8) treeOut.push([t.root, +t.x.toFixed(2), +t.y.toFixed(2), +t.scale.toFixed(4), +t.R.toFixed(1)]);
  }
}

// ---- what isn't drawn: derivatives fan out beyond their base word; the rest ring the map -----------
const cxy = new Map(); for (const t of trees) if (!t.hidden) for (const n of t.nodes) cxy.set(n, t);
for (let k = N - 1; k >= 0; k--) {                         // parents first
  const b = topo[k], ks = (kids[b] || []).filter((c) => !drawn[c]); if (!ks.length) continue;
  const t = cxy.get(b), bx = xy[b * 2], by = xy[b * 2 + 1], out = t && b !== t.root ? Math.atan2(by - t.y, bx - t.x) : 0, open = t && b !== t.root ? 1.1 : Math.PI;
  ks.forEach((c, j) => { const rad = 1.2 + 0.75 * Math.sqrt(j), a = out + (((j * 0.6180339) % 1) * 2 - 1) * open; xy[c * 2] = bx + rad * Math.cos(a); xy[c * 2 + 1] = by + rad * Math.sin(a); cxy.set(c, t); });
}
const outside = dust.concat(trees.filter((t) => t.hidden).map((t) => t.root)).sort((a, b) => (labels[a] < labels[b] ? -1 : labels[a] > labels[b] ? 1 : a - b));
const ringIn = whole.r + 25, ringOut = Math.sqrt(ringIn * ringIn + (outside.length * 1.6) / Math.PI);
{ const at = new Map();
  outside.forEach((n, i) => { const u = (i + 0.5) / outside.length, rr = ringIn + (ringOut - ringIn) * ((i * 0.6180339) % 1), a = u * 2 * Math.PI - Math.PI / 2; at.set(n, [rr * Math.cos(a) - xy[n * 2], rr * Math.sin(a) - xy[n * 2 + 1]]); });
  for (const [n, [dx, dy]] of at) { const st = [n]; while (st.length) { const x = st.pop(); xy[x * 2] += dx; xy[x * 2 + 1] += dy; for (const c of kids[x] || []) st.push(c); } } }

// ---- write -------------------------------------------------------------------------------------------
const b = [Infinity, Infinity, -Infinity, -Infinity];
for (let i = 0; i < N; i++) { const x = xy[i * 2], y = xy[i * 2 + 1]; if (!(x === x && y === y)) throw new Error("no position for " + i); b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
const db = new Uint8Array(Math.ceil(N / 8)); for (let i = 0; i < N; i++) if (drawn[i]) db[i >> 3] |= 1 << (i & 7);
fs.writeFileSync(path.join(G, "xy.bin"), Buffer.from(xy.buffer));
fs.writeFileSync(path.join(G, "drawn.bin"), Buffer.from(db.buffer));
delete info.starts;
Object.assign(info, { bounds: b, radius: +whole.r.toFixed(1), trees: treeOut,
  regions: set.map((R) => ({ name: info.families[R.fi], x: +R.x.toFixed(1), y: +R.y.toFixed(1), r: +R.r.toFixed(1) })),
  dust: { inner: +ringIn.toFixed(1), outer: +ringOut.toFixed(1), n: outside.length } });
fs.writeFileSync(path.join(G, "info.json"), JSON.stringify(info));
log(`map radius ${whole.r.toFixed(0)}; ${treeOut.length} families of 8 or more; bounds ${b.map((x) => x.toFixed(0)).join(" ")}`);
