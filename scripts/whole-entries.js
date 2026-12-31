#!/usr/bin/env node
/* whole-entries.js — gives every English entry in words/ all of its senses, in the dictionary's own order, and the etymology
   of the word its first sense belongs to. Earlier imports kept 4 to 8 senses a word and mixed in an older dictionary.

     node --max-old-space-size=8000 scripts/whole-entries.js <kaikki-English.jsonl> [--apply]

   Senses, examples and etymology are the source's, unchanged but for markup (entry-text.js). A word's page in its own
   spelling comes first, then the same letters capitalised (china, China). Words the dictionary doesn't have at all are
   listed, and with --apply taken out. Everything else in an entry (synonyms, recording, breakdown …) is left as it is.
   Afterwards: npm run build:sqlite, the map build, npm run stamp. */
"use strict";
const fs = require("fs"), path = require("path"), readline = require("readline");
const { stringifyShard } = require("./shard-format.js"), { whole } = require("./entry-text.js");
const SRC = process.argv[2], APPLY = process.argv.includes("--apply"), W = path.join(__dirname, "..", "words");
const POS = { noun: "n.", verb: "v.", adj: "adj.", adv: "adv.", prep: "prep.", conj: "conj.", pron: "pron.", intj: "interj.", num: "num.", article: "art.", particle: "part.", det: "det.", phrase: "phrase", prep_phrase: "phrase", adv_phrase: "phrase", proverb: "proverb", name: "n.", contraction: "contr.", prefix: "prefix", suffix: "suffix", symbol: "symbol", postp: "postp.", character: "letter", punct: "symbol", interfix: "interfix", infix: "infix", circumfix: "circumfix", affix: "affix", root: "root", combining_form: "comb. form" };
const nfc = (s) => String(s).normalize("NFC");
const shards = new Map(), want = new Map();
for (const f of fs.readdirSync(W).sort()) { const o = JSON.parse(fs.readFileSync(path.join(W, f), "utf8")); shards.set(f, o); for (const w in o) want.set(w, []); }
// "op cit" is the dictionary's "op. cit.": a word it has only with other dots, hyphens or accents
const KEEP = new Set(["op cit"]);   // one of the fifteen short forms card.js explains
const letters = (s) => String(s).normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase(), loose = new Map();
for (const w of want.keys()) { const k = letters(w), a = loose.get(k); if (a) a.push(w); else loose.set(k, [w]); }
const near = new Map();
const plain = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
(async () => {
  let order = 0;
  for await (const line of readline.createInterface({ input: fs.createReadStream(SRC), crlfDelay: Infinity })) {
    if (!line) continue; const r = JSON.parse(line); if (!r.word) continue;
    const w = nfc(r.word), lo = w.toLowerCase(), k = want.has(w) ? w : want.has(lo) ? lo : null, alike = k === null ? loose.get(letters(w)) : null; if (k === null && !alike) continue;
    const d = [];
    for (const s of r.senses || []) {
      const gs = s.glosses || [], g = gs[gs.length - 1]; if (!g) continue;
      const t = whole(gs.length > 1 && /:\s*$/.test(gs[0]) && gs[0] !== g ? gs[0] + " " + g : g, w); if (!t) continue;
      const it = { p: POS[r.pos] || r.pos || "", g: t }, ex = (s.examples || []).find((e) => e.text && e.type !== "quote" && e.text.length <= 240) || (s.examples || []).find((e) => e.text && e.text.length <= 300);
      if (ex) it.x = String(ex.text).replace(/\s+/g, " ").trim();
      d.push(it);
    }
    const to = k !== null ? [want.get(k)] : alike.map((x) => near.get(x) || near.set(x, []).get(x));
    if (d.length) for (const list of to) list.push({ o: order++, same: w === k ? 0 : 1, name: r.pos === "name" ? 1 : 0, n: r.etymology_number || 0, e: r.etymology_text || "", d: d.map((x) => ({ ...x })) });
  }
  for (const [w, a] of near) if (!want.get(w).length) want.set(w, a);
  const n = { words: 0, grew: 0, added: 0, reordered: 0, ety: 0, gone: 0 }, gone = [], ex = [];
  for (const [f, o] of shards) {
    let touched = false;
    for (const w of Object.keys(o)) {
      const E = want.get(w); if (!E.length && KEEP.has(w)) continue;
      if (!E.length) { gone.push(w); n.gone++; if (APPLY) { delete o[w]; touched = true; } continue; }
      n.words++;
      E.sort((a, b) => a.same - b.same || a.o - b.o);
      const old = o[w].d || [], dom = new Map(old.filter((x) => x.dom).map((x) => [plain(x.g), x.dom])), was = new Map(old.filter((x) => x.x).map((x) => [plain(x.g), x.x]));
      const seen = new Set(), d = [];
      for (const e of E) for (const it of e.d) { const k = it.p + "|" + plain(it.g); if (seen.has(k)) continue; seen.add(k); const q = plain(it.g); if (was.has(q)) it.x = was.get(q); if (dom.has(q)) it.dom = dom.get(q); d.push(it); }
      if (d.length > old.length) { n.grew++; n.added += d.length - old.length; }
      if (old[0] && plain(old[0].g) !== plain(d[0].g)) { n.reordered++; if (ex.length < 40 && Math.random() < 0.02) ex.push(w + ": " + old[0].g.slice(0, 60) + " → " + d[0].g.slice(0, 60)); }
      o[w].d = d;
      // the etymology of the entry the first sense belongs to
      const first = E.find((e) => e.d.length), raw = first && first.e;
      if (raw !== undefined) { const t = tidyEty(raw, w, first); if (t && t !== o[w].e) { o[w].e = t; n.ety++; } else if (!t && o[w].e) { delete o[w].e; n.ety++; } }
      touched = true;
    }
    if (APPLY && touched) fs.writeFileSync(path.join(W, f), stringifyShard(o));
  }
  console.log(JSON.stringify(n)); console.log("first sense changed, e.g.:\n  " + ex.join("\n  ")); console.log("not in the dictionary, e.g.: " + gone.filter((_, i) => i % Math.ceil(gone.length / 60) === 0).join(", "));
  fs.writeFileSync(path.join(__dirname, "..", "vendor-data", "gone.txt"), gone.join("\n") + "\n");
})();
// some etymologies open with a diagram, one form a line, ending with the word itself; the prose follows it (as extract-kaikki.js)
const pl = (s) => String(s).normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
function tidyEty(raw, w) {
  let x = raw; const k = x.search(/^Etymology tree$/m);
  if (k >= 0) { const L = x.slice(k).split("\n").slice(1); let end = -1; L.forEach((l, i) => { if (l.startsWith("English ") && pl(l.slice(8)) === pl(w)) end = i; }); if (end < 0) while (end + 1 < L.length && /^\p{Lu}[\p{L}'’-]*(?: \p{Lu}[\p{L}'’-]*){0,3} [*-]?[^\s,;]+(?: \([^)]*\))?[^\s,;]*(?: ▲)?$/u.test(L[end + 1])) end++; x = L.slice(end + 1).join("\n"); }
  return whole(x.replace(/\s+/g, " ").trim(), w);
}
