#!/usr/bin/env node
/*
 * extract-kaikki.js — ONE extractor for every language (parity rebuild, Nov 2026).
 * Reads a byte-range slice of a per-language kaikki.org dump (uncompressed JSONL:
 * https://kaikki.org/dictionary/<Lang>/kaikki.org-dictionary-<Lang>.jsonl) and writes slim
 * lemma records. Slices make it resumable and parallel under a short command time limit:
 *
 *   node scripts/extract-kaikki.js <dump.jsonl> <out.jsonl> <k> <n>     (slice k of n, 0-based)
 *
 * A line belongs to the slice in which its first byte lies. Inflected-form-only entries are
 * skipped. Output record (one per lemma entry):
 *   { w, l, p, n?, h?: canonical form (Latin cantō for page canto), g, ipa?, q?:[tags],
 *     x?: etymology prose (≤400), id?: [ids other entries cite it by (<id:…>)],
 *     et?: [{ n: template, a: [positional args 1..], t?: gloss, id?, j?: "+"|"&" connector before it }],
 *     ds?: [[depth, langCode, word, flag?]],   its Descendants tree, flattened (flag 1 borrowed, 2 calque)
 *     dv?: [words],                            its Derived terms list (same language)
     gl?: [[gloss, flag]] }                   reader languages (fr, de, la): every real sense in page order,
                                              flag 1 = auxiliary use, 2 = only points at another word
 * With FORMS=1 in the environment, inflected-form entries are kept too, as { w, l, p, fo: [lemmas] }, and
 * a lemma page that is also a form (été: summer; past participle of être) carries fo beside its senses.
 * Beside the output: <out>.langs.json, language code → name votes.
 */
"use strict";
const fs = require("fs");
const [, , IN, OUT, K, NN] = process.argv;
const k = Number(K || 0), n = Number(NN || 1);
const size = fs.statSync(IN).size;
const start = Math.floor((size * k) / n), end = Math.floor((size * (k + 1)) / n);

const REL = new Set(["inh", "bor", "der", "lbor", "slbor", "ubor", "obor", "uder", "cal", "calque", "clq", "pcal", "sl", "psm", "translit",
  "af", "affix", "com", "compound", "suffix", "suf", "prefix", "pre", "confix", "con", "surf", "surface analysis", "blend", "univ",
  "clipping", "back-formation", "bf", "deverbal", "abbrev", "root", "ety", "etymon", "doublet", "dbt", "piecewise doublet",
  "unc", "unk", "onom", "named-after", "nonlemma", "cog", "cognate", "ncog", "noncog"]);
const CHAINT = new Set(["inh", "bor", "der", "lbor", "slbor", "ubor", "obor", "uder", "cal", "calque", "clq", "pcal", "sl", "psm"]);
const QUIET = new Set(["slang", "Internet", "neologism", "nonce-word", "vulgar", "obsolete", "archaic", "rare", "dialectal"]);
// every sense, for the reader's definitions (scripts/definitions.py builds the shown text from them)
const SENSE_LANGS = new Set(["fr", "de", "la"]);
const POINTER_TAGS = new Set(["alt-of", "misconstruction", "misspelling"]);
const POINTER_RE = /^(?:[\w-]+\s+){0,3}(?:form|spelling|ellipsis|contraction|clipping|abbreviation|misconstruction|misspelling|variant|synonym)\s+of\b/i;
const AUX_RE = /\b(?:forms|used to form)\b/i;   // describes a grammatical function (modal verbs are tagged auxiliary too, but mean something)
function senseFlag(s, g) {
  if ((s.alt_of && s.alt_of.length) || (s.tags || []).some((t) => POINTER_TAGS.has(t)) || POINTER_RE.test(g)) return 2;
  if (AUX_RE.test(g)) return 1;
  return 0;
}
// FORMS=1, reader languages: grammatical tags, and what a lemma's own entry says about its forms
const GRAM = new Set(["nominative", "accusative", "dative", "genitive", "vocative", "ablative", "locative", "instrumental",
  "singular", "plural", "dual", "masculine", "feminine", "neuter", "common",
  "first-person", "second-person", "third-person", "present", "past", "preterite", "imperfect", "perfect", "pluperfect",
  "future", "future-perfect", "aorist", "historic", "conditional", "indicative", "subjunctive", "subjunctive-i", "subjunctive-ii",
  "imperative", "infinitive", "participle", "gerund", "supine", "gerundive", "active", "passive", "deponent", "mediopassive",
  "comparative", "superlative", "positive", "strong", "weak", "mixed", "definite", "indefinite", "predicative", "attributive",
  "formal", "informal", "impersonal", "reflexive", "dependent", "independent", "anterior", "simple", "multiword-construction"]);
const gramTags = (tags) => [...new Set((tags || []).filter((t) => GRAM.has(t)))].sort();
function lemmaForms(r) {
  const o = {}, forms = r.forms || [], tagsOf = (f) => f.tags || [];
  // the lemma's own surface in its own table (Gesetz: nominative/accusative/dative singular)
  const own = new Set(); for (const f of forms) if (f.form === r.word) { const t = gramTags(tagsOf(f)); if (t.length) own.add(t.join(" ")); }
  if (own.size) o.st = [...own].slice(0, 24);
  const sTags = new Set(); for (const s of r.senses || []) for (const t of s.tags || []) sTags.add(t);
  if (r.pos === "noun") {
    const g = new Set();
    for (const h of r.head_templates || []) { const a = h.args || {}; for (const v of [a[1], a.g, a.g2]) for (const x of String(v || "").split(/[,\s]+/)) if (/^[mfn]\b|^[mfn]$|^[mfn][-.]/.test(x)) g.add(x[0]); }
    for (const t of sTags) if (t === "masculine" || t === "feminine" || t === "neuter") g.add(t[0]);
    if (g.size) o.gn = [...g].join("");
    if (sTags.has("plural-only") || sTags.has("plurale-tantum")) o.po = 1;
    const pl = forms.filter((f) => tagsOf(f).includes("plural") && (tagsOf(f).includes("nominative") || !tagsOf(f).some((t) => /ative$/.test(t))) && !tagsOf(f).includes("diminutive")).map((f) => f.form).filter((x) => x && x !== "-");
    if (pl.length) o.pl = [...new Set(pl)].slice(0, 2);
  }
  if (r.pos === "verb") {
    for (const h of r.head_templates || []) { const v = String((h.args || {})[1] || "").split("<")[0]; if (/^[^.\s]+\.[^.\s]+$/.test(v)) { o.sp = v; break; } }
    const vc = ["strong", "weak", "irregular"].filter((t) => sTags.has(t)); if (vc.length) o.vc = vc.join(" ");
    const first = (pred) => { const f = forms.find((f) => pred(tagsOf(f))); return f && f.form; };
    const past = first((t) => t.includes("past") && !t.includes("participle") && !t.includes("subjunctive") && !t.includes("table-tags"));
    const pp = first((t) => t.includes("participle") && t.includes("past"));
    if (past || pp) o.pp = [past || "", pp || ""];
  }
  return o;
}
// language code → name votes, written beside the output (<out>.langs.json) for the graph builder
const votes = new Map();
function vote(code, name) {
  if (!code || !name || code === "unknown" || name.length > 40) return;
  let m = votes.get(code); if (!m) votes.set(code, (m = new Map()));
  m.set(name, (m.get(name) || 0) + 1);
}
const LEAD = /^(?:(?:Partly|Ultimately |Probably |Possibly )?(?:Inherited|Borrowed|Derived|Learned borrowing|Semi-learned borrowing|Unadapted borrowing|Orthographic borrowing|Calque|Partial calque|Semantic loan|Phono-semantic matching)\s+(?:from|of)\s+)/i;
// drop <ref:…> (citations, often HTML) from an ety/etymon term string, bracket-depth aware
function dropRefs(s) {
  let out = "", i = 0;
  while (i < s.length) {
    if (s.startsWith("<ref:", i)) { let j = i + 1, d = 1; while (j < s.length && d) { if (s[j] === "<") d++; else if (s[j] === ">") d--; j++; } i = j; continue; }
    out += s[i++];
  }
  return out;
}

// the prose between two relation templates says how the second relates to the first:
//   "+"  a further component ("from A + B")
//   "&"  an alternative or parallel source ("from A, or borrowed from B", "from A and B")
//   "."  a new sentence that isn't continuing the line ("… A. Compare B") — not a step back
//   "v"  the stage between ("from A, via B"; "from A through B"): the entry comes from B, and B from A
//   "~"  it says where some other word comes from ("χρόνος + -eme, extracted from phoneme, from φώνημα": not χρόνος from φώνημα)
//   none the next step back ("from A, from B"; "A. Ultimately from B")
// gap: everything since the last source, with an affix or component in between written \u0001 and a word only mentioned \u0002
function aside(gap) {
  for (let was = null; was !== gap;) { was = gap; gap = gap.replace(/“[^“”]*”/g, "").replace(/\([^()]*\)/g, ""); }
  if (/\+\s*\S/.test(gap)) return true;
  const k = gap.lastIndexOf("\u0002"); if (k < 0) return false;
  if (/^(?:[\s,/]|\u0002|\b(?:and|or|also)\b)*$/.test(gap.slice(0, k))) return false;   // "from A, B and C, from D": spellings of one word
  // "a variant of X, from B", "genitive of X, from B" still speaks of the same word
  return !/\b(?:variant|form|alteration|stem|root|feminine|masculine|neuter|plural|singular|participle|genitive|accusative|dative|ablative|nominative|infinitive|supine|spelling|equivalent to|also|or|earlier|later|older)\b[^,.;]*$/i.test(gap.slice(0, k));
}
function connector(sep) {
  // a full stop or an "or" inside a meaning ("smallest, least; etc.") or a bracket, or in an abbreviation, says nothing about the line
  for (let was = null; was !== sep;) { was = sep; sep = sep.replace(/“[^“”]*”/g, "").replace(/\([^()]*\)/g, ""); }
  sep = sep.replace(/\b(?:cf|ca?|etc|esp|lit|pl|sg|gen|acc|nom|dat|e\.g|i\.e|cent|st)\.(?=[\s,)])/gi, "");
  if (/\+\s*$/.test(sep)) return "+";
  if (/\b(?:through|via|by way of)\s+(?:the\s+|an?\s+)?$/i.test(sep) && !/[.;]\s/.test(sep)) return "v";
  const brk = sep.search(/[.;]\s|[.;]$/);
  if (brk >= 0) { const after = sep.slice(brk + 1); return /\bfrom\s+(?:the\s+)?$/i.test(after) && !/\b(?:or|alternatively|compare|cognate|perhaps|possibly)\b/i.test(after) ? undefined : "."; }
  if (/\b(?:further|ultimately|in turn|itself|which is)\b[^,]*$/i.test(sep)) return undefined;   // "and further from"
  // "from Middle English seide and iseid, from Old English sǣde": the "and" joined two spellings; the line goes on
  if (/,\s*(?:(?:itself|ultimately|in turn|all|both|inherited|derived|borrowed)\s+)*from\s+(?:the\s+)?$/i.test(sep) && !/\b(?:alternatively|either|perhaps|possibly|influenced|compare|cognate|akin)\b/i.test(sep) && !/\b(?:or|and)\b[^,]*,[^,]*$/i.test(sep.replace(/\b(?:or|and)\b\s+(?:\*?[\p{L}\p{M}'’-]+\s*)?,/giu, ","))) return undefined;
  if (/\b(?:or|and|alternatively|either|influenced|compare|cognate|akin)\b/i.test(sep)) return "&";
  return undefined;
}
function slimEt(tpls, text) {
  const out = []; const seen = new Set();
  let cursor = 0, gap = "";
  for (const t of tpls) {
    const name = t.name.replace(/\+$/, "");
    // where this template's rendered text sits in the prose: the connector before it
    // ("+" = a further component, "and"/"or" = a parallel source) — see import-kaikki-etym.js
    let sep = null;
    const exp = String(t.expansion || "").split("\n").pop();
    if (exp && text) { const k = text.indexOf(exp, cursor); if (k >= 0) { sep = text.slice(cursor, k); cursor = k + exp.length; gap += sep; } }
    const before = gap; if (sep != null) gap = CHAINT.has(name) ? "" : gap + (REL.has(name) ? "\u0001" : /^(?:m|l|mention|link|m-lite|l-lite|cog|ncog|noncog|cognate|noncognate|m\+|w)$/.test(name) ? "\u0002" : exp);
    if (!REL.has(name)) continue;
    const args = t.args || {};
    if ((name === "ety" || name === "etymon") && args.nl) continue;           // "see the lemma's etymology"
    let bad = false;
    const a = [];
    for (let i = 1; i < 40 && args[i] !== undefined; i++) a.push(args[i]);
    // some relation templates leave gaps (lang, src, term, "", gloss): keep up to arg 5
    for (let i = a.length + 1; i <= 5; i++) if (args[i] !== undefined) { while (a.length < i - 1) a.push(""); a.push(args[i]); }
    for (let i = 0; i < a.length; i++) { const v = String(a[i]); if (v.startsWith("['")) bad = true; a[i] = v.indexOf("<ref:") >= 0 ? dropRefs(v) : v; }
    // affix templates name which homograph each part is (id1=, id2=…) and gloss it (t1=…): carry
    // them on the part as ety-style modifiers, so one parser reads both
    if (!CHAINT.has(name) && name !== "ety" && name !== "etymon") for (let k = 1; k < a.length; k++) {
      const id = args["id" + k], tk = args["t" + k] || args["gloss" + k];
      if (id && a[k].indexOf("<id:") < 0) a[k] += "<id:" + id + ">";
      if (tk && a[k].indexOf("<t:") < 0) a[k] += "<t:" + String(tk).slice(0, 60) + ">";
    }
    // "From delirium + -ous" with the first part written outside the template: the word just before it
    if (/^(?:suffix|suf|af|affix)$/.test(name) && a.length > 2 && !String(a[1]).trim() && exp && text) { const k = text.indexOf(exp), m = k > 0 && /(\*?[\p{L}\p{M}'’-]+)\s*(?:\([^()]*\)\s*)?$/u.exec(text.slice(0, k)); if (m && m[1].length > 1 && !/^(?:from|of|the|with|and|or|by|plus)$/i.test(m[1])) a[1] = m[1]; }
    if (bad) continue;                                                        // a stringified duplicate of a template
    const rec = { n: name, a };
    const gl = args.t || args.gloss || args.t1 || args.gloss1; if (gl) rec.t = String(gl).slice(0, 80);
    if (args.id) rec.id = String(args.id);
    if (name === "ety" || name === "etymon") {
      if (args.tree) rec.tree = 1;
      for (const m of String(t.expansion || "").matchAll(/"lang_name" : "([^"]+)", "status" : "[^"]*", "lang" : "([^"]+)"|"lang_name" : "([^"]+)", "term" : "[^"]*", "status" : "[^"]*", "lang" : "([^"]+)"/g)) vote(m[2] || m[4], m[1] || m[3]);
    } else if (CHAINT.has(name)) {
      if (sep != null) { rec.j = connector(sep); if (rec.j === undefined && aside(before)) rec.j = "~"; }
      const shown = a[3] || a[2];
      if (shown && exp) { const e2 = exp.replace(LEAD, ""); const k = e2.indexOf(String(shown).split(",")[0]); if (k > 0) vote(a[1], e2.slice(0, k).trim()); }
    }
    const key = JSON.stringify(rec); if (seen.has(key)) continue; seen.add(key);
    out.push(rec);
  }
  return out;
}
// a headword written with its long marks (addō) is the page's word; anything else in that place ("third", "die Letzte Ölung") is a note
const plainOf = (s) => String(s).normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
const samePlain = (a, b) => plainOf(a) === plainOf(b) || !/\p{Script=Latin}/u.test(b);
// Some etymologies open with a diagram, one form a line, that ends with the word itself; the prose follows it
function proseAfterTree(x, lang, word) {
  const L = x.split("\n").slice(1); let end = -1;
  L.forEach((l, k) => { if (l.startsWith(lang + " ") && plainOf(l.slice(lang.length + 1)) === plainOf(word)) end = k; });
  if (end < 0) while (end + 1 < L.length && /^\p{Lu}[\p{L}'’-]*(?: \p{Lu}[\p{L}'’-]*){0,3} [*-]?[^\s,;]+(?: \([^)]*\))?[^\s,;]*(?: ▲)?$/u.test(L[end + 1])) end++;
  return L.slice(end + 1).join("\n");
}
// Descendants tree, flattened: [depth, langCode, word, flag?] (flag 1 borrowed/learned, 2 calque).
// Heading rows without a word ("Insular Romance") don't add a level.
// Serbo-Croatian lists its two scripts, and the row headed "Latin" comes coded as the language Latin: a word under a
// heading of one language that is filed by script belongs to that language.
const SCRIPT = /^(?:Latin|Cyrillic|Arabic|Hebrew|Greek|Devanagari|Glagolitic|Roman|Jawi|Rumi|Gurmukhi|Shahmukhi)(?: script)?$/;
function flatDesc(list, depth, out, up) {
  for (let d of list) {
    if (out.length >= 600) return;
    if (up && !up.word && up.lang_code && up.lang_code !== "unknown" && d.lang_code !== up.lang_code && SCRIPT.test(d.lang || "") && d.lang !== up.lang && !SCRIPT.test(up.lang || "")) d = { ...d, lang_code: up.lang_code, lang: up.lang };
    if (d.lang_code && d.lang) vote(d.lang_code, d.lang);
    if (d.word && d.lang_code) {
      const tg = (d.raw_tags || []).concat(d.tags || []);
      const f = tg.some((x) => /borrow|learned/i.test(x)) ? 1 : tg.some((x) => /calque/i.test(x)) ? 2 : 0;
      out.push(f ? [depth, d.lang_code, d.word, f] : [depth, d.lang_code, d.word]);
    }
    if (d.descendants) flatDesc(d.descendants, d.word ? depth + 1 : depth, out, d);
  }
}
// a sense that only names an inflected form in words, without the dictionary's form-of mark ("second-person plural
// present passive indicative/imperative of mūtō"): every word before "of" is a grammatical one → the lemma, else null
const INFL_LANGS = new Set(["en", "fr", "de", "la"]);
const INFL_WORD = /^(?:and|or|form|forms|tense|gender|case|person|first|second|third|1st|2nd|3rd|first-person|second-person|third-person|nominative|genitive|dative|accusative|ablative|vocative|locative|nom|gen|dat|acc|abl|voc|possessive|singular|plural|masculine|feminine|neuter|neutral|present|past|perfect|imperfect|pluperfect|future|preterite|simple|active|passive|indicative|subjunctive|imperative|infinitive|participle|gerund|gerundive|supine|comparative|superlative|inflection|inflected|definite|indefinite|strong|weak|mixed)$/i;
const INFL_SURE = /^(?:plural|inflection|genitive|dative|accusative|nominative|ablative|vocative|comparative|superlative|infinitive|participle|supine|(?:first|second|third)-person)$/i;
function inflectionOf(s) {
  const g = (s.glosses || [])[(s.glosses || []).length - 1] || "", m = g.match(/^(.{4,90}?)\s+of\s+(\p{L}[\p{L}\p{M}'’-]*)\s*(?:\([^)]*\)|[(“"].*)?[.:]?$/u);
  if (!m) return null;
  const ws = m[1].split(/[\s/,]+/).filter(Boolean).map((w) => w.replace(/\.$/, ""));
  if (/^forms?$/i.test(ws[0])) return null;   // "Forms the past participle of verbs": what an ending does, not a form
  return ws.every((w) => INFL_WORD.test(w)) && (ws.some((w) => INFL_SURE.test(w)) || ws.length > 1) ? m[2] : null;
}
// A sense marked form-of that names a word MADE from another, not an inflection of it: "agent noun of lehren: one who
// teaches, teacher" (Lehrer), "female equivalent of Lehrer", "diminutive of …", German "gerund of essen" (das Essen).
// Such a word is an entry of its own, and what it is made from is its source when the page says nothing more.
const MADE = /^(?:\([^)]*\)\s*)?(?:[a-z-]+:\s*)?(?:(?:alternative|jocular|informal|rare|obsolete|dated|or|and|a|an|the)\s+)*(?:agent noun|(?:female|feminine|male|masculine) equivalent|diminutive|augmentative|verbal noun|abstract noun|action noun|nominali[sz](?:ation|ed\s+[a-z]+)|frequentative|causative|intensive|collective|singulative|(?:endearing|pejorative|diminutive|augmentative)\s+form)(?:\s+(?:form|and|or)\s+[a-z]+)?\s+of\s/i;
const madeSense = (r, s) => { if (!(s.form_of || []).length) return false; const g = (s.glosses || [])[(s.glosses || []).length - 1] || ""; return MADE.test(g) || (r.lang_code === "de" && r.pos === "noun" && /^gerund of\s/i.test(g)); };
function slim(r) {
  const senses = r.senses || [], said = new Map();
  if (INFL_LANGS.has(r.lang_code) && !/^-|-$/.test(r.word || "")) for (const s of senses) if (!s.form_of) { const w = inflectionOf(s); if (w && w !== r.word) said.set(s, w); }
  const made = new Set(senses.filter((s) => madeSense(r, s)));
  const real = senses.filter((s) => made.has(s) || !(s.form_of || said.has(s) || (s.tags || []).includes("form-of")));
  // FORMS=1: the lemmas this page is an inflected form of (suis → être, suivre), every one
  let fo = null;
  let ft = null;
  if (process.env.FORMS && r.word) {
    const s2 = new Set(); for (const s of senses) if (!made.has(s)) for (const f of s.form_of || []) if (f.word && f.word !== r.word) s2.add(f.word); for (const w of said.values()) s2.add(w); if (s2.size) fo = [...s2];
    // the grammatical reading of each form-of sense (dem: der, "dative masculine singular" …), for the grammar terms
    if (SENSE_LANGS.has(r.lang_code)) {
      const seen = new Set();
      for (const s of senses) if (!made.has(s)) for (const f of s.form_of || []) {
        if (!f.word || f.word === r.word) continue;
        const t = gramTags(s.tags); if (!t.length) continue;
        const key = f.word + "|" + t.join(" "); if (!seen.has(key)) { seen.add(key); (ft = ft || []).push([f.word, t.join(" ")]); }
      }
    }
  }
  // fg: what a page that is only a form says of itself ("plural of child"), for the card of a common one
  if (!real.length || !r.word) return fo ? Object.assign({ w: r.word, l: r.lang_code, p: r.pos, fo }, ft ? { ft } : {}, r.lang_code === "en" ? { fg: [...new Set(senses.map((s) => (s.glosses || [])[(s.glosses || []).length - 1]).filter(Boolean))].slice(0, 6), fn: r.etymology_number || 0 } : {}) : null;
  vote(r.lang_code, r.lang);
  const o = { w: r.word, l: r.lang_code, p: r.pos };
  if (fo) o.fo = fo;
  if (ft) o.ft = ft;
  if (made.size && real.every((s) => made.has(s))) { const f = [...made][0].form_of[0].word; if (f && f !== r.word) o.mf = f; }
  if (process.env.FORMS && SENSE_LANGS.has(r.lang_code)) Object.assign(o, lemmaForms(r));
  if (r.etymology_number) o.n = r.etymology_number;
  for (const f of r.forms || []) if ((f.tags || []).includes("canonical") && f.form && f.form !== r.word && samePlain(f.form, r.word)) { o.h = f.form; break; }
  const g = real[0].glosses && real[0].glosses[real[0].glosses.length - 1]; if (g) o.g = g;
  // every sense, whole, for the card: a sense nested under another is [the one above, it]
  { const sn = []; let last = null; for (const s of real) { const gs = s.glosses || [], x = gs[gs.length - 1]; if (!x) continue; const up = gs.length > 1 ? gs[0] : null; sn.push(up && up !== last ? [up, x] : x); last = up || x; } if (sn.length) o.sn = sn; }
  if (SENSE_LANGS.has(r.lang_code)) {
    const gl = [];
    for (const s of real) {
      const gs = s.glosses || [], x = gs[gs.length - 1]; if (!x) continue;
      // an auxiliary use nests its cases under the function (être: "used to form compound tenses…" › "the passive voice"):
      // the parent says what it does
      const par = gs.length > 1 ? gs[0] : null, f = senseFlag(s, x) || (par && AUX_RE.test(par) ? 1 : 0);
      // a parent that is not a heading ("As a copulative verb:") is the meaning, its children refinements
      // (Gesetz: "law, legal act, bill, statute" › "a bill by the parliamentary legislator…")
      const useParent = par && (f === 1 || (!/:\s*$/.test(par) && (made.has(s) || !(s.form_of || []).length)));
      gl.push([useParent ? par : x, f]);
    }
    if (gl.length) o.gl = gl.slice(0, 24);
  }
  // FORMS=1: an entry whose every sense is "alternative spelling of X" names X (christian → Christian)
  if (process.env.FORMS && real.every((s) => s.alt_of && s.alt_of.length)) o.ao = real[0].alt_of[0].word;
  for (const s of r.sounds || []) if (s.ipa) { o.ipa = s.ipa; break; }
  const ids = new Set();
  for (const s of senses) for (const x of [].concat(s.senseid || [])) ids.add(String(x).replace(/^[a-z-]+:/, ""));
  const q = new Set(); let all = true;
  for (const s of real) { let any = false; for (const t of (s.tags || []).concat(s.raw_tags || [])) if (QUIET.has(t)) { q.add(t); any = true; } if (!any) all = false; }
  if (all && q.size) o.q = [...q];
  const text = String(r.etymology_text || "");
  if (text) {
    let x = text;
    const tree = x.search(/^Etymology tree$/m); if (tree >= 0) x = proseAfterTree(x.slice(tree), r.lang, r.word);   // above it there is at most a box naming the root
    o.x = x.replace(/\s+/g, " ").trim();
  }
  if (r.etymology_templates) {
    const et = slimEt(r.etymology_templates, text); if (et.length) o.et = et;
    for (const t of et) if ((t.n === "ety" || t.n === "etymon") && t.id) ids.add(t.id);
  }
  if (ids.size) o.id = [...ids];
  if (r.descendants) { const ds = []; flatDesc(r.descendants, 0, ds); if (ds.length) o.ds = ds; }
  // its "Derived terms" list: a word with no etymology of its own (tagträumen) is placed under the
  // entry that lists it (Tagtraum) by build-lexeme-graph.js
  if (r.derived) { const dv = [...new Set(r.derived.map((d) => d && d.word).filter((w) => w && w !== r.word && w.length < 60))].slice(0, 120); if (dv.length) o.dv = dv; }
  return o;
}

const fd = fs.openSync(IN, "r");
const out = fs.openSync(OUT, "w");
const CH = 16 << 20; const buf = Buffer.allocUnsafe(CH);
let pos = start > 0 ? start - 1 : 0, carry = null, lineStart = pos, first = start > 0, kept = 0, seen = 0, outBuf = [];
let done = false;
while (!done) {
  const got = fs.readSync(fd, buf, 0, CH, pos); if (!got) break;
  let from = 0;
  for (;;) {
    const nl = buf.indexOf(10, from); if (nl < 0 || nl >= got) break;
    const piece = buf.subarray(from, nl);
    const line = carry ? Buffer.concat([carry, piece]) : piece; carry = null;
    const ls = lineStart; lineStart = pos + nl + 1; from = nl + 1;
    if (first) { first = false; continue; }           // partial (or previous slice's) line
    if (ls >= end) { done = true; break; }
    if (line.length > 2) {
      seen++;
      let r; try { r = JSON.parse(line.toString("utf8")); } catch (e) { continue; }
      const s = slim(r); if (s) { kept++; outBuf.push(JSON.stringify(s)); if (outBuf.length >= 2000) { fs.writeSync(out, outBuf.join("\n") + "\n"); outBuf = []; } }
    }
  }
  if (!done && from < got) carry = carry ? Buffer.concat([carry, buf.subarray(from, got)]) : Buffer.from(buf.subarray(from, got));
  pos += got;
}
if (!done && carry && carry.length > 2 && !first && lineStart < end) { try { const s = slim(JSON.parse(carry.toString("utf8"))); if (s) { kept++; outBuf.push(JSON.stringify(s)); } } catch (e) {} }
if (outBuf.length) fs.writeSync(out, outBuf.join("\n") + "\n");
fs.closeSync(out);
{ const v = {}; for (const [c, m] of votes) v[c] = Object.fromEntries(m); fs.writeFileSync(OUT + ".langs.json", JSON.stringify(v)); }
process.stderr.write(`${IN} slice ${k}/${n}: ${seen} entries, ${kept} lemmas kept\n`);
