#!/usr/bin/env node
/* reader/en.json: what Check knows of English. s: for a common word, its synonyms in the dictionary (single words, common
   ones first); v: the other common words, so a slip of the finger ("huose") can be told from another word ("horse").
   node scripts/build-english.js, then npm run stamp. Read by check.js. */
"use strict";
const fs = require("fs"), path = require("path"), ROOT = path.join(__dirname, ".."), W = path.join(ROOT, "words");
const rank = new Map(fs.readFileSync(path.join(ROOT, "review", "ranks.tsv"), "utf8").split("\n").map((l, i) => { const c = l.split("\t"); return [c[0], +c[1] || i + 1]; }));
const plain = (w) => /^[a-z]{2,}$/.test(w), used = new Set();
for (const lc of ["fr", "de"]) for (const L of JSON.parse(fs.readFileSync(path.join(ROOT, "reader", lc, "lex.json"), "utf8"))) for (const m of String(L[1] || "").toLowerCase().match(/[a-z]+/g) || []) used.add(m);
const s = {}, v = [];
for (const f of fs.readdirSync(W).sort()) for (const [w, r] of Object.entries(JSON.parse(fs.readFileSync(path.join(W, f), "utf8")))) {
  if (!plain(w)) continue; const k = rank.get(w) || 1e9; if (k > 40000 && !used.has(w)) continue;
  const syn = [...new Set((r.s || []).filter((x) => plain(x) && x !== w && (rank.get(x) || 1e9) <= 20000))].sort((a, b) => rank.get(a) - rank.get(b)).slice(0, 16);
  if (syn.length) s[w] = syn.join(" "); else if (k <= 40000) v.push(w);
}
fs.writeFileSync(path.join(ROOT, "reader", "en.json"), JSON.stringify({ s, v: v.join(" ") }));
console.log(`${Object.keys(s).length} words with synonyms, ${v.length} others, ${(fs.statSync(path.join(ROOT, "reader", "en.json")).size / 1024).toFixed(0)} KB`);
