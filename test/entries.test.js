// What a card shows as the entry is whole and clean: nothing cut short, no blank definitions, none of the source's
// diagrams left in the text. And the origins people would check first are right.
"use strict";
const fs = require("fs"), path = require("path"), assert = require("assert");
const R = (...p) => path.join(__dirname, "..", ...p), J = (...p) => JSON.parse(fs.readFileSync(R(...p), "utf8"));
const info = J("graph", "info.json"), labels = J("graph", "labels.json");
const bin = (f) => { const p = R("graph", f); return fs.existsSync(p) ? fs.readFileSync(p) : null; };
const NODE = "(?:Proto-[\\w-]+(?: Germanic| Turkic)?|(?:Ancient )?Greek|Latin|English|French|(?:Old|Middle) (?:High |Low )?\\w+) [*-]*[^\\s,;.]+(?: \\([^)]*\\))?[^\\s,;.]*";
const TREE = new RegExp("^Etymology tree|^" + NODE + " " + NODE + "(?: |$)|\\S(?:bor|der|inh)\\. (?:Latin|English|Old |Middle |Proto-)");
const bad = { cut: [], blank: [], tree: [] }, note = (k, w) => bad[k].push(w);

let n = 0; const words = {};
for (const f of fs.readdirSync(R("words"))) for (const [w, r] of Object.entries(J("words", f))) {
  n++; if ((r.d || []).some((s) => !(s.g || "").trim()) && r.d.some((s) => (s.g || "").trim())) note("blank", w);
  if (TREE.test((r.e || "").slice(0, 400))) note("tree", w); if (/…$/.test(r.e || "") && r.e.length > 300) note("cut", w);
  if (w === "asia" || w === "absorbed" || w === "trow") words[w] = r;
}
let entries = 0; const whole = new Set();
for (const f of fs.readdirSync(R("graph", "f"))) for (const [i, e] of Object.entries(J("graph", "f", f))) {
  entries++; whole.add(+i); if (e.e && TREE.test(e.e)) note("tree", labels[i]);
  for (const [, list] of e.s || []) for (const s of list) if (!String(s).trim()) note("blank", labels[i]);
}
for (const f of fs.readdirSync(R("graph", "n"))) for (const [i, d] of Object.entries(J("graph", "n", f))) {
  if (d.f) assert(whole.has(+i), labels[i] + " is marked as having an entry in graph/f/ and has none");
  if (!d.f && (/…$/.test(d.g || "") && d.g.length > 80 || d.o && /…$/.test(d.sd || ""))) note("cut", labels[i]);
}
for (const lc of ["fr", "de"]) { let c = 0, all = 0; for (const f of fs.readdirSync(R("reader", lc, "q"))) for (const q of J("reader", lc, "q", f)) { all++; if ((q.r || "").length === 110) c++; } assert(c < all * 0.02, lc + ": " + c + " source lines are exactly 110 long: cut again?"); }
assert.strictEqual(bad.cut.length, 0, "cut short: " + bad.cut.slice(0, 8)); assert.strictEqual(bad.blank.length, 0, "blank definitions: " + bad.blank.slice(0, 8));
assert(bad.tree.length < 8, bad.tree.length + " etymologies still open with a diagram: " + bad.tree.slice(0, 8));
assert.match(words.asia.d[0].g, /continent/); assert.strictEqual(words.absorbed.e, "From absorb + -ed.");
console.log(`entries: ${n} English records and ${entries} others are whole`);

// loanwords and roots, against the built map (its .bin files are only there after a build)
const tb = bin("tree.bin"), lb = bin("lang.bin");
if (tb && lb) {
  const par = new Int32Array(tb.buffer.slice(tb.byteOffset, tb.byteOffset + tb.length)), lang = new Uint16Array(lb.buffer.slice(lb.byteOffset, lb.byteOffset + lb.length));
  const at = (l, w) => { const li = info.langs.indexOf(l), out = []; labels.forEach((x, i) => { if (x === w && lang[i] === li) out.push(i); }); return out; };
  const line = (i) => { const out = []; for (let x = par[i]; x >= 0 && out.length < 40; x = par[x]) out.push(info.langs[lang[x]] + " " + labels[x]); return out; };
  const comes = (l, w, from) => assert(at(l, w).some((i) => line(i).some((s) => s === from)), `${l} ${w} should come from ${from}: ${at(l, w).map((i) => line(i).join(" ← ") || "nothing").join(" | ")}`);
  comes("German", "Zoom", "English zoom"); comes("French", "supporter", "English supporter"); comes("German", "Restaurant", "French restaurant");
  comes("English", "hospital", "Latin hospitālis"); comes("English", "water", "Proto-Indo-European wed-"); comes("English", "dirempt", "Latin diremptus");
  comes("English", "old", "Proto-Indo-European h₂el-"); comes("English", "altitude", "Proto-Indo-European h₂el-");   // one form, however its parts are hyphenated
  comes("English", "add", "Proto-Indo-European dʰeh₁-"); comes("English", "public", "Latin pūblicus"); comes("English", "why", "Old English hwȳ");
  comes("English", "yes", "Old English ġēa"); comes("English", "democracy", "Ancient Greek κρᾰ́τος"); comes("English", "sign", "Latin signum"); comes("English", "page", "Latin pāgina");
  for (const [f, w] of [["made", "make"], ["paid", "pay"], ["said", "say"], ["going", "go"], ["higher", "high"], ["men", "man"], ["cows", "cow"], ["won", "win"]]) {   // a form stands in its word's family
    const top = (i) => { while (par[i] >= 0) i = par[i]; return i; }, fam = new Set(at("English", w).map(top));
    assert(at("English", f).some((i) => fam.has(top(i))), f + " is not with " + w);
  }
  // words that once hung from something merely spelled like their source
  for (const [w, from] of [["order", "Latin ōrdō"], ["sex", "Latin sexus"], ["tune", "Ancient Greek τόνος"], ["loan", "Old Norse lán"], ["most", "Old English mǣst"], ["case", "Latin cāsus"], ["due", "Latin dēbeō"], ["product", "Latin prōdūcō"], ["coffee", "Arabic قَهْوَة"], ["land", "Proto-Indo-European lendʰ-"], ["work", "Proto-Indo-European werǵ-"], ["check", "Latin scaccus"], ["church", "Ancient Greek κῡρῐᾰκός"], ["lake", "Old English lacu"], ["feeder", "Old English fēdan"], ["computer", "Latin computō"], ["similar", "Latin similis"], ["cattle", "Latin caput"]]) comes("English", w, from);
  for (const [w, from] of [["force", "Latin fortia"], ["fine", "Latin fīnis"], ["bill", "Latin bulla"], ["sound", "Latin sonus"], ["sum", "Latin summa"], ["solar", "Latin sōlāris"], ["coast", "Latin costa"], ["compare", "Latin comparō"], ["candidate", "Latin candidus"],
    ["lasagne", "Italian lasagna"], ["March", "Latin mārtius"], ["Danish", "Old English Denisċ"], ["street", "Latin strāta"], ["prepare", "Latin parō"], ["grade", "Proto-Indo-European gʰredʰ-"], ["orange", "Italian arancia"], ["tailor", "Latin tālea"], ["has", "English have"], ["children", "English child"], ["did", "English do"]]) comes("English", w, from);
  assert(!at("English", "out").some((i) => line(i).includes("Proto-Indo-European tenh₂-")), "out has nothing to do with stretching"); assert(!at("English", "grade").some((i) => line(i).includes("Proto-Italic magisteros")), "grade is not of master");
  // and words whose source nobody knows aren't given one
  const first = (w) => at("English", w).map((i) => [i, line(i)]);
  for (const w of ["donkey", "quiz", "Reagan"]) assert(first(w).every(([, l]) => !l.length), w + " has no known source: " + first(w).map(([, l]) => l.join(" ← ")).join(" | "));
  assert(first("big").some(([, l]) => l.length && !l.some((s) => /^Old Norse/.test(s))), "big (large) is not bygg (barley)"); assert(!first("computer").some(([, l]) => l.includes("Latin puer")), "computer has nothing to do with puer");
  comes("German", "Lehrer", "Middle High German lērer"); comes("German", "Fahrer", "German fahren");
  assert(!at("English", "add").some((i) => line(i).includes("Proto-Indo-European h₃reǵ-")), "add has nothing to do with straightening");
  // compounds in a participle: handmade is made by hand, not of a grub
  { const up = (w) => at("English", w).flatMap((i) => ((J("graph", "n", Math.floor(i / info.chunk) + ".json")[i] || {}).up || []).map((u) => u[0])), says = (i) => { const d = J("graph", "n", Math.floor(i / info.chunk) + ".json")[i] || {}; return d.sd || d.g || ""; };
    for (const w of ["handmade", "unmade", "homemade", "newfound"]) assert(up(w).some((i) => /past participle of (?:make|find)/.test(says(i))), w + " is built on a participle: " + up(w).map(says).join(" | "));
    const q = (w) => at("English", w).some((i) => (J("graph", "n", Math.floor(i / info.chunk) + ".json")[i] || {}).q); for (const w of ["eel", "lion", "pizza", "chocolate"]) assert(!q(w), w + ": the doubt is about an older step"); }
  assert(info.chief.length > 500, "spellings that stand for a form of a common word: " + info.chief.length);
  // words whose line went to a lookalike or stopped short
  const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  for (const [w, to] of [["county", "Latin comitatus"], ["prayer", "Latin prex"], ["retina", "Latin rete"], ["bureau", "Latin burra"], ["interest", "Latin sum"], ["countess", "Latin comes"], ["storebought", "English buy"], ["efficient", "Latin facio"], ["justify", "Latin iustus"], ["hall", "Proto-Germanic hallō"], ["or", "Middle English or"], ["barn", "Old English bere"], ["control", "Latin contra"], ["enzyme", "German Enzym"], ["direct", "Latin rego"], ["sewer", "Vulgar Latin exaquāria"], ["trigger", "Dutch trekker"], ["litter", "Latin lectus"], ["washed", "English wash"], ["rounded", "Latin rotundus"], ["lasting", "Middle English lasten"], ["mom", "English mama"], ["John", "Biblical Hebrew יוֹחָנָן"], ["customs", "English custom"], ["reader", "Proto-Germanic rēdaną"], ["seller", "Old English sellan"], ["later", "Old English læt"], ["outer", "Old English ūt"], ["birthday", "Old English ġebyrddæġ"], ["purchase", "Latin captus"], ["arms", "Latin arma"], ["cherish", "Latin cārus"], ["embrace", "Latin bracchium"], ["hi", "Middle English hey"], ["dice", "Latin datum"], ["dungeon", "Latin dominus"], ["endorse", "Middle English endosse"], ["alphabetical", "Latin alphabēticus"]]) assert(at("English", w).some((i) => line(i).some((s) => plain(s) === plain(to))), w + " goes back to " + to + ": " + at("English", w).map((i) => line(i).join(" ← ")).join(" | "));
  for (const [w, to] of [["soothe", "Proto-Germanic sanþaz"], ["seraglio", "Persian سرای"], ["disaster", "Latin astrum"], ["custom", "Latin consuetudo"], ["illuminate", "Latin lumen"], ["oak", "Proto-Germanic aiks"], ["sheet", "Old English sċēata"], ["candidate", "Latin candidus"], ["majority", "Latin maior"], ["postscript", "Latin scribo"], ["concrete", "Latin cresco"], ["deliver", "Latin libero"], ["coach", "Hungarian kocsi"], ["divorce", "Latin verto"], ["CD", "English compact disc"], ["DNA", "English deoxyribonucleic acid"], ["avail", "Latin valeo"], ["adjust", "Latin iustus"]]) assert(at("English", w).some((i) => line(i).some((s) => plain(s) === plain(to))), w + " goes back to " + to + ": " + at("English", w).map((i) => line(i).join(" ← ")).join(" | "));
  // of the words spelled alike, the one people mean stands first
  { const chief = new Set(info.chief), says = (i) => { const d = J("graph", "n", Math.floor(i / info.chunk) + ".json")[i] || {}; return d.sd || d.g || ""; };
    for (const [w, re] of [["DNA", /deoxyribonucleic/], ["mag", /magazine/], ["rose", /genus Rosa/], ["Wales", /constituent countries/], ["bear", /mammal/], ["gale", /strong wind/], ["ad", /advertisement/], ["NATO", /North Atlantic/], ["Japan", /country/], ["Paul", /Apostle/], ["Mr", /Mister/], ["Morocco", /country/], ["china", /East Asia/]]) assert(labels.some((l, i) => chief.has(i) && info.langs[lang[i]] === "English" && l.toLowerCase() === w.toLowerCase() && re.test(says(i))), w + " stands for " + re); }
  assert(!at("English", "Saudi").concat(at("English", "saudi")).some((i) => line(i).some((s) => /Greek/.test(s))), "Saudi is no Greek word"); assert(!at("English", "soothe").some((i) => line(i).some((s) => /sōd-o-/.test(s))), "soothe has nothing to do with soot");
  assert(at("English", "fine").some((i) => line(i).includes("Old French fin")) && !at("English", "fine").some((i) => line(i).some((q) => /finnō/.test(q))), "fine is no fish's fin"); assert(!at("German", "wann").some((i) => line(i).some((q) => /vannus/.test(q))), "wann is no winnowing basket"); assert(!at("English", "ATM").some((i) => line(i).includes("English mouth")), "ATM is the cash machine");
  assert(!at("English", "thug").some((i) => line(i).some((s) => /^Proto-Indo/.test(s))), "thug is only perhaps akin to a root");
  // a form stands under its word; a word is no kin of the other half of its compounds; a language's name is no word
  for (const [l, w, to] of [["German", "kann", "German können"], ["German", "Götter", "German Gott"], ["French", "droit", "Latin rego"]]) assert(at(l, w).some((i) => line(i).some((s) => plain(s) === plain(to))), w + " goes back to " + to + ": " + at(l, w).map((i) => line(i).join(" ← ")).join(" | "));
  for (const [l, w, not] of [["German", "Rekord", /wert/i], ["German", "Behörde", /Low German/], ["French", "pharmacien", /Middle English/], ["English", "or", /English ore$/], ["English", "hurt", /ḱérd/], ["French", "droit", /dwís/], ["English", "hi", /hiz/], ["English", "refresh", /Old English/]]) assert(!at(l, w).some((i) => line(i).some((s) => not.test(s))), w + " doesn't go back to " + not);
  assert(at("French", "peut").some((i) => line(i).includes("French pouvoir")), "peut is a form of pouvoir");
  // a word stands for its everyday meaning, and a doubt is said only of the step the dictionary doubts
  { const D = (i) => J("graph", "n", Math.floor(i / info.chunk) + ".json")[i] || {}, ch = new Set(info.chief), says = (w) => { const i = info.chief.find((k) => info.langs[lang[k]] === "English" && labels[k].toLowerCase() === w); return i === undefined ? "" : D(i).sd || D(i).g || ""; };
    for (const [w, re] of [["canada", /country in North America/], ["water", /inorganic compound/], ["rock", /naturally occurring/], ["saw", /past of see/], ["made", /past participle of make|past and past participle/], ["round", /ircular/], ["english", /England/], ["lake", /stretch of water/], ["hope", /feeling|belief|trust/i], ["independence", /quality or state/], ["dean", /official/], ["i", /speaker or writer/], ["polish", /polish/i], ["jamaica", /Caribbean/]]) assert.match(says(w), re, w + " stands for: " + says(w));
    const q = (w) => at("English", w).some((i) => D(i).q || D(i).hq); for (const w of ["jam", "puppy", "snug", "job", "donkey"]) assert(q(w), w + ": the dictionary says perhaps"); for (const w of ["podcast", "wig", "query", "cracked"]) assert(!q(w), w + ": the dictionary has no doubt");
    for (const w of ["noch", "klar", "Platz", "genug"]) assert(at("German", w).length, w + " is written without its punctuation"); }
  // no word hangs from a bare ending (-os, -tiō); one that is a word in disguise (-graph, -φάγος) leads on to that word
  const end = (i) => /^[-‐]/.test(labels[i]), word = (i) => { for (let n = 0; i >= 0 && n < 40; i = par[i], n++) if (!end(i)) return true; return false; };
  for (let i = 0; i < par.length; i++) if (par[i] >= 0 && end(par[i]) && !end(i)) assert(word(par[i]), labels[i] + " hangs from the ending " + labels[par[i]]);
  assert.strictEqual(at("English", "greece").length, 0); assert.strictEqual(at("English", "america").length, 0); assert(at("English", "America").length > 0);
  console.log("origins: loanwords, roots and endings stand where they should");
}

// in German a capitalised word with a noun entry is that noun, not the verb it also looks like
const lex = J("reader", "de", "lex.json"), read = (w) => { const f = J("reader", "de", "forms", w[0].toLowerCase() + ".json")[w]; return f == null ? null : lex[[].concat(f)[0]][0]; };
for (const w of ["Stellung", "Anzug", "Wolle", "Treffen"]) assert([w, null].includes(read(w)), w + " is read as " + read(w));
console.log("German nouns are read as nouns");

// an inflected form leads to the word it is a form of, not to a rarer word so spelled; and nothing the dictionary's editors wrote to each other is left
{ const en = J("graph", "forms", "en.json"), says = (i) => { const c = Math.floor(i / info.chunk), d = J("graph", "n", c + ".json")[i] || {}; return (d.sd || d.g || "").toLowerCase(); };
  assert.match(says(en.leapt[0]), /jump/); for (const f of ["geese", "went", "mice"]) assert(en[f], f);
  const all = JSON.stringify(J("graph", "forms", "x-all.json")); assert(all.includes('"w"'));
  for (const f of fs.readdirSync(R("words"))) assert(!/\[script needed\]|\[Term\?\]/.test(fs.readFileSync(R("words", f), "utf8")), f + " still has editors' marks");
  for (const lc of ["fr", "de"]) for (const f of fs.readdirSync(R("reader", lc, "q"))) for (const q of J("reader", lc, "q", f)) assert(!/https?:\/\/|\(→/.test(q.r || ""), lc + " source line with a link: " + q.r); }
console.log("forms, marks and source lines are clean");
