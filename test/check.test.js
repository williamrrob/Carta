// Learn's Check (check.js) marks what you missed, not how you put it; and search's rules for forms (forms.js).
"use strict";
const assert = require("assert"), fs = require("fs"), path = require("path");
const F = require("../forms.js");
assert(F.regular("boxes").includes("box")); assert(F.regular("stopped").includes("stop")); assert(F.regular("making").includes("make")); assert(F.regular("cities").includes("city"));
assert.strictEqual(F.fold("aujourd’hui"), "aujourd'hui"); assert.strictEqual(F.fold("ὕδωρ"), "υδωρ");
assert.deepStrictEqual(F.respelled("maedchen")[0], ["German", "madchen"]); assert(F.respelled("uinum").some((x) => x[0] === "Latin" && x[1] === "vinum"));
const has = (f, k) => { const p = path.join(__dirname, "../graph/forms", f + ".json"); return fs.existsSync(p) && k in JSON.parse(fs.readFileSync(p, "utf8")); };
assert(has("en", "geese"), "geese leads to goose"); assert(has("la-a", "am"), "amavit leads to amo");
console.log("Search knows a word by its forms.");

const Check = require("../check.js"), en = JSON.parse(fs.readFileSync(path.join(__dirname, "../reader/en.json"), "utf8")), C = Check(en);
const mark = (sense, mine, ref) => { const r = C.judge([{ id: 1, senses: [].concat(sense) }], mine, ref || ""); return r.got.includes(1) ? "got" : r.missed.includes(1) ? "missed" : "open"; };
for (const [s, m] of [["to have", "he had a dog"], ["man", "two men came"], ["to stop", "she stopped"], ["colour", "the color red"], ["happy", "full of happiness"], ["to begin", "it started to rain"], ["house", "the hosue was old"]]) assert.strictEqual(mark(s, m, "x " + s.replace(/^to /, "")), "got", s + " in “" + m + "”");
assert.strictEqual(mark("flower", "the river flows", "the flower"), "missed", "flow is not flower");
assert.strictEqual(mark("dog", "a cat sat", "the dog sat"), "missed"); assert.strictEqual(mark("dog", "a cat sat", "the animal sat"), "open", "the translation shown doesn't say it either");
for (const [s, m] of [["set of people", "the people of the town"], ["easy; simple, plain; straightforward; just, simply", "I just forgot"], ["silence", "if I stay silent"], ["hostilely", "with hostility"], ["to throw", "she flung it away"], ["today; nowadays", "these days"], ["ice-cold", "an icy breath"]]) assert.strictEqual(mark(s, m, "x " + s), "got", s + " in " + m);
for (const [s, m] of [["plant", "the animal slept"], ["late spring", "it was a late autumn"]]) assert.strictEqual(mark(s, m, s), "missed", s + " isn't in " + m);
for (const [s, m] of [["to know; to be familiar with", "a good man"], ["just as well, might as well; as much", "a good man"], ["to converse", "she said no"]]) assert.strictEqual(mark(s, m, s), "missed", m + " doesn't say " + s);
assert.deepStrictEqual(C.judge([{ id: 1, senses: ["country; state"], noun: true }], "he said so", "the country").got, [], "a state isn't said");
for (const [s, m] of [["to have", "he's gone"], ["to fear", "he was afraid"], ["police officer; policeman", "a cop"], ["furniture", "the furnishings"], ["head", "his haed hurt"], ["to receive", "she recieved it"], ["also, too, as well", "she came as well"]]) assert.strictEqual(mark(s, m, s), "got", m + " says " + s);
console.log("Check marks meaning, not wording.");
assert.strictEqual(mark("make-up; makeup", "her make-up ran", "her makeup ran"), "got"); assert.strictEqual(mark("to precede", "he went ahead of her", "he preceded her"), "got"); assert.strictEqual(mark("implicit", "it was implied", "it was implicit"), "got");
for (const [s, m] of [["poor", "a bad man"], ["to follow", "he obeyed them"], ["before", "the past year"], ["time", "an hour"], ["to want", "he needed it"], ["cross", "he was angry"], ["to fall", "the autumn"], ["head", "the leader"]]) assert.strictEqual(mark(s, m, s), "missed", m + " doesn't say " + s);
assert.strictEqual(mark("bad", "a poor result", "a bad result"), "got", "bad may be poor");
