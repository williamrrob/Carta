#!/usr/bin/env node
/* reader/<lc>/where.json: { lex row: [band…] }, up to 4 bands of excerpts (easiest first) with that word in them, so learn.js
   can bring a word you missed back without reading every band. Run after the excerpts are final: node scripts/build-where.js */
"use strict";
const fs = require("fs"), path = require("path"), ROOT = path.join(__dirname, "..");
for (const lc of ["fr", "de"]) {
  const D = path.join(ROOT, "reader", lc), n = JSON.parse(fs.readFileSync(path.join(D, "index.json"), "utf8")).bands.length, w = {};
  for (let b = 0; b < n; b++) for (const q of JSON.parse(fs.readFileSync(path.join(D, "q", b + ".json"), "utf8"))) for (const x of q.w) if (x[2] >= 0) { const a = w[x[2]] || (w[x[2]] = []); if (a.length < 4 && a[a.length - 1] !== b) a.push(b); }
  fs.writeFileSync(path.join(D, "where.json"), JSON.stringify(w)); console.log(lc, Object.keys(w).length, "words,", (fs.statSync(path.join(D, "where.json")).size / 1024).toFixed(0), "KB");
}
