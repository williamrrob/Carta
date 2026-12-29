// Definitions shown in Learn (inlay, Check, Quiz) come from scripts/definitions.py.
// Every one must have balanced brackets and quotes, and none may be empty where the old build had text.
"use strict";
const fs = require("fs"), path = require("path"), assert = require("assert");
const ROOT = path.join(__dirname, "..");
function balanced(s) {
  let d = 0;
  for (const c of s) { if (c === "(" || c === "[") d++; else if (c === ")" || c === "]") { if (--d < 0) return false; } }
  const n = (ch) => s.split(ch).length - 1;
  return d === 0 && n("“") === n("”") && n('"') % 2 === 0;
}
let total = 0;
for (const lc of ["fr", "de"]) {
  const lex = JSON.parse(fs.readFileSync(path.join(ROOT, "reader", lc, "lex.json"), "utf8"));
  const bad = lex.filter((r) => r[1] && !balanced(r[1]));
  assert.strictEqual(bad.length, 0, `${lc}: ${bad.length} definitions with unbalanced brackets or quotes, e.g. ${bad.slice(0, 3).map((r) => r[0] + ": " + r[1]).join(" | ")}`);
  total += lex.length;
}
// the cases from the Nov 2026 brief
const de = JSON.parse(fs.readFileSync(path.join(ROOT, "reader", "de", "lex.json"), "utf8"));
const def = (w, pos) => (de.find((r) => r[0] === w && (!pos || (r[2] || "").split(",").includes(pos))) || [])[1] || "";
assert(!/misconstruction/.test(def("ein", "article")), "ein still shows a pointer sense");
assert(!/Separated form/.test(def("nach", "prep")), "nach still shows a pointer sense");
assert(/^to have\b/.test(def("haben")), "haben should open with 'to have': " + def("haben"));
assert(/^to be\b/.test(def("sein", "verb")), "sein should open with 'to be': " + def("sein", "verb"));
assert(/^to become\b/.test(def("werden")), "werden should open with 'to become': " + def("werden"));
assert.strictEqual(def("ich"), "I");
console.log(`definitions: ${total} rows, brackets and quotes balanced`);
