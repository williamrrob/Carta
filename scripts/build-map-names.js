#!/usr/bin/env node
/*
 * build-map-names.js: the word each family goes by on the zoomed-out map.   node scripts/build-map-names.js
 *
 * A family is headed by its oldest form (*wed-, *steh₂-), which says little at a glance. The map letters
 * it with one of its own living words instead ("water", "stand"), the old form small beneath: nothing is
 * written here, a word is only chosen. Best is a common word whose meaning is the root's: the root's
 * gloss names it (*wed- "water, wet" → water), or its own first definition shares the root's words; then
 * a common one near the root. One choice for each of the four languages, for when others are hidden.
 *
 * Reads graph/ (labels, tree, lang, drawn, fold, n/), review/ranks.tsv and the readers' word frequencies.
 * Writes graph/names.bin: Int32 [root, English, French, German, Latin] per family of 4 or more, -1 for none,
 * the biggest family first. Run after the reader build (it needs the frequencies), before pack-map.js.
 */
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, ".."), G = path.join(ROOT, "graph");
const bin = (f) => { const b = fs.readFileSync(path.join(G, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const info = JSON.parse(fs.readFileSync(path.join(G, "info.json"), "utf8")), labels = JSON.parse(fs.readFileSync(path.join(G, "labels.json"), "utf8"));
const N = info.n, parent = new Int32Array(bin("tree.bin")), lang = new Uint16Array(bin("lang.bin")), kind = new Uint8Array(bin("edgekind.bin"));
const bits = (f) => { const b = new Uint8Array(bin(f)); return (i) => (b[i >> 3] >> (i & 7)) & 1; }, drawn = bits("drawn.bin"), fold = bits("fold.bin");
const FOUR = ["English", "French", "German", "Latin"], four = info.langs.map((l) => FOUR.indexOf(l));

// ---- how common a word is, 0 to 8 (Zipf: 6 = once in a thousand words… 3 = once in a million) ---------
const zipf = new Float32Array(N), enRank = new Map();
for (const line of fs.readFileSync(path.join(ROOT, "review", "ranks.tsv"), "utf8").split("\n").slice(1)) { const [w, r] = line.split("\t"); if (r) enRank.set(w, +r); }
for (let i = 0; i < N; i++) if (four[lang[i]] === 0) { const r = enRank.get(labels[i].toLowerCase()); if (r) zipf[i] = Math.max(0, 7.7 - Math.log10(r)); }
for (const lc of ["fr", "de"]) for (const x of JSON.parse(fs.readFileSync(path.join(ROOT, "reader", lc, "lex.json"), "utf8"))) if (x[6] >= 0) zipf[x[6]] = Math.max(zipf[x[6]], x[3] / 10);

// Counts ignore capitals, so harry and garland are mostly the names Harry and Garland; and a word lately taken from far off
// (dal, from Hindi) says little about an old family.
const alsoName = new Set(); for (let i = 0; i < N; i++) if (four[lang[i]] === 0 && /^\p{Lu}\p{Ll}/u.test(labels[i])) alsoName.add(labels[i].toLowerCase());
const HOME = /^(?:(?:Old |Middle |Anglo-)?(?:English|French|Norman)|.*Latin|Old Norse|Ancient Greek|Proto-.*|(?:Old |Middle )?(?:High |Low )?(?:German|Dutch|Saxon)|Old Dutch|Italian)$/;
const far = (i) => { const p = parent[i]; return p >= 0 && !HOME.test(info.langs[lang[p]]); };

// ---- families -------------------------------------------------------------------------------------
const kids = Array.from({ length: N }, () => null); for (let i = 0; i < N; i++) if (parent[i] >= 0 && drawn(i)) (kids[parent[i]] || (kids[parent[i]] = [])).push(i);
const fams = []; const affix = (t) => /^\*?[-‐]|[-‐]$/.test(t);
for (let r = 0; r < N; r++) {
  if (parent[r] >= 0 || !drawn(r) || !kids[r]) continue;
  const nodes = [r], depth = [0]; for (let k = 0; k < nodes.length; k++) for (const c of kids[nodes[k]] || []) { nodes.push(c); depth.push(depth[k] + 1); }
  if (nodes.length >= 4) fams.push({ r, nodes, depth });
}
fams.sort((a, b) => b.nodes.length - a.nodes.length || a.r - b.r);

// of the English points spelled alike the one with most built on it has most of the count: train the vehicle, not train "whale oil"
const under = new Int32Array(N); for (let i = 0; i < N; i++) { let p = parent[i]; for (let n = 0; p >= 0 && n < 60; n++) { under[p]++; p = parent[p]; } }
const chiefOf = new Map(), CHIEFS = JSON.parse(fs.readFileSync(path.join(ROOT, "graph", "info.json"), "utf8")).chief || []; for (let i = 0; i < N; i++) if (four[lang[i]] === 0) { const c = chiefOf.get(labels[i]); if (c === undefined || under[i] > under[c]) chiefOf.set(labels[i], i); }
for (const i of CHIEFS) if (four[lang[i]] === 0) chiefOf.set(labels[i], i);   // the map's own choice, where it made one

// ---- meanings ---------------------------------------------------------------------------------------
const chunks = new Map(), det = (i) => { const c = Math.floor(i / info.chunk); let m = chunks.get(c); if (!m) chunks.set(c, (m = JSON.parse(fs.readFileSync(path.join(G, "n", c + ".json"), "utf8")))); return m[i] || {}; };
const STOP = new Set("a an the of to in or and for with as on from by that which who be is are was it its one this these those some any etc used form something someone somebody thing oneself especially usually often not very more most other into out up at".split(" "));
const stem = (w) => w.length < 4 ? w : w.replace(/(?:ies)$/, "y").replace(/(?:ing|ed|es|s|er|en|ly|ness)$/, (x, k) => (k >= 3 ? "" : x)).replace(/(.)\1$/, "$1").replace(/e$/, "");
const terms = (s) => (String(s || "").toLowerCase().match(/\p{L}+/gu) || []).filter((w) => !STOP.has(w)).map(stem);
// words that hold sentences together: a family goes by one only if that is what its root means
const LITTLE = new Set("inter at by of to in on up as or if so an the and but not no nor for from with than then that this these those there here he she it we you they me my his her him its our your their be is are was were am been do does did have has had will would can could may might shall should must about after again all also any because before between both each few into just more most much now only other over own same some such through too under until very while one off out down get got upon let yet per via le la un une et de du des les au en sur par pour que qui ne pas der die das und zu von mit auf".split(" "));
const NAME = /\b(?:given name|surname|nickname|diminutive of the|(?:a|the) (?:federal )?(?:state|city|town|municipality|village|river|country|district|canton) (?:in|of)\b)/i;
// lower-case words whose count is mostly somebody's name (checked by eye)
const given = new Set("harry terry august holly louis cole mary robin marceline isabelle ben ken ray jack frank".split(" "));
const out = [], used = new Set();
for (const f of fams) {
  // what the family is about: the root's own gloss, else its nearest glossed old forms'
  const about = new Map(), said = new Set(); const add = (s, w) => terms(s).forEach((t, k) => about.set(t, Math.max(about.get(t) || 0, w * (k < 4 ? 1 : 0.6))));
  const g0 = det(f.r).g || det(f.r).sd; if (g0) { add(g0, 1); for (const w of g0.toLowerCase().match(/\p{L}+/gu) || []) said.add(w); }
  if (!about.size) for (let k = 1; k < f.nodes.length && k < 60; k++) if (four[lang[f.nodes[k]]] < 0 && f.depth[k] <= 2) add(det(f.nodes[k]).g, 0.6);
  const cands = [[], [], [], []];
  const common = new Map(); for (const i of f.nodes) if (four[lang[i]] === 0 && zipf[i] > 3.4 && labels[i].length > 2) common.set(labels[i], Math.max(common.get(labels[i]) || 0, zipf[i]));
  const own = new Set(f.nodes.filter((i) => four[lang[i]] === 0 && zipf[i] > 2).map((i) => labels[i]));
  const plainer = (w, z) => { for (let a = 0; a < w.length; a++) for (let b = a + 3; b <= w.length; b++) if (b - a < w.length && (a === 0 || b === w.length)) { const c = common.get(w.slice(a, b)); if (c && c > z - 0.6) return true; } return false; };
  f.nodes.forEach((i, k) => {
    const l = four[lang[i]]; if (l < 0) return;
    const w = labels[i]; if (affix(w) || /\s/.test(w) || w.length < 2) return;
    const d = det(i), z = zipf[i];
    let s = z * 1.0 - f.depth[k] * 0.12;
    const named = l === 0 && about.has(stem(w.toLowerCase())) || (l === 0 && said.has(w)); if (named) s += said.has(w) ? 3.8 : 2.4;   // the root's gloss names this word
    if (LITTLE.has(w.toLowerCase()) && !(l === 0 && said.has(w))) s -= 3;
    const def = terms(d.sd || d.g).slice(0, 8), hit = def.reduce((m, t) => Math.max(m, about.get(t) || 0), 0); s += 1.4 * hit;   // its own meaning is the root's
    if (l > 0 && def.length && about.has(def[0])) s += 1.4;
    if (/^\p{Lu}/u.test(w) && (l !== 2 || NAME.test(d.sd || d.g || ""))) s -= 2.5;   // a name; German writes every noun large, so there the meaning tells: Klaus, Bayern
    if (/\.$/.test(w) || (w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase())) s -= 2;   // Dr., NATO
    if (d.o && !named) s -= 1.5;                                                    // shares its spelling with a commoner word: its count is mostly the other's
    if (l === 0 && !named && hit < 0.5 && alsoName.has(w) && z < 4 && (kids[i] || []).length < 12) s -= 1.6;
    if (l < 2 && !said.has(w) && given.has(w)) s -= 2.5;
    if (l === 1 && !z) s -= 1.5;                                        // chorévêque: no French you'd meet
    if (l === 0 && !named && far(i)) s -= 1;
    if (w.length < 3 && !named) s -= 1.5;                                // id: mostly the abbreviation
    if (fold(i)) s -= 1.5;
    if (l === 0 && !named && chiefOf.get(w) !== i && under[i] < under[chiefOf.get(w)] * 0.8) s -= 1.2;
    if (l === 0 && z < 4) s -= (4 - z) * (named ? 0.3 : hit >= 0.5 ? 0.4 : 0.65) + (z < 3 ? 0.4 : 0);         // a word you'd have to look up tells you little: electric, not electrum
    if (l === 0 && /[eo]r$/.test(w) && w.length > 4 && [w.slice(0, -2), w.slice(0, -2) + "e"].some((b) => own.has(b))) s -= 0.7;   // create, not creator
    if (l === 0 && !named && hit >= 0.5 && alsoName.has(w) && z < 4) s -= 1.6;
    if (l === 0 && !said.has(w) && z < 3.6) s -= hit >= 0.5 ? 0.7 : 1.1;                         // river, not rive; off, not aft
    if (l === 0 && z > 5.2) s -= (z - 5.2) * 0.6;                             // of, that, be: common, but they name nothing
    if (l === 3) s += Math.log2(1 + (kids[i] ? kids[i].length : 0)) * 0.5;   // Latin has no counts: the word more came from
    if (l === 0 && !said.has(w)) { s -= Math.max(0, w.length - 6) * 0.16; if (w.length > 5 && /(?:tion|sion|al|ity|ous|ly|ile|ive|ure|ment|ance|ence|ant|ent|ate|ete|ic|or)$/.test(w)) s -= 0.8; }   // a plain word before a learned one: bite, not fissile
    if (l === 0 && plainer(w, z)) s -= 1.2;                              // foot, not afoot or footpath
    if ((kind[i] & 7) === 4) s -= 0.8;                                    // built with another word
    cands[l].push([s, i]);
  });
  // two families by one name tell you little: the smaller takes its next best if that is nearly as good
  const best = cands.map((c, l) => { c.sort((a, b) => b[0] - a[0] || a[1] - b[1]); const c0 = c.find((x) => x[0] > c[0][0] - 0.5 && !used.has(l + labels[x[1]].toLowerCase())) || c[0]; if (!c0) return -1; used.add(l + labels[c0[1]].toLowerCase()); return c0[1]; });
  // basiation, crincer: an English word nobody meets names a family worse than French baiser does
  if (best[0] >= 0 && zipf[best[0]] < 2.4) { const o = [1, 2].find((l) => best[l] >= 0 && zipf[best[l]] >= 3.4); if (o) best[0] = -1; }
  if (process.env.WHY && best[0] >= 0 && process.env.WHY.split(",").includes(labels[best[0]])) console.log(labels[f.r], "|", det(f.r).g || "", "|", cands[0].slice(0, 7).map(([s, i]) => labels[i] + " " + s.toFixed(1) + " z" + zipf[i].toFixed(1)).join(", "));
  out.push(f.r, ...best);
}
fs.writeFileSync(path.join(G, "names.bin"), Buffer.from(Int32Array.from(out).buffer));
const n = out.length / 5; let en = 0; for (let k = 0; k < n; k++) if (out[k * 5 + 1] >= 0) en++;
console.log(`${n} families named, ${en} with an English word`);
if (process.env.SHOW) for (let k = 0; k < n; k += k < 150 ? 1 : Math.ceil(n / 120)) console.log(labels[out[k * 5]].padEnd(14), String(det(out[k * 5]).g || "").slice(0, 34).padEnd(36), out.slice(k * 5 + 1, k * 5 + 5).map((i) => (i < 0 ? "–" : labels[i])).join(" · "));
