#!/usr/bin/env node
/*
 * build-map-geometry.js: where every point sits, and which points are drawn. Reads only the served
 * graph (graph/labels.json, info.json, tree, links, lang, meta, quiet, fold, n/), keeps every index, and
 * writes:
 *   graph/xy.bin      Float32 x,y per point
 *   graph/drawn.bin   bitset: drawn on the map. The rest are searchable and appear when visited:
 *                     derivatives (with their base word), words with no recorded relations (or none but
 *                     their own derivatives), slang.
 *   graph/info.json   bounds, regions, trees, dust (the other fields pass through)
 *
 *   radius from a family's centre = time (log years before present), monotonic along every path
 *   angle  = the branch, in one fixed order in every family, then the bigger line first
 *   place  = inside its language group, a family stands by the families it is tied to: first those it shares
 *            words with (compounds, cross-links), then those whose words mean the same things (from the
 *            dictionary's own glosses). So the nearer two families are, the more they have to do with each other.
 *
 * Needs no dumps, so geometry can change without rebuilding the reader:  node scripts/build-map-geometry.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const G = path.join(__dirname, "..", "graph");
const bin = (f) => { const b = fs.readFileSync(path.join(G, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const T0 = Date.now(), log = (s) => process.stderr.write(((Date.now() - T0) / 1000).toFixed(1) + "s " + s + "\n");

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
// a word alone in its family is drawn only beside a family it is tied to: one whose only relations are its
// own hidden derivatives has nothing to show
{ const more = new Uint8Array(N); for (let i = 0; i < N; i++) if (drawn[i] && parent[i] >= 0) more[i] = more[parent[i]] = 1;
  const tied = new Uint8Array(N); for (let k = 0; k < links.length; k += 2) { const a = links[k], b = links[k + 1]; if (drawn[a] && drawn[b]) { if (more[a]) tied[b] = 1; if (more[b]) tied[a] = 1; } }
  for (let i = 0; i < N; i++) if (drawn[i] && !more[i] && !tied[i]) drawn[i] = 0; }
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
const SPACING = 1.0, GAP = 1.9;       // room for a leaf on the rim; the least step from a form to the next, so forms of one age don't pile up
const trees = [], raw = new Float64Array(N), a0 = new Float64Array(N), span = new Float64Array(N);
const dust = [];
for (let r = 0; r < N; r++) {
  if (parent[r] >= 0) continue;
  if (!drawn[r]) { if (!kidCount[r]) dust.push(r); else trees.push({ root: r, nodes: [r], R: 0.6, fam: fam(r), scale: 0, hidden: 1 }); continue; }
  const nodes = [r];
  for (let k = 0; k < nodes.length; k++) for (const c of kids[nodes[k]] || []) if (drawn[c]) nodes.push(c);
  const n = nodes.length, t = { root: r, nodes, R: 0.6, fam: fam(r), scale: 0, id: trees.length };
  for (const x of nodes) treeOf[x] = t.id;
  trees.push(t);
  if (nodes.length === 1) continue;
  const t0 = T(year(r)); let rim = 0;
  for (const x of nodes) if (x !== r) { raw[x] = Math.max(raw[parent[x]], T(year(x)) - t0); rim = Math.max(rim, raw[x]); }
  // a family is as wide as its words need; one of two or three words needs little
  const least = n < 4 ? 1.7 : n < 8 ? 2.6 : 3.5, want = n < 4 ? 1.6 : n < 8 ? 3.2 : 6;
  t.scale = Math.max((leaves[r] * SPACING) / (2 * Math.PI) / Math.max(rim, 1e-6), least, (0.8 * Math.sqrt(n)) / Math.max(rim, 1e-6), rim > 1e-6 ? want / rim : 0);
  const gap = Math.min(GAP, 0.16 * rim * t.scale || want / 2) / t.scale; rim = 0;
  for (const x of nodes) if (x !== r) { raw[x] = Math.max(raw[parent[x]] + gap, T(year(x)) - t0); rim = Math.max(rim, raw[x]); }
  t.R = rim * t.scale + (n < 4 ? 0.7 : n < 8 ? 1 : 1.5);
  a0[r] = -Math.PI; span[r] = 2 * Math.PI;
  for (const x of nodes) {
    const ang = a0[x] + span[x] / 2, rad = raw[x] * t.scale;
    xy[x * 2] = rad * Math.cos(ang); xy[x * 2 + 1] = rad * Math.sin(ang);
    const ks = (kids[x] || []).filter((c) => drawn[c]).sort((p, q) => rank[branch[p]] - rank[branch[q]] || leaves[q] - leaves[p] || p - q);
    const sum = ks.reduce((s, c) => s + leaves[c], 0); let start = a0[x];
    for (const c of ks) { a0[c] = start; span[c] = (span[x] * leaves[c]) / sum; start += span[c]; }
  }
}
trees.forEach((t, i) => { t.id = i; const k = Math.ceil(Math.log(t.R / 0.6) / Math.log(1.07) - 1e-9); t.size = k; t.pack = 0.6 * Math.pow(1.07, k); });   // sizes in steps, so families of one size can change places
log(`${trees.length} families, ${trees.filter((t) => t.nodes.length > 1).length} of two or more; ${dust.length} words stand alone`);

// ---- packing ---------------------------------------------------------------------------------------
const tAdj = new Map();
for (let k = 0; k < links.length; k += 2) {
  const a = treeOf[links[k]], b = treeOf[links[k + 1]]; if (a === b || a < 0 || b < 0) continue;
  for (const [p, q] of [[a, b], [b, a]]) { let m = tAdj.get(p); if (!m) tAdj.set(p, (m = new Map())); m.set(q, (m.get(q) || 0) + 1); }
}
// how much two families have to do with each other: words shared, then meanings shared
const near = trees.map(() => new Map());
{ const deg = new Float64Array(trees.length); for (const [a, m] of tAdj) for (const c of m.values()) deg[a] += Math.min(c, 6);
  for (const [a, m] of tAdj) for (const [b, c] of m) near[a].set(b, (3 * Math.min(c, 6)) / Math.sqrt(deg[a] * deg[b]) * Math.min(3, Math.sqrt(Math.max(deg[a], deg[b]) / Math.max(1, Math.min(deg[a], deg[b])))));
  // meanings: each family is the words of its glosses, the root's counting most
  const STOP = new Set("the and for with from that which who are was were its one this these those some any etc used form something someone somebody thing oneself especially usually often not very more most other into out who whom whose alternative obsolete archaic synonym plural singular word term name given surname relating related pertaining act action state quality condition kind type person having being made make like person's people etymology derived meaning various several also than but have has had been been when where what such each part parts".split(" "));
  const stem = (w) => w.replace(/ies$/, "y").replace(/(?:ing|ed|es|s|er|en|ly|ness)$/, (x, k) => (k >= 3 ? "" : x)).replace(/(.)\1$/, "$1").replace(/e$/, "");
  const files = new Map(), det = (i) => { const c = Math.floor(i / info.chunk); let m = files.get(c); if (!m) { try { m = JSON.parse(fs.readFileSync(path.join(G, "n", c + ".json"), "utf8")); } catch (e) { m = {}; } const g = {}; for (const k in m) if (m[k].g || m[k].sd) g[k] = m[k].g || m[k].sd; files.set(c, (m = g)); } return m[i] || ""; };
  const V = trees.map((t) => { const v = new Map(); if (t.hidden) return v; const n = t.nodes.length;
    for (let k = 0; k < n && k < 400; k++) { const w = k ? 1 / Math.sqrt(n) : 2.5, seen = new Set(); for (const m of det(t.nodes[k]).toLowerCase().match(/[a-z]{3,}/g) || []) { if (STOP.has(m)) continue; const s = stem(m); if (seen.has(s)) continue; seen.add(s); v.set(s, (v.get(s) || 0) + w); if (seen.size > 7) break; } }
    return v; });
  const df = new Map(); for (const v of V) for (const s of v.keys()) df.set(s, (df.get(s) || 0) + 1);
  const post = new Map();
  V.forEach((v, a) => { let q = 0; for (const [s, w] of v) { const d = df.get(s); if (d < 2) { v.delete(s); continue; } const x = Math.log(1 + w) * Math.log(trees.length / d); v.set(s, x); q += x * x; }
    q = Math.sqrt(q); const top = [...v].sort((p, r) => r[1] - p[1]).slice(0, 14); v.clear(); for (const [s, x] of top) { v.set(s, x / q); if (df.get(s) < 900) (post.get(s) || post.set(s, []).get(s)).push([a, x / q]); } });
  const sum = new Float64Array(trees.length); let made = 0;
  V.forEach((v, a) => { const hit = []; for (const [s, x] of v) for (const [b, y] of post.get(s) || []) { if (b === a || trees[b].fam !== trees[a].fam) continue; if (!sum[b]) hit.push(b); sum[b] += x * y; }
    hit.sort((p, r) => sum[r] - sum[p] || p - r); for (const b of hit.slice(0, 5)) if (sum[b] > 0.12) { const w = 1.1 * sum[b]; for (const [p, r] of [[a, b], [b, a]]) near[p].set(r, Math.max(near[p].get(r) || 0, w)); made++; } for (const b of hit) sum[b] = 0; });
  log(`${made} ties of meaning`); }
// smallest circle round a set of circles, near enough: walk the centre toward the farthest one
function enclose(cs) {
  let x = 0, y = 0, w = 0; for (const c of cs) { const a = c.r * c.r; x += c.x * a; y += c.y * a; w += a; } x /= w; y /= w;
  let step = 0.5;
  for (let it = 0; it < 400; it++) { let far = null, d = -1; for (const c of cs) { const e = Math.hypot(c.x - x, c.y - y) + c.r; if (e > d) { d = e; far = c; } } x += (far.x - x) * step * 0.2; y += (far.y - y) * step * 0.2; step *= 0.98; }
  let r = 0; for (const c of cs) r = Math.max(r, Math.hypot(c.x - x, c.y - y) + c.r);
  return { x, y, r };
}
const ROOM = 0.3;      // how much of the room its small ones need a host keeps clear
const pad = (r) => (r < 3 ? 0.35 : r < 8 ? 0.7 : 1.4);     // clear paper between two families, by the smaller
// Every family has a host: the bigger one it has most to do with. Hosts are set down first, largest first, each
// near the ones it is tied to and with room round it for its own; then the small ones settle round their hosts.
function packRegion(list) {
  const bySize = list.slice().sort((a, b) => b.size - a.size || a.id - b.id), order = new Map(bySize.map((t, k) => [t.id, k])), placed = new Set();
  const small = (t) => t.nodes.length < 8;
  for (const t of bySize) { t.host = null; t.halo = t.pack; let bw = 0; for (const [q, w] of near[t.id]) { const k = order.get(q); if (k === undefined || k >= order.get(t.id)) continue; const v = w * (small(trees[q]) ? 0.6 : 1); if (v > bw) { bw = v; t.host = trees[q]; } } }
  for (let k = bySize.length - 1; k >= 0; k--) { const t = bySize[k]; if (small(t) && t.host) { const room = t.halo + 0.4; t.host.halo = Math.sqrt(t.host.halo ** 2 + room * room * ROOM); } }
  for (const t of bySize) t.halo = Math.min(t.halo, t.pack * 1.5 + 3);
  const cell = 6, grid = new Map(), key = (x, y) => x * 100003 + y;
  const each = (x, y, R, f) => { const x1 = Math.floor((x + R) / cell), y1 = Math.floor((y + R) / cell); for (let gx = Math.floor((x - R) / cell); gx <= x1; gx++) for (let gy = Math.floor((y - R) / cell); gy <= y1; gy++) if (f(key(gx, gy)) === false) return false; return true; };
  let own = false;                                       // hosts keep out of each other's room; the small ones only out of each other
  const size = (t) => (own ? t.halo : t.pack);
  const fits = (x, y, t) => { const R = size(t); return each(x, y, R, (k) => { const L = grid.get(k); if (L) for (const o of L) { const dx = o.x - x, dy = o.y - y, m = size(o) + R + pad(Math.min(o.pack, t.pack)); if (dx * dx + dy * dy < m * m) return false; } }); };
  // the first free seat on a spiral out from (ax, ay); the k it was found at, or -1 past the limit
  let rim = Infinity;                                    // how far out a small family may settle beside its host
  const place = (t, ax, ay, from, limit) => {
    const step = Math.max(0.5, Math.min(size(t), 40) * 0.35);
    for (let k = from; ; k++) {
      const rad = Math.sqrt(k) * step; if (rad > limit) return -1;
      const th = k * 2.399963, x = ax + rad * Math.cos(th), y = ay + rad * Math.sin(th);
      if (limit < Infinity && Math.hypot(x, y) + t.pack > rim) continue;
      if (!fits(x, y, t)) continue;
      t.x = x; t.y = y; each(x, y, size(t), (g) => { let L = grid.get(g); if (!L) grid.set(g, (L = [])); L.push(t); }); placed.add(t.id); return k;
    }
  };
  const middle = new Map(), round = new Map();           // where the last search for a seat of this size left off
  const inMiddle = (t) => { const k = middle.get(t.size) || 0; middle.set(t.size, place(t, 0, 0, Math.max(0, k - 50), Infinity)); };
  { let area = 0; for (const t of list) area += (t.pack + 0.3) ** 2; rim = Math.sqrt(area / 0.62); }   // the size the group will come to: nothing settles by its kin further out than that
  own = true; const late = [];                           // no room left inside with their halo: they go in without it
  for (const t of bySize) if (!small(t)) {
    let ax = 0, ay = 0, w = 0; for (const [q, c] of near[t.id]) if (placed.has(q)) { ax += trees[q].x * c; ay += trees[q].y * c; w += c; }
    if (w && place(t, (ax / w) * 0.8, (ay / w) * 0.8, 0, rim * 2) >= 0) continue;
    const k = place(t, 0, 0, 0, rim); if (k < 0) late.push(t);
  }
  own = false; grid.clear(); middle.clear();
  for (const t of bySize) if (placed.has(t.id)) each(t.x, t.y, t.pack, (g) => { let L = grid.get(g); if (!L) grid.set(g, (L = [])); L.push(t); });
  for (const t of late) inMiddle(t);
  let lost = 0;
  const beside = (t) => {
    const h = t.host, step = Math.max(0.5, t.pack * 0.35), seat = h.id + "|" + t.size, first = Math.floor(((h.pack + t.pack) / step) ** 2);
    const k = place(t, h.x, h.y, round.get(seat) || first, h.halo * 2 + 20 + t.pack); if (k < 0) { lost++; inMiddle(t); } else round.set(seat, k);
  };
  // first those whose line of hosts leads to a big family, then the rest: each little group round its own largest
  const later = []; for (const t of bySize) if (small(t)) { if (t.host && placed.has(t.host.id)) beside(t); else later.push(t); }
  const lone = []; for (const t of later) { if (t.host && !placed.has(t.host.id)) throw new Error("host not placed"); if (t.host) beside(t); else if (near[t.id].size) inMiddle(t); else lone.push(t); }
  for (const t of lone) inMiddle(t);
  // leaning to their kin the families pile up on one side: the ones furthest out take the free seats of the other, so the group fills its circle
  if (list.length > 60) {
    let w = 0, mx = 0, my = 0, area = 0; for (const t of list) { const a = t.pack ** 2; w += a; mx += t.x * a; my += t.y * a; area += (t.pack + 0.3) ** 2; } mx /= w; my /= w;
    for (const t of list) { t.x -= mx; t.y -= my; }
    const far = (t) => Math.hypot(t.x, t.y) + t.pack, was = Math.max(...list.map(far)), seatOf = list.map((t) => [t, t.x, t.y]);
    for (let r = Math.sqrt(area / 0.8); r < was; r *= 1.015) {
      rim = r; grid.clear(); middle.clear(); const out = [];
      for (const [t, x, y] of seatOf) { t.x = x; t.y = y; if (far(t) > r) out.push(t); else each(x, y, t.pack, (g) => { let L = grid.get(g); if (!L) grid.set(g, (L = [])); L.push(t); }); }
      out.sort((a, b) => b.pack - a.pack || a.id - b.id); let ok = true;
      for (const t of out) { const k = place(t, 0, 0, Math.max(0, (middle.get(t.size) || 0) - 50), r); if (k < 0) { ok = false; break; } middle.set(t.size, k); }
      if (ok) { log(`    drawn in from ${was.toFixed(0)} to ${r.toFixed(0)}: ${out.length} moved`); break; }
      for (const [t, x, y] of seatOf) { t.x = x; t.y = y; }
    }
  }
  const e = enclose(list.map((t) => ({ x: t.x, y: t.y, r: t.pack })));
  for (const t of list) { t.x -= e.x; t.y -= e.y; }
  return [e.r, lost, lone.length];
}
const groups = info.families.map(() => []);
for (const t of trees) if (!t.hidden) groups[t.fam].push(t);
const regions = [];
groups.forEach((g, fi) => { if (g.length) { const [r, lost, lone] = packRegion(g); regions.push({ fi, r: r + 6, trees: g }); log(`  ${info.families[fi]}: ${g.length} families, radius ${r.toFixed(0)}; ${lost} found no seat by their host, ${lone} have no kin`); } });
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
for (const R of set) { R.x -= whole.x; R.y -= whole.y; for (const t of R.trees) { t.x += R.x; t.y += R.y; } }
// families of one size change places as long as that brings kin nearer: every seat is already good, only who sits there changes
{ const pull = (t, x, y, not) => { let s = 0; for (const [q, w] of near[t.id]) { const o = trees[q]; if (o === not || o.x === undefined) continue; s += w * Math.log(1 + Math.hypot(o.x - x, o.y - y) / 12); } return s; };
  const seats = new Map(); for (const R of set) for (const t of R.trees) { const k = t.fam + "|" + t.size; (seats.get(k) || seats.set(k, []).get(k)).push(t); }
  const grids = new Map(); for (const [k, L] of seats) { if (L.length < 2) continue; const c = Math.max(4, Math.sqrt((Math.PI * regions.find((r) => r.fi === L[0].fam).r ** 2) / L.length) * 1.5), g = new Map(); for (const t of L) { const h = Math.floor(t.x / c) * 65537 + Math.floor(t.y / c); (g.get(h) || g.set(h, []).get(h)).push({ t, x: t.x, y: t.y }); } for (const b of g.values()) for (const e of b) e.t.seat = e; grids.set(k, { c, g }); }
  const cost = () => { let s = 0, w = 0; for (const R of set) for (const t of R.trees) for (const [q, c] of near[t.id]) { const o = trees[q]; if (o.x === undefined) continue; s += c * Math.hypot(o.x - t.x, o.y - t.y); w += c; } return s / w; };
  const all = set.flatMap((R) => R.trees), before = cost(); let moved = 0;
  for (let pass = 0; pass < 5; pass++) { moved = 0;
    for (const t of all) { const G1 = grids.get(t.fam + "|" + t.size), m = near[t.id]; if (!G1 || !m.size) continue;
      let ax = 0, ay = 0, w = 0, best = null, bw = -1; for (const [q, c] of m) { const o = trees[q]; if (o.x === undefined) continue; const v = c * (o.pack > t.pack ? 1.5 : 1); ax += o.x * v; ay += o.y * v; w += v; if (v > bw) { bw = v; best = o; } } if (!w) continue;
      let gain = 1e-6, to = null; const here = pull(t, t.x, t.y);
      for (const [x, y] of [[ax / w, ay / w], [best.x, best.y]]) { const cx = Math.floor(x / G1.c), cy = Math.floor(y / G1.c);
        for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) for (const e of G1.g.get(gx * 65537 + gy) || []) { const o = e.t; if (o === t) continue;
          const d = here + pull(o, o.x, o.y, t) - pull(t, e.x, e.y, o) - pull(o, t.x, t.y, t); if (d > gain) { gain = d; to = e; } } }
      if (to) { const o = to.t, s = t.seat; to.t = t; s.t = o; t.seat = to; o.seat = s; t.x = to.x; t.y = to.y; o.x = s.x; o.y = s.y; moved++; } }
    if (moved < all.length / 500) break; }
  log(`kin stand ${before.toFixed(0)} apart → ${cost().toFixed(0)}`); }
for (const R of set) {
  for (const t of R.trees) {
    // a family of two or three is a line: it points away from the middle of its group, the young end outermost, as in the big ones
    if (t.nodes.length > 1 && t.nodes.length < 8) { const a = Math.atan2(t.y - R.y, t.x - R.x), c = Math.cos(a), s = Math.sin(a); if (t.nodes.length < 4) { let mx = 0, my = 0; for (const n of t.nodes) { mx += xy[n * 2]; my += xy[n * 2 + 1]; } const b = a - Math.atan2(my, mx); const bc = Math.cos(b), bs = Math.sin(b); for (const n of t.nodes) { const x = xy[n * 2], y = xy[n * 2 + 1]; xy[n * 2] = x * bc - y * bs - c * t.R * 0.45; xy[n * 2 + 1] = x * bs + y * bc - s * t.R * 0.45; } } }
    for (const n of t.nodes) { xy[n * 2] += t.x; xy[n * 2 + 1] += t.y; }
    if (t.nodes.length >= 8) treeOut.push([t.root, +t.x.toFixed(2), +t.y.toFixed(2), +t.scale.toFixed(4), +t.R.toFixed(1)]);
  }
}

{ // of the six families standing nearest to a family of its group, how many are kin of it, or of its kin
  const c = 12, g = new Map(), all = set.flatMap((R) => R.trees); for (const t of all) { const h = Math.floor(t.x / c) * 65537 + Math.floor(t.y / c); (g.get(h) || g.set(h, []).get(h)).push(t); }
  let kin = 0, second = 0, n = 0; for (let k = 0; k < all.length; k += 7) { const t = all[k]; if (!near[t.id].size) continue; const L = []; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const o of g.get((Math.floor(t.x / c) + a) * 65537 + Math.floor(t.y / c) + b) || []) if (o !== t) L.push([Math.hypot(o.x - t.x, o.y - t.y) - o.pack, o]);
    L.sort((a, b) => a[0] - b[0]); for (const [, o] of L.slice(0, 6)) { n++; if (near[t.id].has(o.id)) kin++; else for (const q of near[t.id].keys()) if (near[q].has(o.id)) { second++; break; } } }
  log(`of a family's six nearest neighbours, ${((100 * kin) / n).toFixed(1)}% are its kin and ${((100 * second) / n).toFixed(1)}% kin of its kin`); }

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
