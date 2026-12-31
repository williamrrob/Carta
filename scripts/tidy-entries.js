#!/usr/bin/env node
/* tidy-entries.js — takes the dictionary editors' marks to each other out of words/: "[script needed]", "[Term?]", templates
   that didn't resolve. An example that is only such a template goes. Safe to run again.   node scripts/tidy-entries.js */
"use strict";
const fs = require("fs"), path = require("path"), { tidyText } = require("./lexeme-lib.js"), { stringifyShard } = require("./shard-format.js");
const W = path.join(__dirname, "..", "words"), MARK = /\[(?:script needed|Term\?)\]|(?:Wikipedia){2,}|\[\[File:|`lsqb`|\{\{|\(Please check if this is already defined|\(This etymology is missing/;
const CODE = new Set(["titlecase"]);   // its example is about {{ }} itself
const DRY = process.argv.includes("--dry"), log = [];
// code and addresses left in the text: tags, unfinished links, web addresses, the names of TeX styles
const LEFT = /<\/?(?:i|b|span|div|sup|sub|small|br|ref|a|abbr)\b[^>]*>|\[\[|\]\]|https?:\/\/|\b(?:script|display|scriptscript)style\b|\\?\boperatorname\b/i;
function plain(t) {
  let o = t.replace(/<\/?(?:i|b|span|div|sup|sub|small|br|ref|a|abbr)\b[^>]*>/gi, "");
  o = o.replace(/\[\[\[([^\[\]]*)\]\]\]/g, (m, x) => (/^Thesaurus:/.test(x) ? "" : "[" + x + "]")).replace(/\[\[([^\[\]|]*)\|([^\[\]]*)\]\]/g, "$2").replace(/\[\[([^\[\]|]*)\]\]/g, "$1");
  // an address the sentence is about ("evaluated in the context of http://…, corresponds to") stays
  if (!/https?:\/\/[^\s)\]”"]+,?\s+(?:[-–—]|\p{Ll})/u.test(o) && !/\b(?:URL|address|link|website|domain|browser)s?\b/i.test(o)) o = o.replace(/\s*[(\[]?\s*(?:(?:available |accessed )?(?:at|from|see|via):?\s+)?https?:\/\/[^\s)\]”"]+[)\]]?/gi, (m) => (/[)\]]$/.test(m) && !/^\s*[(\[]/.test(m) ? m.slice(-1) : ""));
  o = o.replace(/\\?\b(?:scriptscript|script|display)style\b\s*/g, "").replace(/\\?\boperatorname\b\s*/g, "");
  return o.replace(/\s+([,.;:)])/g, "$1").replace(/\(\s*\)/g, "").replace(/ {2,}/g, " ").replace(/[\s,;]+$/, "").trim();
}
const fix = (o, k, w) => { const v = o[k]; if (typeof v !== "string" || !LEFT.test(v)) return false; const t = plain(v); if (t === v) return false; log.push(w + "." + k + ": " + v.slice(0, 160) + "\n      → " + t.slice(0, 160)); if (t) o[k] = t; else delete o[k]; return true; };
// "Rule by the people, such as" stands before "Rule by the people, such as: a form in which…": the second says it whole. And a line that
// ends on "of", with its continuations beneath, is put in front of them.
function leads(d, w) {
  let hit = false;
  for (let k = 0; k < d.length - 1; k++) {
    const g = (d[k].g || "").trim(), nx = d[k + 1].g || "", same = (y) => y.p === d[k].p;
    if (!g || /[.!?)”"]$/.test(g) || !same(d[k + 1])) continue;
    const bare = g.replace(/[\s,:;]+$/, "");
    if (nx.startsWith(bare + ":")) {
      let j = k + 1; while (j < d.length && same(d[j]) && (d[j].g || "").startsWith(bare + ":")) j++;
      if (d[k].x) { const to = d.slice(k + 1, j).find((y) => !y.x); if (!to) { if (d[k].g !== bare + ":") { d[k].g = bare + ":"; hit = true; } continue; } to.x = d[k].x; for (const q of Object.keys(d[k])) if (q !== "x" && /^x/.test(q) && to[q] === undefined) to[q] = d[k][q]; }
      log.push(w + ": lead-in dropped: " + g.slice(0, 120)); d.splice(k, 1); k--; hit = true;
    } else if (/\b(?:of|the|a|an|to|in|for|with|by|from|as)$/i.test(bare) && /^\p{Ll}/u.test(nx) && !/^to\b/.test(nx) && /^\p{Lu}/u.test(g)) {
      let j = k + 1; while (j < d.length && same(d[j]) && /^\p{Ll}/u.test(d[j].g || "")) { d[j].g = bare + ": " + d[j].g; j++; }
      if (d[k].x) { const to = d.slice(k + 1, j).find((y) => !y.x); if (to) to.x = d[k].x; }
      log.push(w + ": joined: " + d[k + 1].g.slice(0, 140)); d.splice(k, 1); k--; hit = true;
    }
  }
  for (let k = d.length - 1; k >= 0; k--) { const g = d[k].g; if (typeof g !== "string") continue; const t = g.replace(/^[\s.,;:)\]]+(?=\s*\S)/, "").trim(); if (/^[\s.,;:)\]]*$/.test(g)) { log.push(w + ": empty: " + JSON.stringify(g)); if (d.length > 1) d.splice(k, 1); hit = true; } else if (t !== g && /^[.,;:)\]]/.test(g)) { log.push(w + ": start: " + g.slice(0, 60)); d[k].g = t; hit = true; } }
  return hit;
}
let n = 0;
for (const f of fs.readdirSync(W)) {
  if (!f.endsWith(".json")) continue; const p = path.join(W, f), j = JSON.parse(fs.readFileSync(p, "utf8")); let hit = false;
  for (const w in j) {
    const r = j[w]; if (CODE.has(w)) continue;
    // synonyms by sense, keyed by the synonym: "[Term?]" is none, "see: public transport" is public transport
    for (const f in r) if (r[f] && typeof r[f] === "object" && !Array.isArray(r[f])) for (const k of Object.keys(r[f])) if (/^\[(?:Term\?|script needed)\]$|^see(?: also)?: ./i.test(k)) { const t = k.replace(/^see(?: also)?: /i, ""), v = r[f][k]; delete r[f][k]; if (t !== k && !r[f][t]) r[f][t] = v; hit = true; n++; }
    for (const f of ["s", "a"]) if (Array.isArray(r[f]) && r[f].some((x) => typeof x === "string" && /^\[(?:Term\?|script needed)\]$|^see(?: also)?: ./i.test(x))) { r[f] = [...new Set(r[f].map((x) => x.replace(/^see(?: also)?: /i, "")).filter((x) => !/^\[(?:Term\?|script needed)\]$/.test(x)))]; hit = true; n++; }
    for (const d of r.d || []) for (const k of ["g", "x"]) if (fix(d, k, w)) { hit = true; n++; }
    if (fix(r, "e", w)) { hit = true; n++; } for (const q of r.wp || []) for (const k of ["g", "t"]) if (fix(q, k, w)) { hit = true; n++; }
    for (const L of ["r", "s", "a"]) if (Array.isArray(r[L]) && r[L].some((x) => typeof x === "string" && LEFT.test(x))) { r[L] = r[L].map((x) => (typeof x === "string" && LEFT.test(x) ? plain(x) : x)).filter(Boolean); hit = true; n++; }
    if (Array.isArray(r.d) && leads(r.d, w)) { hit = true; n++; }
    if (r.e && MARK.test(r.e)) { r.e = tidyText(r.e); hit = true; n++; }
    for (const d of r.d || []) if (d.x && MARK.test(d.x)) { if (d.x.includes("{{")) delete d.x; else d.x = tidyText(d.x); hit = true; n++; }
    if (r.r && r.r.some((x) => MARK.test(x))) { r.r = r.r.map((x) => (MARK.test(x) ? x.replace(/\s*\(Please check if this is already defined.*$/s, "").trim() : x)).filter(Boolean); if (!r.r.length) delete r.r; hit = true; n++; }
  }
  if (hit && !DRY) fs.writeFileSync(p, stringifyShard(j));
}
if (DRY) console.log(log.join("\n"));
console.log(n + " fields tidied");
