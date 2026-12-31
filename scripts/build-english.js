#!/usr/bin/env node
/* reader/en.json: what Check knows of English. s: for a common word, its synonyms: the ones its entry lists, the words its
   definitions are (glad: "pleased, happy, gratified"), and the words that stand side by side as one meaning of foreign words
   again and again (heureux, froh, laetus: "happy, glad"); single words, common ones first; v: the other common words, so a slip of the finger ("huose") can be told from another word ("horse").
   node scripts/build-english.js, then npm run stamp. Read by check.js. */
"use strict";
const fs = require("fs"), path = require("path"), ROOT = path.join(__dirname, ".."), W = path.join(ROOT, "words");
const rank = new Map(fs.readFileSync(path.join(ROOT, "review", "ranks.tsv"), "utf8").split("\n").map((l, i) => { const c = l.split("\t"); return [c[0], +c[1] || i + 1]; }));
const plain = (w) => /^[a-z]{2,}$/.test(w), used = new Set();
for (const lc of ["fr", "de"]) for (const L of JSON.parse(fs.readFileSync(path.join(ROOT, "reader", lc, "lex.json"), "utf8"))) for (const m of String(L[1] || "").toLowerCase().match(/[a-z]+/g) || []) used.add(m);
// "happy, glad; to be pleased" → [[happy, glad]]: the single words of a gloss's lists
const lists = (g) => String(g || "").toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, " ").split(/[;.]/).map((p) => [...new Set(p.split(/,|\bor\b/).map((x) => x.trim().replace(/^(?:to|a|an|the) /, "")).filter(plain))]).filter((a) => a.length > 1);
const both = new Map(), one = new Map(), G = path.join(ROOT, "graph"), langs = JSON.parse(fs.readFileSync(path.join(G, "info.json"), "utf8")).langs, lb = fs.readFileSync(path.join(G, "lang.bin")), lang = new Uint16Array(lb.buffer.slice(lb.byteOffset, lb.byteOffset + lb.length)), chunk = JSON.parse(fs.readFileSync(path.join(G, "info.json"), "utf8")).chunk;
for (const f of fs.readdirSync(path.join(G, "n"))) { const d = JSON.parse(fs.readFileSync(path.join(G, "n", f), "utf8")), c = parseInt(f, 10) * chunk;
  for (const [k, x] of Object.entries(d)) { if (langs[lang[Array.isArray(d) ? c + +k : +k]] === "English") continue;
    for (const a of lists(x && x.g)) { if (a.length > 5) continue; for (const w of a) { one.set(w, (one.get(w) || 0) + 1); for (const u of a) if (u !== w) { let m = both.get(w); if (!m) both.set(w, (m = new Map())); m.set(u, (m.get(u) || 0) + 1); } } } } }
const beside = (w) => [...(both.get(w) || [])].filter(([u, n]) => n >= 4 && n / Math.min(one.get(w), one.get(u)) >= 0.02 || n >= 2 && n / Math.min(one.get(w), one.get(u)) >= 0.08).map((x) => x[0]);
const defs = (r) => (r.d || []).slice(0, 8).flatMap((m) => { const t = String(m && m.g || "").toLowerCase().replace(/\.$/, "").replace(/\([^)]*\)/g, " "); const a = t.split(/[,;]|\bor\b/).map((x) => x.trim().replace(/^(?:to|a|an|the) /, "")); return a.every(plain) ? a : []; });
const s = {}, v = [];
for (const f of fs.readdirSync(W).sort()) for (const [w, r] of Object.entries(JSON.parse(fs.readFileSync(path.join(W, f), "utf8")))) {
  if (!plain(w)) continue; const k = rank.get(w) || 1e9; if (k > 40000 && !used.has(w)) continue;
  const syn = [...new Set((r.s || []).concat(defs(r), beside(w)).filter((x) => plain(x) && x !== w && !(r.a || []).includes(x) && (rank.get(x) || 1e9) <= 20000))].sort((a, b) => rank.get(a) - rank.get(b)).slice(0, 28);
  if (syn.length) s[w] = syn.join(" "); else if (k <= 40000) v.push(w);
}
fs.writeFileSync(path.join(ROOT, "reader", "en.json"), JSON.stringify({ s, v: v.join(" ") }));
console.log(`${Object.keys(s).length} words with synonyms, ${v.length} others, ${(fs.statSync(path.join(ROOT, "reader", "en.json")).size / 1024).toFixed(0)} KB`);
