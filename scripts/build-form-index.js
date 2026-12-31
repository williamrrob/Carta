#!/usr/bin/env node
/* build-form-index.js — lets search find a word by an inflected form, or by how a word of another script is written in
   Latin letters. From the dictionary extracts and graph/. Run after build-division-index.js (which clears graph/forms/),
   then npm run stamp.

     node --max-old-space-size=8000 scripts/build-form-index.js <vendor-data dir>

   graph/forms/en.json        irregular English forms (geese, went) → points; divisions.js undoes the regular ones itself
   graph/forms/la-sets.json   the sets of endings Latin words take
   graph/forms/la-<k>.json    { stem: [point, set, point, set …] }: a form is the stem and an ending of that set
   graph/forms/x-<k>.json     the points outside the four languages, [[folded spelling or romanisation, point …] …] in order,
                              by first letter, or by block of the alphabet (x-u3 Greek)
   Spelling is folded as in kit.js; x keys lose a leading star. */
"use strict";
const fs = require("fs"), path = require("path"), readline = require("readline");
const G = path.join(__dirname, "..", "graph"), F = path.join(G, "forms"), V = process.argv[2];
const { fold, regular, shardOf } = require("../forms.js");
const info = JSON.parse(fs.readFileSync(path.join(G, "info.json"), "utf8")), labels = JSON.parse(fs.readFileSync(path.join(G, "labels.json"), "utf8"));
const lang = new Uint16Array(fs.readFileSync(path.join(G, "lang.bin")).buffer.slice(0));
const four = info.langs.map((n) => n === "English" || n === "French" || n === "German" || /(^|\s)Latin$/.test(n));
// Greek as it is usually spelled in Latin letters, for the words the dictionary gives no romanisation: ὕδωρ hudor, hydor
const GR = { α: "a", β: "b", γ: "g", δ: "d", ε: "e", ζ: "z", η: "e", θ: "th", ι: "i", κ: "k", λ: "l", μ: "m", ν: "n", ξ: "x", ο: "o", π: "p", ρ: "r", σ: "s", ς: "s", τ: "t", υ: "u", φ: "ph", χ: "kh", ψ: "ps", ω: "o", ϝ: "w" };
const greek = (s) => { const d = s.normalize("NFD").toLowerCase(); if (!/\p{Script=Greek}/u.test(d)) return []; const h = /^\p{L}{1,2}\p{M}*\u0314/u.test(d), t = [...d.replace(/\p{M}/gu, "").replace(/γ(?=[γκχξ])/g, "ν")].map((c) => GR[c] ?? c).join(""), w = h ? (t[0] === "r" ? "rh" + t.slice(1) : "h" + t) : t; return [w, w.replace(/(?<![aeo])u/g, "y")]; };
const points = (name) => { const k = info.langs.indexOf(name), m = new Map(); for (let i = 0; i < info.n; i++) if (lang[i] === k) { const t = fold(labels[i]), a = m.get(t); if (a) a.push(i); else m.set(t, [i]); } return m; };
const put = (name, o) => { const t = JSON.stringify(o); fs.writeFileSync(path.join(F, name), t); return t.length; };
async function each(name, f) { for await (const l of readline.createInterface({ input: fs.createReadStream(path.join(V, "kaikki-" + name + ".jsonl")), crlfDelay: Infinity })) if (l) f(JSON.parse(l)); }
const SKIP = /^(?:canonical|romanization|table-tags|inflection-template|class|multiword-construction|alternative|obsolete|rare|misspelling|diminutive|adjective)$/;
fs.mkdirSync(F, { recursive: true });
for (const f of fs.readdirSync(F)) if (/^(?:en|la-|x-)/.test(f)) fs.unlinkSync(path.join(F, f));
// which of the points so spelled this page is: the one with its first meaning, else one of its part of speech (leapt of leap "jump", not leap "basket")
const GD = path.join(__dirname, "..", "g"), KEYS = JSON.parse(fs.readFileSync(path.join(GD, "keys.json"), "utf8")), REC = new Map();
for (const f of fs.readdirSync(GD)) if (/^[0-9a-f]{2}\.json$/.test(f)) { const j = JSON.parse(fs.readFileSync(path.join(GD, f), "utf8")); for (const k in j) if (k.startsWith("English|")) REC.set(k, j[k]); }
const mine = (i, pos, g) => { const r = REC.get(KEYS[i]) || {}, sn = r.sn || []; const says = sn.some((s) => s[0] === pos && s[1].some((x) => (Array.isArray(x) ? x[x.length - 1] : x) === g)); return (says ? 4 : 0) + (r.g === g ? 2 : 0) + (sn.some((s) => s[0] === pos) ? 1 : 0); };
(async () => {
  { // English
    const at = points("English"), out = new Map(), formOnly = new Map();   // formOnly: does every meaning on a word's pages only say whose form it is
    await each("English", (r) => {
      { const all = (r.senses || []).length > 0 && r.senses.every((s) => (s.form_of || []).length || (s.alt_of || []).length); formOnly.set(r.word, (formOnly.get(r.word) ?? true) && all); }
      const F0 = r.senses && r.senses.find((s) => !(s.form_of || []).length), g0 = F0 && F0.glosses && F0.glosses[F0.glosses.length - 1], same = at.get(fold(r.word)); if (!same || !r.forms) return; const w = fold(r.word), is = same.filter((i) => labels[i] === r.word).map((i) => [i, mine(i, r.pos, g0)]).sort((a, b) => b[1] - a[1]).map((x) => x[0]); if (!is.length) return;   // go, not the game of Go
      for (const x of r.forms) {
        const T = x.tags || []; if (!x.form || /\s/.test(x.form) || T.some((t) => SKIP.test(t)) || !T.some((t) => /^(?:plural|past|participle|present|gerund|comparative|superlative|third-person)$/.test(t))) continue;
        const f = fold(x.form); if (f === w || f === "-" || (regular(f).includes(w) && !at.has(f))) continue;   // the page undoes boxes itself, but goes has an entry of its own
        const a = out.get(f) || []; if (!a.includes(is[0])) a.push(is[0]); out.set(f, a);
      }
    });
    for (const [f, a] of out) { const own = (at.get(f) || []).filter((i) => fold(labels[i]) === f); if (own.length && own.every((i) => formOnly.get(labels[i]) === true)) a.push(-1); }
    console.log("en:", out.size, "irregular forms,", put("en.json", Object.fromEntries(out)) >> 10, "KB");
  }
  { // Latin
    const at = points("Latin"), sets = new Map(), shards = {}; let n = 0, odd = 0;
    await each("Latin", (r) => {
      const is = at.get(fold(r.word)); if (!is || !r.forms || r.forms.length < 3) return;
      const w = fold(r.word), all = new Set([w]);
      for (const x of r.forms) { const T = x.tags || []; if (!x.form || /[\s\-—]/.test(x.form) || T.some((t) => SKIP.test(t))) continue; all.add(fold(x.form)); }
      // forms that share a beginning go together: fero and feram, tuli and tulit, latum
      const groups = new Map(); for (const f of all) { const k = f.slice(0, 2); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); }
      for (const g of groups.values()) {
        let p = g[0]; for (const f of g) while (!f.startsWith(p)) p = p.slice(0, -1);
        const e = g.map((f) => f.slice(p.length)).sort().join(" "); if (g.length === 1 && g[0] === w) continue;
        if (!sets.has(e)) sets.set(e, sets.size);
        const k = shardOf(p), sh = (shards[k] = shards[k] || {}), a = (sh[p] = sh[p] || []);
        for (const i of is) { let has = false; for (let q = 0; q < a.length; q += 2) if (a[q] === i && a[q + 1] === sets.get(e)) has = true; if (!has) { a.push(i, sets.get(e)); n++; } }
      }
    });
    let b = put("la-sets.json", [...sets.keys()]); const sb = b; for (const k in shards) b += put("la-" + k + ".json", shards[k]);
    console.log("la:", n, "stems,", sets.size, "sets of endings", sb >> 10, "KB; in all", b >> 10, "KB");
  }
  { // every other language: as spelled, and as romanised
    const m = new Map(), add = (k, i) => { k = fold(k).replace(/^\*/, ""); if (!k) return; const a = m.get(k); if (a) { if (!a.includes(i)) a.push(i); } else m.set(k, [i]); };
    for (let i = 0; i < info.n; i++) if (!four[lang[i]]) { add(labels[i], i); for (const t of greek(labels[i])) add(t, i); }
    for (const f of fs.readdirSync(path.join(G, "n"))) { const o = JSON.parse(fs.readFileSync(path.join(G, "n", f), "utf8")); for (const i in o) if (o[i].tr && !four[lang[i]]) for (const t of o[i].tr.split(/\s*[,;/]\s*/)) add(t, +i); }
    const shards = {}; for (const [k, a] of m) (shards[shardOf(k)] = shards[shardOf(k)] || []).push([k, ...a]);
    put("x-all.json", Object.keys(shards).sort());
    let b = 0, top = 0; for (const k in shards) { const n = put("x-" + k + ".json", shards[k].sort((a, c) => (a[0] < c[0] ? -1 : 1))); b += n; top = Math.max(top, n); }
    console.log("other languages:", m.size, "spellings,", Object.keys(shards).length, "files,", b >> 10, "KB, the largest", top >> 10, "KB");
  }
})();
