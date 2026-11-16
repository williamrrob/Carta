// reader/<lc>/gram/ (scripts/build-grammar.py) must agree with the reader's ids: every surface's rows exist,
// every reading index exists, the forms in Vor dem Gesetz the brief names have the right readings.
"use strict";
const fs = require("fs"), path = require("path"), assert = require("assert");
const ROOT = path.join(__dirname, "..");
let n = 0;
for (const lc of ["de", "fr"]) {
  const D = path.join(ROOT, "reader", lc, "gram");
  if (!fs.existsSync(D)) continue;
  const lex = JSON.parse(fs.readFileSync(path.join(ROOT, "reader", lc, "lex.json"), "utf8"));
  const T = JSON.parse(fs.readFileSync(path.join(D, "tags.json"), "utf8"));
  for (const f of fs.readdirSync(D)) {
    if (!/^[a-z_]\.json$/.test(f)) continue;
    const m = JSON.parse(fs.readFileSync(path.join(D, f), "utf8"));
    for (const [s, rows] of Object.entries(m)) for (const [i, rs] of Object.entries(rows)) {
      assert(lex[+i], `${lc} ${s}: row ${i} is not in lex.json`);
      for (const r of rs) assert(T.r[r], `${lc} ${s}: reading ${r} missing`);
      n++;
    }
  }
  const L = JSON.parse(fs.readFileSync(path.join(D, "lemma.json"), "utf8"));
  for (const [i, o] of Object.entries(L)) { assert(lex[+i]); if (o.dl != null) assert(lex[o.dl] && o.dl !== +i, `${lc} row ${i}: bad deck lemma`); }
}
// the brief's words in Vor dem Gesetz
const lex = JSON.parse(fs.readFileSync(path.join(ROOT, "reader", "de", "lex.json"), "utf8"));
const T = JSON.parse(fs.readFileSync(path.join(ROOT, "reader", "de", "gram", "tags.json"), "utf8"));
const read = (s, lemma) => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, "reader", "de", "gram", s[0].toLowerCase() + ".json"), "utf8"))[s] || {};
  const e = Object.entries(m).find(([i]) => lex[+i][0] === lemma);
  return e ? e[1].map((r) => T.r[r].map((t) => T.t[t]).sort().join(" ")) : [];
};
assert.deepStrictEqual(read("dem", "der"), ["dative masculine neuter singular"]);
assert(read("bat", "bitten").includes("first-person preterite singular third-person"));
assert(read("könne", "können").includes("first-person singular subjunctive-i third-person"));
assert(read("sei", "sein").some((r) => r.includes("subjunctive-i")));
assert(read("Gesetze", "Gesetz").includes("accusative genitive nominative plural"));
const terms = JSON.parse(fs.readFileSync(path.join(ROOT, "reader", "grammar", "terms.json"), "utf8"));
assert.strictEqual(terms.find((c) => c.t === "dative").n.de, "Dativ");
console.log(`grammar: ${n} surface readings agree with the reader; Vor dem Gesetz forms read right`);
