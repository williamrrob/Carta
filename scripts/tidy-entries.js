#!/usr/bin/env node
/* tidy-entries.js — takes the dictionary editors' marks to each other out of words/: "[script needed]", "[Term?]", templates
   that didn't resolve. An example that is only such a template goes. Safe to run again.   node scripts/tidy-entries.js */
"use strict";
const fs = require("fs"), path = require("path"), { tidyText } = require("./lexeme-lib.js"), { stringifyShard } = require("./shard-format.js");
const W = path.join(__dirname, "..", "words"), MARK = /\[(?:script needed|Term\?)\]|(?:Wikipedia){2,}|\[\[File:|`lsqb`|\{\{|\(Please check if this is already defined|\(This etymology is missing/;
const CODE = new Set(["titlecase"]);   // its example is about {{ }} itself
let n = 0;
for (const f of fs.readdirSync(W)) {
  if (!f.endsWith(".json")) continue; const p = path.join(W, f), j = JSON.parse(fs.readFileSync(p, "utf8")); let hit = false;
  for (const w in j) {
    const r = j[w]; if (CODE.has(w)) continue;
    // synonyms by sense, keyed by the synonym: "[Term?]" is none, "see: public transport" is public transport
    for (const f in r) if (r[f] && typeof r[f] === "object" && !Array.isArray(r[f])) for (const k of Object.keys(r[f])) if (/^\[(?:Term\?|script needed)\]$|^see(?: also)?: ./i.test(k)) { const t = k.replace(/^see(?: also)?: /i, ""), v = r[f][k]; delete r[f][k]; if (t !== k && !r[f][t]) r[f][t] = v; hit = true; n++; }
    for (const f of ["s", "a"]) if (Array.isArray(r[f]) && r[f].some((x) => typeof x === "string" && /^\[(?:Term\?|script needed)\]$|^see(?: also)?: ./i.test(x))) { r[f] = [...new Set(r[f].map((x) => x.replace(/^see(?: also)?: /i, "")).filter((x) => !/^\[(?:Term\?|script needed)\]$/.test(x)))]; hit = true; n++; }
    if (r.e && MARK.test(r.e)) { r.e = tidyText(r.e); hit = true; n++; }
    for (const d of r.d || []) if (d.x && MARK.test(d.x)) { if (d.x.includes("{{")) delete d.x; else d.x = tidyText(d.x); hit = true; n++; }
    if (r.r && r.r.some((x) => MARK.test(x))) { r.r = r.r.map((x) => (MARK.test(x) ? x.replace(/\s*\(Please check if this is already defined.*$/s, "").trim() : x)).filter(Boolean); if (!r.r.length) delete r.r; hit = true; n++; }
  }
  if (hit) fs.writeFileSync(p, stringifyShard(j));
}
console.log(n + " fields tidied");
