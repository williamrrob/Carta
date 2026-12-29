// scripts/lexeme-lib.js: citations that used to become junk points on the map.
"use strict";
const assert = require("assert"), { junk, firstSpelling, relations } = require("../scripts/lexeme-lib.js");
for (const t of ["", "+", "[Term?]", "*[Term?]", "[script needed]", "ine-pro:", "-idehttps://example.org/x"]) assert(junk(t), t + " is not a word");
for (const t of ["*-tis", "canto", "श्रीराम", "h₂ner-", "ad lib"]) assert(!junk(t), t + " is a word");
assert.strictEqual(firstSpelling("silver,selver,sulver"), "silver"); assert.strictEqual(firstSpelling("werre//wyrre"), "werre"); assert.strictEqual(firstSpelling("tri- < trēs"), "tri-"); assert.strictEqual(firstSpelling("dúnn]"), "dúnn"); assert.strictEqual(firstSpelling("placitus [diēs]"), "placitus [diēs]"); assert.strictEqual(firstSpelling("ready, steady"), "ready, steady");
const to = (l, ...et) => relations({ w: "x", l, et }).map((r) => r.to.c + "|" + r.to.t);
assert.deepStrictEqual(to("gem-pro", { n: "suffix", a: ["gem-pro", "*ga", "*tis"] }), ["gem-pro|*ga", "gem-pro|*-tis"], "a reconstructed ending keeps its asterisk in front");
assert.deepStrictEqual(to("gem-pro", { n: "suffix", a: ["gem-pro", "*ga", "*-tis"] }), ["gem-pro|*ga", "gem-pro|*-tis"]);
assert.deepStrictEqual(to("en", { n: "suffix", a: ["en", "sister", "ly"] }), ["en|sister", "en|-ly"]);
assert.deepStrictEqual(to("en", { n: "bor", a: ["en", "fr", "fr:sous-vide"] }), ["fr|sous-vide"]);
assert.deepStrictEqual(to("en", { n: "bor", a: ["en", "fr", "[Term?]"] }), []);
// every language on the map has a real name: no codes, no "Hindi and Sanskrit", no half of "Indo-European"
const info = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "../graph/info.json"), "utf8"));
assert.deepStrictEqual(info.langs.filter((l) => /^\p{Ll}|[<>:,/]| and | or |^(Indo|Proto)$/u.test(l)), [], "language names");
console.log("Citations are read as words.");
