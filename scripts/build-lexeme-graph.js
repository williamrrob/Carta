#!/usr/bin/env node
/*
 * build-lexeme-graph.js — the four-language graph, built in one pass from slim
 * dictionary records (scripts/extract-kaikki.js) of English, French, German, Latin and the
 * ancestor languages they cite (Proto-Indo-European, Old French, …).
 *
 *   node --max-old-space-size=6000 scripts/build-lexeme-graph.js <slim dir>
 *
 * Node = one (language, page title, etymology number); entries differing only in part of
 * speech merge. A citation resolves to a node in this order:
 *   1 exact page title in that language · 2 that language's own title rule (Latin/Old English
 *   drop macrons, breves, dots; Ancient Greek drops macrons and breves; reconstructions drop the
 *   leading *) · 3 otherwise a bare node · homographs: by <id:…>, else the entry whose
 *   Descendants list names the citing word, else matching part of speech, else first (counted).
 * Edges: the entry's own templates (lexeme-lib.js); an ancestor's own entry outranks a chain
 * inferred from a descendant's entry; Descendants trees add edges the bottom-up pass missed
 * (the child's own etymology wins where they disagree); an entry with no history at all goes under
 * an entry that lists it among its Derived terms (src "v"); {{root}} only where the root isn't
 * already reached.
 *
 * Output: g/<hh>.json shards for scripts/build-map-index.js, key "<Language>|<title>[#n]":
 *   { l, t, g?, ipa?, hw?:1 (English headword with a words/ entry), lc?: en|fr|de|la, e?:1 (has
 *     an entry), up:[[key, kind, inferred?, src?]] (kind inh bor lbor der cal cmp aff; src
 *     "d" Descendants tree, "r" {{root}}, "s" stage bridge, "v" Derived terms list), fold?:[keys] (every parent in the same
 *     language: the non-affix parents it folds under), dr?:0 (not drawn), q?:1, en, ne, dbl, cog }
 * and g/stats.json (counts for the report). AMB=1 prints the commonest ambiguous citations and stops.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const readline = require("readline");
const { DatabaseSync } = require("node:sqlite");
const { junk, firstSpelling, cited, relations, doublets, cognates } = require("./lexeme-lib.js");
const P = require("../etym-parse.js");
const { derive } = require("./etym-derive.js");
const ROOT = path.join(__dirname, "..");
const DIR = process.argv[2];
const OUT = path.join(ROOT, "g");
const FOUR = { en: "English", fr: "French", de: "German", la: "Latin" };
const t0 = Date.now();
const log = (s) => process.stderr.write(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${s}\n`);

// ---- language names ------------------------------------------------------------------
const votes = new Map();
for (const f of fs.readdirSync(DIR)) if (f.endsWith(".langs.json"))
  for (const [c, m] of Object.entries(JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")))) {
    let x = votes.get(c); if (!x) votes.set(c, (x = new Map()));
    for (const [nm, v] of Object.entries(m)) x.set(nm, (x.get(nm) || 0) + v);
  }
const FIXED = { en: "English", fr: "French", de: "German", la: "Latin", "la-lat": "Late Latin", "la-new": "New Latin",
  "la-med": "Medieval Latin", "la-vul": "Vulgar Latin", "la-cla": "Classical Latin", "la-ecc": "Ecclesiastical Latin",
  "grc-koi": "Koine Greek", "grc-byz": "Byzantine Greek", grc: "Ancient Greek", frm: "Middle French", fro: "Old French", enm: "Middle English",
  ang: "Old English", "gem-pro": "Proto-Germanic", "ine-pro": "Proto-Indo-European", "gmw-pro": "Proto-West Germanic",
  "itc-pro": "Proto-Italic", xno: "Anglo-Norman", goh: "Old High German", gmh: "Middle High German", non: "Old Norse", dum: "Middle Dutch",
  ine: "Indo-European", tup: "Tupian", sem: "Semitic", gmw: "West Germanic", ato: "Atong" };   // families the dictionary cites by code alone
const nameCache = new Map();
function langName(c) {
  c = c.replace(/<.*/, "");   // "ine-pro<id:bend>": the code, then which root is meant
  if (FIXED[c]) return FIXED[c];
  let n = nameCache.get(c);
  if (n === undefined) {
    // the name most often given for the code; two languages at once ("hi,sa", Hindi and Sanskrit) → the first
    if (c.includes(",")) { nameCache.set(c, (n = langName(c.split(",")[0].trim()))); return n; }
    const m = votes.get(c); let k = -1;
    if (m) for (const [nm, v] of m) if (v > k && !/^(?:[\p{Ll}→]|(?:Indo|Proto)$)/u.test(nm)) { n = nm; k = v; }
    if (n === undefined) n = { lit: "Lithuanian", alg: "Algonquian", mun: "Munda", lav: "Latvian", ger: "German", fre: "French", gre: "Greek" }[c];   // codes of another standard, or of a whole family
    if (n === undefined) n = c.includes("-") ? langName(c.slice(0, c.lastIndexOf("-"))) : c;   // a regional code nobody names: pt-BR → Portuguese
    nameCache.set(c, n);
  }
  return n;
}
// a language named in prose → a name the dictionary uses, or null (then that step is left out):
// "Hindi and Sanskrit" → Hindi, "Late Middle High German" → Middle High German
let known = null;
function proseLang(l) {
  if (!known) { known = new Set(Object.values(FIXED).concat(Object.keys(LANG_ID))); for (const c of votes.keys()) known.add(langName(c)); }
  if (known.has(l) || /^(?:Pre|Proto)-\p{Lu}[\p{L}-]+$|^(?:Old Iranian|Anglo-Latin)$/u.test(l)) return l;   // stages without a code of their own
  const one = l.split(/,|\/|\s(?:and|or)\s/)[0].trim(); if (known.has(one)) return one;
  for (let w = one.split(" "); w.length > 1;) { w = w.slice(1); if (known.has(w.join(" "))) return w.join(" "); }
  return null;
}
// identity: period and dialect labels that cite the same written form share a node
const LANG_ID = {
  "Classical Latin": "Latin",
  "Anglian Old English": "Old English", "West Saxon Old English": "Old English", "Late Old English": "Old English",
  "Northumbrian Old English": "Old English", "Mercian Old English": "Old English", "Kentish Old English": "Old English",
  "Early Middle English": "Middle English", "Late Middle English": "Middle English",
  "Northern Middle English": "Middle English", "Southern Middle English": "Middle English",
  "Hellenistic Ancient Greek": "Ancient Greek", "Attic Greek": "Ancient Greek", "Epic Greek": "Ancient Greek",
  "Modern French": "French",
};
const langId = (l) => LANG_ID[l] || l;
const FAMILY = (l) => /(?:^|\s)Latin$/.test(l) && l !== "Old Latin" ? "Latin"
  : /^(?:Ancient|Koine|Hellenistic|Byzantine|Attic|Epic|Doric|Ionic) Greek$/.test(l) ? "Ancient Greek" : langId(l);
const famCache = new Map();
const famOf = (c) => { let f = famCache.get(c); if (f === undefined) famCache.set(c, (f = FAMILY(langName(c)))); return f; };
// etymology-only varieties kaikki has no dump for → the language whose entries hold their words
const VARIETY_OF = { "Anglo-Norman": "Old French", "Old Northern French": "Old French", "Old Latin": "Latin",
  "Classical Persian": "Persian", "Biblical Hebrew": "Hebrew", "Medieval Greek": "Greek", "Middle Low German": "Low German" };
// a word in Greek letters is Greek, whatever language the template that cites it was given ("an- + ὕδωρ" in an English entry)
const GREEK = /^[*-]?[\p{Script=Greek}\p{M}\s·-]+$/u;
// Latin words an English, French or German entry gives as its parts without saying they are Latin (generō + -ate, mōns)
const unsaidLatin = (f, t) => { if (!FOUR_FAM[f] || f === "Latin" || !t || /^-|-$/.test(t)) return false; const T = byTitle.get(f), L = byNorm.get("Latin"); if (!T || !L || T.has(nfc(t)) || T.has(nfc(t).toLowerCase())) return false; return (/[āēīōūȳăĕĭŏŭ]/i.test(nfc(t)) || /(?:us|um|is|ns|ō|io|tas|do|or|ex|ix)$/.test(t)) && L.has(ruleFor("Latin")(nfc(t))); };
const famOfRef = (ref) => { const f = ref.ln ? FAMILY(langId(ref.ln)) : famOf(ref.c); if (unsaidLatin(f, ref.t)) return "Latin"; return FOUR_FAM[f] && GREEK.test(ref.t || "") ? "Ancient Greek" : f; };
const FOUR_FAM = { English: "en", French: "fr", German: "de", Latin: "la" };

// ---- title rules (step 2) -------------------------------------------------------------
const nfc = (s) => String(s).normalize("NFC").trim();
const strip = (s, re) => s.normalize("NFD").replace(re, "").normalize("NFC");
const MAC_BREVE_DOT = /[̣̄̆̇]/g, MAC_BREVE = /[̄̆]/g;
function ruleOf(fam) {
  if (fam === "Latin" || fam === "Old Latin" || fam === "Old English") return (s) => strip(s.replace(/^\*/, ""), MAC_BREVE_DOT);
  if (fam === "Ancient Greek") return (s) => strip(s.replace(/^\*/, ""), MAC_BREVE);
  // reconstructions: an accent on a vowel or resonant marks stress, not a different word (*h₁en = h₁én);
  // the acute on k/g is the palatal (ḱ, ǵ), a different sound, and stays
  if (/^Proto-/.test(fam)) return (s) => s.replace(/^root\s+/, "").replace(/^\*/, "").normalize("NFD").replace(/([^kgKG])[\u0301\u0300]/g, "$1").normalize("NFC");
  return (s) => s.replace(/^root\s+/, "").replace(/^\*/, "");
}
const rules = new Map();
const ruleFor = (fam) => { let r = rules.get(fam); if (!r) rules.set(fam, (r = ruleOf(fam))); return r; };
// Hyphens inside a reconstruction only show how it is built: *h₂el-tó-s is *h₂eltós. The one at the end stays: *h₂ep-
// "water" is not the *h₂ep that others cite
const flat = (fam, s) => (/^Proto-/.test(fam) ? s.replace(/([^\s(-])-(?=[^\s)-])/gu, "$1") : s), bareId = (fam, s) => fam + "|" + flat(fam, ruleFor(fam)(s));
// Romance etyma are cited in the Latin accusative; fold to the nominative citation form
const latinCitation = (t) => t.replace(/tatem$/, "tas").replace(/([st])ionem$/, "$1io").replace(/ationem$/, "atio")
  .replace(/torem$/, "tor").replace(/sorem$/, "sor").replace(/ionem$/, "io");

// ---- nodes ------------------------------------------------------------------------------
// N[i] = { f: family, t: title/cited form, n?: ety no., e?: entry, ipa?, g?, h?, p: Set(pos), ids?, ds?, rels?, q?, labels: Map, forms: Map }
const N = [];
const byTitle = new Map();   // fam → Map(title → [i])
const byNorm = new Map();    // fam → Map(normTitle → [i])
const byFlat = new Map();    // the same for reconstructions, without the hyphens inside them
const byIdLater = new Set(), byId = new Map(), ownId = new Map();      // fam|title|id → i
const bareKey = new Map();   // fam|normForm → i
const keyOfNode = [];
const pushTo = (m, fam, k, i) => { let x = m.get(fam); if (!x) m.set(fam, (x = new Map())); const a = x.get(k); if (a) a.push(i); else x.set(k, [i]); };
const entryIdx = new Map();  // fam|title|n → i

// hidden until visited: Internet slang, neologisms, nonce words, slang (Will, Nov 2026: vulgar words are fine)
const QUIET_NOW = new Set(["slang", "Internet", "neologism", "nonce-word"]);
let records = 0;
// the reader's languages: inflected form → lemma titles (FORMS=1 extraction), for g/lex-<lc>
const READER = { fr: { forms: new Map() }, de: { forms: new Map() } };
let headwordsG = new Set();
const formSay = new Map();  // … and what its form-only pages say (children: "plural of child")
const formOf = new Map();   // English inflected form → lemma (FORMS=1 extraction), used only for words/ headwords
const baseOf = (t) => String(t).replace(/\s+(?:in|with|when|as|used)\s.*$/, "");   // works, "plural of work in its countable senses"
function addRecord(r) {
  if (r.fo) {
    const fo = [].concat(r.fo);
    if (r.l === "en") { const w = nfc(r.w); if (!formOf.has(w)) formOf.set(w, nfc(fo[0])); if (!r.g && r.fg) { const o = formSay.get(w) || []; o.push([r.p, r.fg, nfc(fo[0]), r.fn || ""]); formSay.set(w, o); } }
    else if (READER[r.l]) { const m = READER[r.l].forms; const w = nfc(r.w); let x = m.get(w); if (!x) m.set(w, (x = new Map())); for (const f0 of fo) { const f = nfc(f0); let p = x.get(f); if (!p) x.set(f, (p = new Set())); if (r.p) p.add(r.p); } }
    if (!r.g) return;   // a page that is only a form
  }
  const fam = famOf(r.l);
  const title = nfc(r.w);
  let ek = fam + "|" + title + "|" + (r.n || "");
  // roots of one shape on one page (*men- "to think", *men- "to stay") have no etymology number, only their own meaning
  if (/^Proto-/.test(fam) && !r.n && r.p === "root" && r.g) {
    const same = entryIdx.get(ek);
    if (same !== undefined && N[same].g && N[same].g !== r.g) { let k = 2; while (entryIdx.has(ek + "/" + k) && N[entryIdx.get(ek + "/" + k)].g !== r.g) k++; ek += "/" + k; r = { ...r, n: "/" + k }; }
  }
  let i = entryIdx.get(ek);
  if (i === undefined) {
    i = N.length;
    N.push({ f: fam, t: title, n: r.n, e: 1, p: new Set(), labels: new Map([[langId(langName(r.l)), 1]]) });
    entryIdx.set(ek, i);
    pushTo(byTitle, fam, title, i);
    const nt = ruleFor(fam)(title); pushTo(byNorm, fam, nt, i); if (/^Proto-/.test(fam)) pushTo(byFlat, fam, flat(fam, nt), i);
  }
  const x = N[i];
  records++;
  x.p.add(r.p);
  if (!x.g && r.g) x.g = r.g;
  if (!x.ipa && r.ipa) x.ipa = r.ipa;
  if (!x.h && r.h) x.h = nfc(r.h);
  if (r.x && !x.say) x.say = r.x;                      // for the card: the etymology text and every sense, whole
  if (r.sn) (x.sn || (x.sn = [])).push([r.p, r.sn]);
  if (r.q) { const qs = r.q.filter((t) => QUIET_NOW.has(t)); x.qn = (x.qn || 0) + (qs.length ? 1 : 0); if (READER[r.l]) { x.tags = x.tags || new Set(); for (const t of r.q) x.tags.add(t); } }
  if (READER[r.l] && r.g && !x.gs) x.gs = [];
  if (READER[r.l] && r.g && x.gs.length < 4 && !x.gs.includes(r.g)) x.gs.push(r.g);
  if (READER[r.l] && r.gl) { x.gl = x.gl || []; x.gl.push(r.gl); }   // senses per part of speech, for scripts/definitions.py
  x.pn = (x.pn || 0) + 1;
  // a page's own mark comes first; the source sometimes lists its namesakes' after it (both *sek- carry "cut" and "dry out")
  if (/^Proto-/.test(fam) && (r.id || [])[0]) ownId.set(i, String(r.id[0]).toLowerCase());
  (r.id || []).forEach((id, k) => { const q = fam + "|" + title + "|" + id; if (!byId.has(q) || (k === 0 && byIdLater.has(q))) { byId.set(q, i); if (k) byIdLater.add(q); else byIdLater.delete(q); } });
  if (r.ds) x.ds = x.ds ? x.ds.concat(r.ds) : r.ds;
  if (r.dv) x.dv = x.dv ? x.dv.concat(r.dv) : r.dv;
  let gotRel = false;
  if (r.et) {
    const rel = relations(r);
    if (rel.length) { x.rels = x.rels ? x.rels.concat(rel) : rel; gotRel = !rel.every((q) => q.to.shown || q.k === "root"); if (!gotRel && r.x && x.rels === rel) x.prose = r.x.slice(0, 400); }   // sources with no page of their own: the sentence may say more, and is read first
    if (r.l === "en") { const d = doublets(r); if (d.length) x.dbl = (x.dbl || []).concat(d); const c = cognates(r); if (c.length && !x.cog) x.cog = c.slice(0, 12); }
  }
  if (!gotRel && r.x && !x.rels) x.prose = r.x.slice(0, 400);   // where it came from is said first; the rest compares cognates
  if (r.ao && !x.ao) x.ao = nfc(r.ao);
  if (r.mf && !x.mf) x.mf = nfc(r.mf);
  x.lcode = r.l;
}
// ---- prose fallback (etym-parse.js, etym-derive.js) for entries whose templates gave nothing ----
let fromProse = 0, fromDerive = 0;
function proseRelations(i, langNames) {
  const x = N[i], self = langName(x.lcode);
  const o = P.parse(x.t, x.prose);
  // the meaning the sentence gives a word in brackets tells its namesakes apart: "Diminutive of testis (“testicle”)"
  const meant = (t) => { const k = x.prose.indexOf(t), m = k >= 0 && /^[^\s(]*\s*\((?:[^()“]*,\s*)?“([^”]+)”/.exec(x.prose.slice(k + t.length)); return m ? m[1] : undefined; };
  const withG = (ref) => { if (!ref.g) { const g = meant(ref.t); if (g) ref.g = g; } return ref; };
  const rel = [];
  const GRAM = /^(?:plural|singular|feminine|masculine|neuter|genitive|dative|accusative|nominative|ablative|oblique|diminutive|infinitive)\s+/i;
  // the sentence's own words left round the cited one ("the shape *haizēō", 'Erasmos "beloved"'), and what cites no word at all
  const NOTE = /^(?:(?:the\s+)?(?:shape|root|stem|form|word|compound|saints?['’]?\s+name)\s+)+(?=\S)/i, GLOSS = /\s*["“].*$/;
  const said = (t) => String(t).replace(/[;.]?\n[\s\S]*$/, "").replace(NOTE, "").replace(GLOSS, "").replace(GRAM, "").trim();
  const PROSE = /^(?:meaning|for|literally|sense|of|and|or|words?|language|unknown|uncertain)(?:$|\s)|^\*?$/i;
  const ref = (st) => { const r = { ln: st.l ? proseLang(st.l) : self, t: firstSpelling(said(st.t)) }; if (st.g) r.g = st.g; return withG(r); };
  const real = (st) => st && typeof st.t === "string" && !PROSE.test(said(st.t)) && P.fold(st.t).replace(/[*\-–‐\s()]/g, "").length > 0 && !junk(st.t) && (!st.l || proseLang(st.l) !== null);
  for (const p of o.parts.filter(real)) rel.push({ from: null, to: ref(p), k: "part", src: "prose", inferred: false });
  let cur = null;
  for (const st of o.chain) {
    if (st.p) {
      const ps = st.p.filter(real); if (!ps.length) continue;
      for (const c of ps) rel.push({ from: cur, to: ref(c), k: "part", src: "prose", inferred: cur !== null });
      const main = ps.filter((c) => !c.aff); cur = ref(main.length ? main[main.length - 1] : ps[ps.length - 1]);
      continue;
    }
    if (!real(st)) continue;
    const r = ref(st); rel.push({ from: cur, to: r, k: st.k || "der", src: "prose", inferred: cur !== null }); cur = r;
  }
  // "From English cliffhanger.", "From the English adjective lame": the same word in another language, which the parser takes for the entry itself
  if (!rel.length) {
    const m = /^(?:(?:Unadapted |Learned )?[Bb]orrow(?:ed|ing) |Inherited |Derived )?[Ff]rom (?:the )?((?:[A-Z][\p{L}-]+ ){1,3})(?:(?:proper noun|noun|verb|adjective|word|term|phrase) )?(\*?[\p{L}\p{M}'’-]+)(?=\s*(?:[.,;(]|$|where\b))/u.exec(x.prose), l = m && langNames.includes(m[1].trim()) ? m[1].trim() : null;
    if (l && l !== self && !PROSE.test(m[2])) rel.push({ from: null, to: { ln: l, t: m[2] }, k: /orrow/.test(m[0]) ? "bor" : "der", src: "prose", inferred: false });
  }
  if (rel.length) { fromProse++; return rel; }
  const tit = byTitle.get(x.f) || new Map();
  const dv = derive(x.t, x.prose, (t) => tit.has(t) || (x.f === "Latin" && (byNorm.get(x.f) || new Map()).has(ruleFor(x.f)(t))), langNames, self);
  if (!dv) return null;
  for (const p of dv.parts) rel.push({ from: null, to: withG({ ln: (p.l && proseLang(p.l)) || self, t: p.t }), k: "part", src: "prose", inferred: false });
  if (dv.parent) rel.push({ from: null, to: withG({ ln: (dv.parent.l && proseLang(dv.parent.l)) || self, t: dv.parent.t }), k: "der", src: "prose", inferred: false });
  if (rel.length) { fromDerive++; return rel; }
  return null;
}

// ---- resolution ------------------------------------------------------------------------------
const ambS = new Map();
const COMMON = new Set();
const TRACE = new Set((process.env.TRACE || "").split(",").filter(Boolean));   // TRACE="Arabic|قهوة": which entries say where a form comes from
const STOP = new Set(["the", "a", "an", "of", "to", "in", "or", "and", "for", "used", "form", "with", "as", "on", "from", "by", "that", "which", "be", "is"]);
const words = (s) => String(s).toLowerCase().match(/\p{L}+/gu)?.filter((w) => w.length > 2 && !STOP.has(w)) || [];
const POSW = { adv: /\badverb/i, adj: /\badjective/i, noun: /\bnoun|substantive/i, verb: /\bverb/i, name: /\bnoun|name/i };
const descStat = {};
const stat = { exact: 0, rule: 0, bare: 0, ambiguous: 0, ambiguousAffix: 0, ambiguousWord: 0, byId: 0, byDesc: 0, byPos: 0, byGloss: 0, byAffixGloss: 0, homographs: 0, descAmbiguous: 0, descByParent: 0, byParentLang: 0 };
// A form without a page stands once for each word it spells: Old French deu "due" (from dēbitus) is not deu "god" (from deus).
// next: what the text citing it says it comes from; pi: the entry whose list of descendants it is in
function bare(fam, form, label, disp, next, pi, kids, by) {
  const nk = bareId(fam, form);
  let v = bareKey.get(nk), i;
  if (v) i = v.find((j) => { const x = N[j];
    if (pi !== undefined) { if (x.pis && !x.pis.some((q) => q === pi || N[q].t !== N[pi].t || N[q].f !== N[pi].f)) return false; if (x.stop) return false; if (kids && kids.length && x.by && !/^Proto-/.test(fam) && !kids.some((w) => x.by.has(skel(w)))) return false; if (!next) next = [[N[pi].f, bareId(N[pi].f, N[pi].t)]]; }
    if (x.next && next) for (const [nf, nt] of next) { const has = x.next.get(nf); if (has && !has.has(nt) && ![...has].some((h) => apart(h, nt) <= 0.4)) return false; }
    return true; });
  if (i === undefined) { i = N.length; N.push({ f: fam, t: form, labels: new Map(), forms: new Map() }); if (v) { v.push(i); stat.bareTwins = (stat.bareTwins || 0) + 1; } else bareKey.set(nk, [i]); }
  const x = N[i];
  if (next && next.length) { x.next = x.next || new Map(); for (const [nf, nt] of next) { let a = x.next.get(nf); if (!a) x.next.set(nf, (a = new Set())); a.add(nt); } }
  if (pi !== undefined) (x.pis = x.pis || []).push(pi);
  if (by) (x.by = x.by || new Set()).add(skel(by));   // the words whose own text names it: a list of descendants that puts another word beneath it means another form (Old Norse bygg "barley" > big > bigg)
  x.labels.set(label, (x.labels.get(label) || 0) + 1);
  const d = disp || form; x.forms.set(d, (x.forms.get(d) || 0) + 1);
  return i;
}
const dsf = new Map(), dsForms = (c) => { let s = dsf.get(c); if (!s) dsf.set(c, (s = new Set([...(N[c].dsw || [])].map((q) => skel(q.slice(q.indexOf("|") + 1)))))); return s; };
// ref {c, t, d?, g?, id?}; ctx { lc, w, pos } of the citing word (for homographs), counts → stat or null
function resolve(ref, ctx, count) {
  const fam = famOfRef(ref);
  // a root told apart from its namesakes by a word in brackets: "*telh₂- (bear)"
  const told = /^(\*\S+)\s+\(([^()]+)\)$/.exec(ref.t || ""); if (told) ref = { ...ref, t: told[1], d: null, id: ref.id || told[2], g: ref.g || told[2] };
  let t = nfc(cited(ref.t));
  let cands = (byTitle.get(fam) || new Map()).get(t), how = "exact";
  if (!cands) {
    const rule = ruleFor(fam);
    cands = (byNorm.get(fam) || new Map()).get(rule(t));
    if (!cands && fam === "Latin") cands = (byNorm.get(fam) || new Map()).get(rule(latinCitation(t)));
    if (!cands && /^Proto-/.test(fam)) { const c = (byFlat.get(fam) || new Map()).get(flat(fam, rule(t))); if (c && c.length === 1) cands = c; }
    how = "rule";
  }
  if (!cands && VARIETY_OF[fam]) {
    // an etymology-only variety (no dump of its own): its words are entries of the parent language
    const pf = VARIETY_OF[fam], rule = ruleFor(pf);
    cands = (byTitle.get(pf) || new Map()).get(t) || (byNorm.get(pf) || new Map()).get(rule(t));
    if (cands && count) stat.byParentLang++;
    if (cands) how = null;
  }
  // a root cited without its hyphen (*sek, *steyp) is the root's entry only if the meanings agree: *h₂ep "off" is not *h₂ep- "water"
  if (!cands && /^Proto-/.test(fam) && /^[^\s-]+$/.test(t)) {
    const c = (byTitle.get(fam) || new Map()).get(t + "-"), say = new Set([...words((ref.g || "") + " " + (ref.id || "")), ...((ctx && ctx.gw) || [])]);
    const agree = c && say.size ? c.filter((i) => words((N[i].sn || []).flatMap((s) => s[1]).flat().join(" ") || N[i].g || "").some((w) => say.has(w))) : [];
    if (agree.length) { cands = agree; how = null; if (count) stat.rootHyphen = (stat.rootHyphen || 0) + 1; }
  }
  if (!cands) {
    const t1 = nfc(firstSpelling(t));
    if (t1 !== t) return resolve({ ...ref, t: t1, d: ref.d && nfc(firstSpelling(ref.d)) }, ctx, count);
    if (count) stat.bare++;
    const label = (fam === "Ancient Greek" && GREEK.test(t)) || fam === "Latin" && FOUR_FAM[ref.ln ? FAMILY(langId(ref.ln)) : famOf(ref.c)] !== "la" ? fam : ref.ln ? langId(ref.ln) : langId(langName(ref.c));
    const i = bare(fam, t, label, ref.d ? nfc(firstSpelling(ref.d)) : null, ctx && ctx.next, ctx && ctx.pi, ctx && ctx.kids, ctx && ctx.pi === undefined && !ctx.far ? ctx.w : undefined);
    if (ref.g && !N[i].g) N[i].g = ref.g;
    return i;
  }
  if (count && how) stat[how]++;
  // a cited form that names an entry gives it a label vote (Late Latin vs Latin) only for bare nodes
  if (count && cands.length > 1) stat.homographs++;
  if (ref.id && cands.length > 1) {
    for (const c of cands) { const hit = byId.get(fam + "|" + N[c].t + "|" + ref.id); if (hit === c) { if (count) stat.byId++; return c; } }
  }
  if (ctx && ctx.pi !== undefined && cands.length > 1) {
    // a Descendants-tree item: the candidate whose own entry already names this parent
    for (const c of cands) { const m = own.get(c); if (m && m.has(ctx.pi)) { stat.descByParent++; return c; } }
    for (const c of cands) { const m = own.get(c); if (m) for (const p of m.keys()) if (N[p].f === N[ctx.pi].f) { stat.descByParent++; return c; } }
  }
  // a word in a Descendants list whose only page is a spelling of some other word (Middle English hyer "hire", under Old English hīerra)
  if (ctx && ctx.pi !== undefined && cands.length === 1 && N[cands[0]].isAlt && N[cands[0]].cites) {
    const has = N[cands[0]].cites.get(N[ctx.pi].f), pt = bareId(N[ctx.pi].f, N[ctx.pi].t);
    if (has && !has.has(pt) && ![...has].some((h) => alike(h.slice(h.indexOf("|") + 1), pt.slice(pt.indexOf("|") + 1)))) return bare(fam, t, top1(N[cands[0]].labels), null, null, ctx.pi);
  }
  // written with long marks no page of this spelling has, but a form-only page does: Old English mǣst "most", not mæst "mast"
  const mk = nfc(cited(ref.d || ref.t));
  if (ctx && ctx.next && MARKS.test(mk.normalize("NFD")) && !cands.some((c) => nfc(N[c].h || N[c].t) === mk) && formPages(fam, t).some((p) => p.h && nfc(p.h) === mk)) {
    if (count) stat.formOnly = (stat.formOnly || 0) + 1;
    const b = bare(fam, t, N[cands[0]].labels ? top1(N[cands[0]].labels) : fam, mk, ctx.next); if (ref.g && !N[b].g) N[b].g = ref.g; return b;
  }
  // cāssus "from cadō" is not the page cassus "empty": other long marks, and a source that page doesn't name
  if (fam === "Latin" && ctx && ctx.near && ctx.near.length && MARKS.test(mk.normalize("NFD")) && !cands.some((c) => nfc(N[c].h || N[c].t) === mk || (N[c].kin && ctx.near.some((q) => N[c].kin.has(q))))) {
    if (count) stat.otherMarks = (stat.otherMarks || 0) + 1;
    return bare(fam, t, top1(N[cands[0]].labels), mk, ctx.next.concat(ctx.near.map((q) => [fam, q])));
  }
  if (cands.length === 1 && !(ctx && ctx.next && (ctx.next.length || N[cands[0]].isAlt))) return cands[0];
  // Which of the words so spelled is meant? Everything the citing text says is weighed: the sources it goes on to name
  // (the candidate whose own page names them too), the long marks it writes, its gloss, its part of speech; a page
  // that is only "alternative form of X" gives way to one that is a word itself.
  let best = -1, bs = -1e9, second = -1e9, clash = false;
  const raw = nfc(cited(ref.d || ref.t)), W = ref.g || ref.id ? new Set(words((ref.g || "") + " " + (ref.id || ""))) : null, pos = ref.p ? new Set([ref.p]) : ctx && ctx.pos, aff = /^\*?-|-$/.test(t);
  cands.forEach((c, k) => {
    const x = N[c]; let v = -k * 0.1, bad = 0, near = 0, hitAny = false;
    if (ctx && x.dsw && x.dsw.has(ctx.f + "|" + ctx.w)) v += 12;
    if (ctx && ctx.next && ctx.next.length && x.cites) {
      let hit = 0;
      for (const [nf, nt] of ctx.next) { const has = x.cites.get(nf); if (!has) continue; if (has.has(nt)) { hit = 1; continue; } const d = Math.min(...[...has].map((h) => apart(h, nt))); if (d > 0.5) bad = 1; else if (d > 0.34) near = 1; }
      if (!hit && x.cites.size && (x.isAlt || (ctx.f !== fam && ctx.pos && x.p && ![...x.cites.keys()].some((f) => ctx.next.some((q) => q[0] === f)) && ((ctx.pos.has("verb") && !x.p.has("verb") && ctx.pos.size === 1) || (x.p.has("verb") && x.p.size === 1 && !ctx.pos.has("verb")))))) near = 1;   // nor is a verb (fix) from a noun (fixen "vixen") whose sources it doesn't name
      // a page that is only a spelling of another word, none of whose sources is one this text names
      if (!hit && !bad && x.isAlt && x.cites.size && ![...x.cites].some(([f, a]) => ctx.next.some(([nf, nt]) => [...a].some((h) => alike(h.slice(h.indexOf("|") + 1), nt.slice(nt.indexOf("|") + 1)))))) bad = 1;
      if (hit) { v += 10; bad = 0; hitAny = true; } else if (bad) v -= 6;
      else if (ctx.next.some(([nf]) => x.cites.has(nf))) v -= 1;   // near, but not the source named (pagina for pagius)
    }
    if (MARKS.test(raw.normalize("NFD")) && x.h && MARKS.test(x.h.normalize("NFD"))) v += nfc(x.h) === raw ? 5 : -4;
    else if (fam === "Latin" && MARKS.test(raw.normalize("NFD")) !== MARKS.test((x.h || x.t).normalize("NFD"))) v -= 2.5;   // manus "hand", not mānus "good"
    if (W && W.size) { let o = 0; const g1 = words(x.g || ""); for (const w of W) { if (g1.includes(w)) o += 3; else if ((x.gw || (x.gw = new Set(words((x.sn || []).flatMap((s) => s[1]).flat().join(" "))))).has(w)) o += 2; } v += Math.min(o, 7) - (o ? 0 : 1.5); if (o) bad = 0; }
    if (/^Proto-/.test(fam) && cands.length > 1) {
      const own = ownId.get(c); if (own && W && W.has(own)) v += 4;   // *wer- (heed): the page says which of the roots it is
      // no meaning given: the root whose descendants the citing text goes on about (*h₂eǵ-, whence *agō), else the one with more of them
      if (!(W && W.size) && x.dsw) { if (ctx && ctx.say) { let o = 0; for (const f of ctx.say.match(/\*[\p{L}\p{M}₁₂₃ʰʷ-]{3,}/gu) || []) if (dsForms(c).has(skel(f))) o++; v += Math.min(o, 2) * 2; } v += Math.min(2, Math.log2(1 + x.dsw.size) * 0.3); }
    }
    if (x.isAlt) v -= 3;
    // nothing said of its meaning: the citing word's own is a hint (page "a youth attending a person")
    if (!(W && W.size) && ctx && ctx.gw && ctx.gw.size) { const g = x.gw || (x.gw = new Set(words((x.sn || []).flatMap((s) => s[1]).flat().join(" ") || x.g || ""))); let o = 0; for (const w of ctx.gw) if (g.has(w) && !COMMON.has(w)) o++; v += Math.min(o, 3) * 0.8; if (o) near = 0; }
    // its source only looks something like the one named, and nothing in its meaning agrees: sex is not from "alternative form of
    // sax", due not from deu "god" because debitus and deus have letters in common
    if (near && !hitAny && !(W && W.size && [...W].some((w) => (x.gw || new Set()).has(w) && !COMMON.has(w)))) { bad = 1; if (count) stat.nearOnly = (stat.nearOnly || 0) + 1; }
    if (x.isAlt && !hitAny && ctx && ctx.next && pos && x.p && ![...pos].some((p) => x.p.has(p))) bad = 1;   // said (a verb) from seide "alternative form of seed"
    if (pos && x.p) { if (aff) { if ([...pos].some((p) => POSW[p] && POSW[p].test(x.g || ""))) v += 2.5; } else if ([...pos].some((p) => x.p.has(p))) v += 2; }
    if (x.rels || x.cites || x.say) v += 0.4;
    if (v > bs) { second = bs; bs = v; best = c; clash = !!bad; } else if (v > second) second = v;
  });
  // every page so spelled comes from somewhere else than this text says (Middle English why "alternative form of quy", a heifer,
  // where the text goes on to Old English hwȳ): the word meant has no page, and stands as a form of its own
  if (clash && ctx && ctx.next && (!W || !W.size || N[best].isAlt || bs < 0)) {
    if (count) { stat.noPage = (stat.noPage || 0) + 1; }
    const b = bare(fam, t, N[best].labels ? top1(N[best].labels) : fam, ref.d ? nfc(firstSpelling(ref.d)) : null, ctx.next, ctx.pi); if (ref.g && !N[b].g) N[b].g = ref.g; return b;
  }
  if (count && cands.length > 1) { if (bs - second < 0.5) { stat.ambiguous++; if (aff) stat.ambiguousAffix++; else stat.ambiguousWord++; } else stat.weighed = (stat.weighed || 0) + 1; } else if (!count) stat.descAmbiguous++;
  return best;
}
const SUFFIXES = { English: new Set("ion er ism able ous age ive ed ing ity ness ment al ic ist ly en y ize ise ful less dom hood ship ish or ate ify ian an ous oid ose ine ene yl".split(" ")), German: new Set("er lich ig ung heit keit isch bar sam los haft schaft in chen lein ismus ist ität ieren".split(" ")), French: new Set("age ment tion eur euse iste isme able ique ité té erie eux ier ière if al".split(" ")) };
const MARKS = /[\u0304\u0306\u0302]/;
const top1 = (m) => [...m].sort((a, b) => b[1] - a[1])[0][0];
// two spellings of one word (pullos / pullus, hwī / hwȳ): the same first letter and most of the rest
const skel = (s) => String(s).normalize("NFD").replace(/[\p{M}*()\-‐'’\s]/gu, "").toLowerCase();
const UNSURE = /\bunknown\b|\buncertain\b|\bobscure\b|\bunclear\b|\bdisputed\b|\bunexplained\b|no (?:known|certain|clear|accepted|generally accepted) etymology/i;
const apart = (a, b) => { const x = skel(a.slice(a.indexOf("|") + 1)), y = skel(b.slice(b.indexOf("|") + 1)); if (!x || !y || x.startsWith(y) || y.startsWith(x)) return 0; const p = Array.from({ length: y.length + 1 }, (_, j) => j); for (let i = 1; i <= x.length; i++) { let q = p[0]; p[0] = i; for (let j = 1; j <= y.length; j++) { const o = p[j]; p[j] = Math.min(p[j] + 1, p[j - 1] + 1, q + (x[i - 1] === y[j - 1] ? 0 : 1)); q = o; } } return p[y.length] / Math.max(x.length, y.length); };
// pages that are only a form of another word (scripts/extract-formpages.js)
const formP = new Map();
const formPages = (fam, t) => formP.get(fam + "|" + ruleFor(fam)(t)) || [];
const alikeMemo = new Map();
function alike(a, b) {
  const k = a + "\t" + b; let r = alikeMemo.get(k); if (r !== undefined) return r;
  const x = skel(a), y = skel(b); if (!x || !y || x === y || x.startsWith(y) || y.startsWith(x)) r = true;
  else { const d = [...Array(x.length + 1)].map((_, i) => [i]); for (let j = 1; j <= y.length; j++) d[0][j] = j; for (let i = 1; i <= x.length; i++) for (let j = 1; j <= y.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)); r = d[x.length][y.length] <= Math.max(x.length, y.length) * 0.5; }
  if (alikeMemo.size > 3e5) alikeMemo.clear(); alikeMemo.set(k, r); return r;
}
const normRef = (r) => { const f = famOfRef(r); return [f, bareId(f, nfc(cited(r.t)))]; };

// ---- edges ---------------------------------------------------------------------------------
// own[i]: Map(parent → {k, s}) from i's own entry; inf[i]: inferred from descendants' entries
const own = new Map(), inf = new Map();
const KRANK = { inh: 0, bor: 1, lbor: 1, cal: 2, der: 3, part: 4, root: 5 };
function edge(store, c, p, k, s) {
  if (c === p) return;
  let m = store.get(c); if (!m) store.set(c, (m = new Map()));
  const o = m.get(p);
  if (!o) m.set(p, { k, s });
  else if (s === "f") o.s = "f";
  else if ((KRANK[k] ?? 9) < (KRANK[o.k] ?? 9) && !(o.k === "part" && k === "der")) o.k = k;
}

async function load() {
  const fp = path.join(DIR, "formpages.jsonl");
  if (fs.existsSync(fp)) for await (const line of readline.createInterface({ input: fs.createReadStream(fp), crlfDelay: Infinity })) { const r = JSON.parse(line), f = famOf(r.l), k = f + "|" + ruleFor(f)(nfc(r.w)); let a = formP.get(k); if (!a) formP.set(k, (a = [])); if (a.length < 6) a.push(r); }
  log(`${formP.size} form-only pages`);
  const files = fs.readdirSync(DIR).filter((f) => /^slim-.*\.jsonl$/.test(f)).sort();
  for (const f of files) {
    const rl = readline.createInterface({ input: fs.createReadStream(path.join(DIR, f)), crlfDelay: Infinity });
    for await (const line of rl) if (line) addRecord(JSON.parse(line));
    log(`${f}: ${N.length} nodes`);
  }
}

function build() {
  // words half the definitions use say nothing of which of two namesakes is meant
  { const df = new Map(); for (const x of N) if (x.g) for (const w of new Set(words(x.g))) df.set(w, (df.get(w) || 0) + 1); for (const [w, n] of [...df].sort((a, b) => b[1] - a[1]).slice(0, 160)) COMMON.add(w); }
  const nEntries = N.length;
  const langNames = [...new Set([...votes.keys()].map(langName))].filter((n) => /^[A-Z]/.test(n)).sort((a, b) => b.length - a.length);
  for (let i = 0; i < nEntries; i++) if (N[i].prose) { const r = proseRelations(i, langNames); if (r) N[i].rels = r; N[i].prose = null; }
  // an alternative spelling with no history of its own takes its main spelling's (christian → Christian)
  // (the structured link, else a gloss that says so: "Alternative letter-case form of Buddha."; the
  // target must be a page of the same language; "India from the NATO/ICAO Phonetic Alphabet" → India)
  let alt = 0;
  const ALT = /^(?:(?:alternative|uncommon|obsolete|archaic|dated|rare|nonstandard|informal|eye dialect|less common|standard)\s+)?(?:letter-case\s+|spelling\s+|typographic(?:al)?\s+|capitali[sz]ation\s+)?(?:form|spelling|variant)\s+of\s+(.+?)\.?$/i;
  const target = (s0) => String(s0).replace(/\s*\(.*$/, "").replace(/\s+from\s+the\s+.*$/, "").replace(/[.;:,]+$/, "").trim();
  for (let i = 0; i < nEntries; i++) {
    const x = N[i]; if (x.rels) continue;
    let t = x.ao ? target(x.ao) : null;
    if (!t && x.g) { const m = x.g.match(ALT); if (m) t = target(m[1]); }
    if (!t || t === x.t || !(byTitle.get(x.f) || new Map()).has(t)) continue;
    x.rels = [{ from: null, to: { c: x.lcode, t }, k: "der", src: "alt", inferred: false, alt: 1 }]; alt++;
  }
  log(`alternative spellings placed under their main spelling: ${alt}`); stat.altOf = alt;
  // a phrase with nothing said of it is made of its words, the last one first (electronic mail)
  let phr = 0;
  { const T = byTitle.get("English"); for (let i = 0; i < nEntries; i++) { const x = N[i]; if (x.f !== "English" || x.rels || x.say || !/^\S+ \S+$/.test(x.t)) continue; const ws = x.t.split(" "); if (!ws.every((w) => T.has(w))) continue; x.rels = ws.reverse().map((w) => ({ from: null, to: { c: "en", t: w }, k: "part", src: "words", inferred: false })); phr++; } }
  log(`phrases placed with their words: ${phr}`);
  // a word its own entry defines as made from another (Fahrer, "agent noun of fahren") comes from that one, if nothing more is said
  let mk = 0;
  for (let i = 0; i < nEntries; i++) { const x = N[i]; if (x.rels || !x.mf || x.mf === x.t || !(byTitle.get(x.f) || new Map()).has(x.mf)) continue; x.rels = [{ from: null, to: { c: x.lcode, t: x.mf }, k: "der", src: "alt", inferred: false }]; mk++; }
  log(`words placed under the word their definition says they are made from: ${mk}`); stat.madeFrom = mk;
  // an English headword whose pages say nothing of their history but which is also an inflected form (bones: the
  // instrument; plural of bone) takes the form-of link. Where every page of it has another history (said "aforementioned",
  // won the Korean money), the form is a word of its own beside them: said, "simple past of say"
  let fo = 0, foNew = 0, foTwin = 0;
  for (const [w, is] of [...(byTitle.get("English") || [])]) {
    if (!formOf.has(w) || !headwordsG.has(w)) continue;
    const say = formSay.get(w), base = baseOf(say ? say[0][2] : formOf.get(w)), bp = say ? say[0][0] : undefined; if (base === w) continue;
    if (is.some((i) => N[i].p.has("form"))) continue;
    if (!is.some((i) => N[i].rels)) { N[is[0]].rels = [{ from: null, to: { c: "en", t: base, p: bp }, k: "der", src: "form", inferred: false }]; fo++; continue; }
    if (!say || is.some((i) => N[i].rels && N[i].rels.some((r) => r.from === null && nfc(cited(r.to.t)) === base && famOfRef(r.to) === "English"))) continue;
    // the form and one of those words are one etymology on the page (said, "simple past of say" and "aforementioned"): that point is
    // the form's too, and what it is a form of is part of what it is built on
    const twin = is.find((i) => (N[i].n || "") === say[0][3] && N[i].rels);
    if (twin !== undefined) { N[twin].rels.push({ from: null, to: { c: "en", t: base, p: bp }, k: "part", src: "form", inferred: false }); foTwin++; continue; }
    const i = N.length; N.push({ f: "English", t: w, n: "form", e: 1, p: new Set(["form"]), labels: new Map([["English", 1]]), lcode: "en", g: say[0][1][0], sn: say.map((x) => [x[0], x[1]]),
      rels: [{ from: null, to: { c: "en", t: base, p: bp }, k: "der", src: "form", inferred: false }] });
    is.push(i); foNew++;
  }
  log(`inflected forms standing beside words of other origin: ${foNew}; one with such a word: ${foTwin}`); stat.formBeside = foNew;
  log(`history-less headwords placed under their lemma as inflected forms: ${fo}`); stat.formOfLemma = fo;
  log(`prose fallback: ${fromProse} entries from etymology prose, ${fromDerive} from in-language derivations`);
  // what each entry's own text names as its sources, by language, for telling namesakes apart; a page that is only another
  // spelling of a word speaks with that word's sources
  for (let i = 0; i < nEntries; i++) {
    const x = N[i]; if (x.ds) { x.dsw = new Set(); for (const d of x.ds) x.dsw.add(famOf(d[1]) + "|" + nfc(String(d[2]))); }
    x.isAlt = !!(x.ao || (x.g && (ALT.test(x.g) || /^(?:[\p{L}-]+ ){0,3}(?:spelling|form|misspelling|variant) of /iu.test(x.g))));
    if (!x.rels) continue;
    for (const r of x.rels) { if (r.k === "part") { const q = normRef(r.to); if (q[0] === x.f) (x.kin = x.kin || new Set()).add(q[1]); continue; } const [f, t] = normRef(r.to); if (f === x.f) { (x.kin = x.kin || new Set()).add(t); continue; } if (!x.cites) x.cites = new Map(); let a = x.cites.get(f); if (!a) x.cites.set(f, (a = new Set())); a.add(t); }
  }
  for (let i = 0; i < nEntries; i++) { const x = N[i]; if (!x.isAlt || x.cites) continue; const m = x.ao ? [0, x.ao] : ALT.exec(x.g); for (const j of (m && byTitle.get(x.f).get(target(m[1]))) || []) if (N[j].cites && j !== i) { x.cites = x.cites || new Map(); for (const [f, a] of N[j].cites) x.cites.set(f, new Set([...(x.cites.get(f) || []), ...a])); } }
  for (let i = 0; i < nEntries; i++) { const x = N[i]; if (!x.isAlt) continue; const m = x.ao ? [0, x.ao] : ALT.exec(x.g || ""), j = ((m && byTitle.get(x.f).get(target(m[1]))) || []).find((j) => j !== i); if (j !== undefined && apart(N[j].t, x.t) <= 0.34) x.near = 1; if (j !== undefined) x.gw = new Set(words((N[j].sn || []).flatMap((s) => s[1]).flat().join(" ") || N[j].g || "")); }
  // pass 1: entries' own relations
  for (let i = 0; i < N.length; i++) {
    const x = N[i]; if (!x.rels || !x.e) continue;
    const ctx = { f: x.f, w: x.t, pos: x.p, gw: new Set(words((x.sn || []).flatMap((s) => s[1]).flat().slice(0, 4).join(" ") || x.g || "")) };
    const refIdx = new Map();
    // the sources named after each one, in the order the text gives them
    // "epididymis + ous": an ending written without its hyphen
    { const ps = x.rels.filter((r) => r.k === "part" && r.from === null), l = ps[ps.length - 1], T = byTitle.get(x.f);
      if (ps.length > 1 && SUFFIXES[x.f] && !/-$/.test(ps[0].to.t) && SUFFIXES[x.f].has(l.to.t) && x.t.toLowerCase().endsWith(l.to.t) && T.has("-" + l.to.t)) l.to = { ...l.to, t: "-" + l.to.t };
      // work + -ing, swear + -en: what takes these is the verb, not the noun or the adjective beside it
      if (x.f === "English" && ps.length === 2 && !ps[0].to.p && (l.to.t === "-ing" || (/^-(?:ed|en|t|n)$/.test(l.to.t) && x.p && x.p.has("verb")))) ps[0].to = { ...ps[0].to, p: "verb" }; }
    const steps = x.rels.filter((r) => r.k !== "part" && r.k !== "root").map((r) => r.to), after = new Map(); steps.forEach((r, k) => { if (!after.has(r)) after.set(r, steps.slice(k + 1)); });
    // the same word cited twice, once with its meaning: "amō" in one template, "amō (to love)" in the next
    { const said = new Map(); for (const r of x.rels) if (r.to.g) said.set((r.to.c || r.to.ln) + "|" + r.to.t, r.to.g); for (const r of x.rels) if (!r.to.g) { const g = said.get((r.to.c || r.to.ln) + "|" + r.to.t); if (g) r.to.g = g; } }
    const R = (ref, part) => { const k = (ref.c || ref.ln) + "|" + ref.t + "|" + (ref.id || ""); let j = refIdx.get(k); if (j === undefined) { const f = famOfRef(ref); refIdx.set(k, (j = resolve(ref, { ...ctx, say: x.say, pos: part && !/^\*?-|-$/.test(ref.t) ? undefined : ctx.pos, next: (after.get(ref) || []).map(normRef).filter((q) => q[0] !== f), near: x.rels.filter((r) => r.from === ref).map((r) => normRef(r.to)).filter((q) => q[0] === f && !/^[^|]*\|\*?-/.test(q[1])).map((q) => q[1]) }, true))); } return j; };
    // "From Middle English fede, from the verb (see above)": the verb beside it is its source; a Middle English page so spelled may be another word (fede "feud")
    if (x.f === "English" && x.say) { const m = /^(?:Inherited )?[Ff]rom Middle English (?:(?!\bfrom\b)[^.;]){0,60}?,? from the (verb|noun|adjective)\b(?= \(see|[.;,]|$)/.exec(x.say), p = m && { verb: "verb", noun: "noun", adjective: "adj" }[m[1]];
      const sib = p && !(x.p && x.p.has(p)) && (byTitle.get("English").get(x.t) || []).find((j) => j !== i && N[j].p && N[j].p.has(p)); if (sib !== undefined && sib !== null && sib !== false) { edge(own, i, sib, "der", ""); x.rels = null; stat.fromBeside = (stat.fromBeside || 0) + 1; continue; } }
    const line = [];   // the steps its text takes back, nearest first: build-map-index.js uses them where a line stops short
    for (const r of x.rels) {
      const p = R(r.to, r.k === "part"); if (r.k !== "part" && r.k !== "root" && p !== i && !line.includes(p) ) line.push(p);
      if (r.from === null) edge(own, i, p, r.k, r.k === "root" ? "r" : r.alt ? "a" : r.k === "part" && r.src === "form" ? "f" : "");
      else { const c = R(r.from); if (c === p) continue; edge(inf, c, p, r.k, ""); const v = inf.get(c).get(p); if (v.last !== i) { v.votes = (v.votes || 0) + 1; v.last = i; } if (TRACE.has(N[c].f + "|" + N[c].t)) log(`trace ${N[c].t} ← ${N[p].f} ${N[p].t} (${r.k}) says ${x.f} ${x.t}`); }
    }
    if (line.length && !N[line[line.length - 1]].e && x.say && UNSURE.test(x.say.slice(0, 260))) N[line[line.length - 1]].stop = 1;   // as far as it can be followed
    x.rels = null; if (line.length > 1) x.line = line.slice(0, 12);
  }
  log(`entries' own relations: ${own.size} children; inferred chains for ${inf.size}`);
  // a form with no entry whose page says which word it is a form of comes from that word
  let formLed = 0;
  for (let i = nEntries; i < N.length; i++) {
    const x = N[i]; if (x.e || own.has(i) || [...x.forms.keys()].every((f) => f[0] === "*")) continue;
    // cited forms are nominatives, accusatives, participles and infinitives; and a form of another stem (ἰδεῖν of ὁράω, lātus of ferō) has a source of its own
    const all = formPages(x.f, x.t).filter((p) => !/\b(?:dative|ablative|genitive|vocative|locative|instrumental)\b|\b(?:first|second|third)-person\b/.test(p.g) && (skel(p.of)[0] === skel(x.t)[0] || !inf.has(i))); if (!all.length) continue;
    const marked = [...x.forms.keys(), x.t].filter((f) => MARKS.test(f.normalize("NFD"))).map(nfc), ps = marked.length && all.some((p) => marked.includes(nfc(p.h || p.w))) ? all.filter((p) => marked.includes(nfc(p.h || p.w))) : all;
    const T = byTitle.get(x.f) || new Map(), B = byNorm.get(x.f) || new Map(), rule = ruleFor(x.f), opts = new Map();
    for (const p of ps) for (const j of T.get(nfc(p.of)) || B.get(rule(nfc(p.of))) || []) {
      // the lemma's own sources must not be another word's than those the citing texts go on to name
      let v = 0; if (x.next && N[j].cites) for (const [f, a] of x.next) { const has = N[j].cites.get(f); if (!has) continue; const d = Math.min(...[...a].flatMap((q) => [...has].map((h) => apart(h, q)))); v += d <= 0.4 ? 3 : -3; }
      if (x.next) for (const a of x.next.get(x.f) || []) v += apart(a, N[j].t) <= 0.2 ? 4 : 0;
      if (N[j].p && N[j].p.has("verb")) v += 0.5; if (N[j].rels || N[j].cites || own.has(j)) v += 0.4; if (N[j].isAlt) v -= 1;
      if (!(v <= opts.get(j))) opts.set(j, v);
    }
    const [best] = [...opts].sort((a, b) => b[1] - a[1]); if (!best || best[1] < (x.next && x.f !== "Latin" ? 3 : -1)) continue;
    if (bareKey.get(bareId(x.f, x.t)).length > 1 && best[1] < 3 && x.next) continue;   // several words so spelled: only the one whose sources agree
    edge(own, i, best[0], "der", ""); formLed++;
  }
  log(`forms without an entry placed under the word they are a form of: ${formLed}`); stat.formLed = formLed;
  // an ancestor's own entry outranks a chain inferred from a descendant's entry
  let infKept = 0, infDropped = 0;
  const hasOwnHistory = (i) => { const m = own.get(i); if (!m) return false; for (const v of m.values()) if (v.k !== "root" && v.s !== "a") return true; return false; };
  let infOutvoted = 0, infReversed = 0;
  // does i's stated line of descent (its own entries' words, nothing pieced together) run through c?
  const sameWord = (a, b) => a === b || (N[a].f === N[b].f && skel(N[a].t) === skel(N[b].t));   // whichever of the namesakes was picked
  const comesFrom = (i, c, n = 0) => { const m = own.get(i); if (!m || n > 12) return false; for (const [p, v] of m) if (v.s !== "i" && v.s !== "d" && v.s !== "a" && v.k !== "part" && v.k !== "root" && (sameWord(p, c) || comesFrom(p, c, n + 1))) return true; return false; };
  // what an entry says of itself outranks what other entries' lines imply of it: one whose text names other sources, or none known
  let infDenied = 0;
  const denies = (c, p, votes) => { const x = N[c]; if (!x.e || !x.say) return false; if (!x.sayW) x.sayW = new Set(x.say.replace(/“[^”]*”/g, " ").split(/[^\p{L}\p{M}'’\-*]+/u).map(skel)); const pt = skel(N[p].t); if (x.sayW.has(pt) || (/\s/.test(N[p].t) && skel(x.say).includes(pt))) return false; return !/^(?:cognate|compare|see|doublet|akin|related)\b/i.test(x.say) || votes < 2; };
  for (const [c, m] of inf) {
    for (const p of m.keys()) if (comesFrom(p, c)) { m.delete(p); infReversed++; } else if (denies(c, p, m.get(p).votes || 1)) { m.delete(p); infDenied++; }   // "from A and B" is not A from B: Mach's Japanese namesake comes from it
    if (!m.size) continue;
    if (hasOwnHistory(c)) { infDropped += m.size; continue; }
    // several descendants route different chains through one form that has no entry of its own
    // (Old French suer "sister" / suer "to sweat"): per source language, keep the source most of
    // them name; parts are kept as they are
    const best = new Map();
    for (const [p, v] of m) if (v.k !== "part") { const f = N[p].f; best.set(f, Math.max(best.get(f) || 0, v.votes || 1)); }
    for (const [p, v] of m) {
      if (v.k !== "part" && (v.votes || 1) < best.get(N[p].f)) { infOutvoted++; continue; }
      edge(own, c, p, v.k, "i"); infKept++;
    }
  }
  inf.clear();
  // a form that came to stand beside the page of its spelling, and about which nothing more is known, is that page's word after all
  { let joined = 0; const kids = new Map(); for (const [c, m] of own) for (const p of m.keys()) if (!N[p].e && !own.get(p)) { let a = kids.get(p); if (!a) kids.set(p, (a = [])); a.push(c); }
    for (const [p, cs] of kids) { const x = N[p]; if (x.stop || formPages(x.f, x.t).length) continue; const T = (byTitle.get(x.f) || new Map()).get(x.t) || (byNorm.get(x.f) || new Map()).get(ruleFor(x.f)(x.t)); if (!T) continue;
      const t = T.length === 1 ? T : T.filter((j) => !N[j].isAlt); if (t.length !== 1 || cs.includes(t[0]) || cs.some((c) => comesFrom(t[0], c))) continue;
      const g = N[t[0]].gw || new Set(words((N[t[0]].sn || []).flatMap((s) => s[1]).flat().join(" ") || N[t[0]].g || "")), say = cs.some((c) => words((N[c].sn || []).flatMap((s) => s[1]).flat().slice(0, 6).join(" ") || N[c].g || "").some((w) => g.has(w) && !COMMON.has(w))); if (!say && !(T.length === 1 && (!N[t[0]].isAlt || N[t[0]].near))) continue;
      for (const c of cs) { const m = own.get(c), v = m.get(p); m.delete(p); if (!m.has(t[0])) m.set(t[0], v); } joined++; }
    log(`empty twins joined to the page of their spelling: ${joined}`); stat.twinsJoined = joined; }
  // an older spelling the main one comes from (ϝοῖκος, "alternative form of οἶκος") is its source, not its offshoot
  let altTurned = 0;
  for (const [c, m] of own) for (const [p, v] of m) if (v.s === "a") { if (comesFrom(p, c)) { m.delete(p); altTurned++; } else v.s = ""; }
  log(`older spellings no longer placed under the word that comes from them: ${altTurned}`);
  log(`inferred steps kept ${infKept}, dropped ${infDropped} (the ancestor's own entry says otherwise), ${infOutvoted} outvoted, ${infReversed} the wrong way round, ${infDenied} against what the entry says of itself`);
  Object.assign(descStat, { infKept, infDropped, infOutvoted });
  // Descendants trees
  const loaded = new Set(); for (let i = 0; i < nEntries; i++) loaded.add(N[i].f);
  let descAdded = 0, descSkipped = 0, descAgree = 0;
  const crossParent = (i) => { const m = own.get(i); if (!m) return false; for (const [p, v] of m) if (N[p].f !== N[i].f && v.k !== "root") return true; return false; };
  for (let i = 0; i < nEntries; i++) {
    const ds = N[i].ds; if (!ds) continue;
    const items = ds.map((d) => ({ d: d[0], c: d[1], w: nfc(String(d[2]).replace(/^\?\s*/, "")), fl: d[3] || 0 }));
    const par = new Int32Array(items.length).fill(-1);
    const stack = [];
    for (let k = 0; k < items.length; k++) {
      while (stack.length && items[stack[stack.length - 1]].d >= items[k].d) stack.pop();
      par[k] = stack.length ? stack[stack.length - 1] : -1;
      stack.push(k);
    }
    const keep = new Uint8Array(items.length);
    for (let k = 0; k < items.length; k++) {
      const it = items[k];
      if (!it.c || it.c === "unknown" || junk(it.w)) continue;
      if (loaded.has(famOf(it.c))) for (let q = k; q >= 0 && !keep[q]; q = par[q]) keep[q] = 1;
    }
    const nodeOf = new Int32Array(items.length).fill(-2);
    for (let k = 0; k < items.length; k++) {
      if (!keep[k]) continue;
      const it = items[k];
      const pi = par[k] < 0 ? i : nodeOf[par[k]];
      if (pi < 0) { nodeOf[k] = -1; continue; }
      const kids = []; for (let q = k + 1; q < items.length && items[q].d > it.d; q++) kids.push(items[q].w);
      const c = resolve({ c: it.c, t: it.w }, { f: N[pi].f, w: N[pi].t, pos: null, pi, kids }, false);
      nodeOf[k] = c;
      if (c === pi) continue;
      const kind = it.fl === 1 ? "bor" : it.fl === 2 ? "cal" : N[c].f === N[pi].f ? "der" : "inh";
      const m = own.get(c);
      if (m && m.has(pi)) { descAgree++; continue; }
      // two roots of one shape list the same form (*bʰunégti "enjoy", *bʰunégti "flee"): what the list puts beneath it goes with it
      if (m && N[pi].pis) { const tw = bareKey.get(bareId(N[pi].f, N[pi].t)), o = tw && tw.length > 1 && [...m.keys()].find((q) => q !== pi && tw.includes(q)); if (o) { const v = m.get(o); m.delete(o); m.set(pi, v); stat.twinMoved = (stat.twinMoved || 0) + 1; continue; } }
      if ((N[c].e && crossParent(c)) || comesFrom(pi, c) || (N[c].e && N[c].say && !own.get(c) && (N[pi].f === N[c].f ? UNSURE.test(N[c].say) : UNSURE.test(N[c].say.slice(0, 40)) && !skel(N[c].say).includes(skel(N[pi].t))))) { descSkipped++; continue; }
      edge(own, c, pi, kind, "d"); descAdded++;
    }
    N[i].ds = null;
  }
  log(`Descendants trees: ${descAdded} edges added, ${descAgree} already there, ${descSkipped} skipped (the child's own entry gives another source)`);
  Object.assign(descStat, { descAdded, descAgree, descSkipped });
  // An entry and the list that puts its older form under a source may mean two words: English big "large" goes back to *bugja- by its own
  // text, the Middle English big in the list of Old Norse bygg "barley" to *bewwą. Then the entry gets an older form of its own.
  { let n = 0; const clash = (a, b) => { let seen = false; for (const [f, x] of a) { if (!/^Proto-(?!Indo-European$)/.test(f)) continue; const y = b.get(f); if (!y) continue; seen = true; if ([...x].some((p) => [...y].some((q) => apart(p, q) <= 0.4))) return false; } return seen; };
    for (let i = 0; i < nEntries; i++) { const x = N[i], m = own.get(i); if (!FOUR_FAM[x.f] || !m || !x.cites || !x.say || !/\b(?:possibly|perhaps|probably|maybe)\b/i.test(x.say.slice(0, 200))) continue;
      const cites = new Map([...x.cites].map(([f, y]) => [f, new Set(y)])); for (const q of x.say.slice(0, 400).matchAll(/(Proto-(?!Indo-European)(?:West Germanic|[A-Z][\w-]+)) (\*[^\s,.;()]+)/g)) { if (!cites.has(q[1])) cites.set(q[1], new Set()); cites.get(q[1]).add(bareId(q[1], nfc(cited(q[2])))); }   // the "perhaps" ones too
      for (const [p, v] of [...m]) { if (N[p].e || v.s || v.k === "part" || v.k === "root") continue; const ups = [...(own.get(p) || new Map()), ...(inf.get(p) || new Map())].map(([q]) => q); if (process.env.TRACE && TRACE.has(x.f + "|" + x.t)) log(`trace ${x.t} ← ${N[p].t}: cites ${[...x.cites].map(([f, y]) => f + " " + [...y].join(",")).join("; ")} / ${ups.map((q) => N[q].f + " " + N[q].t + " " + (N[q].cites ? [...N[q].cites].map(([f, y]) => f + " " + [...y].join(",")).join("; ") : "none")).join(" // ")}`);
        if (ups.some((q) => apart(N[p].t, N[q].t) < 0.4) || !ups.some((q) => N[q].cites && clash(cites, N[q].cites)) || ups.some((q) => N[q].cites && N[q].cites.size && !clash(cites, N[q].cites) && (N[q].say || "").length > 30)) continue;
        const j = N.length; N.push({ f: N[p].f, t: N[p].t, labels: new Map(N[p].labels), forms: new Map(N[p].forms), stop: 1 }); const w = v; m.delete(p); m.set(j, w); n++; if (n <= 40) log(`  own older form: ${x.f} ${x.t} ← ${N[p].t}, not ${N[ups[0]].f} ${N[ups[0]].t}`); } }
    log(`${n} entries whose older form is not the one a list elsewhere means`); }
  // "Derived terms" lists: an entry with no history at all (tagträumen: no etymology section) goes
  // under an entry of its own language that lists it as derived (Tagtraum). Several list it →
  // the one sharing the longest start with it (Tagtraum over träumen), then the first.
  let dvAdded = 0;
  const bare0 = (c) => { const m = own.get(c); return !m || !m.size; };
  const lcp = (a, b) => { a = a.toLowerCase(); b = b.toLowerCase(); let k = 0; while (k < a.length && k < b.length && a[k] === b[k]) k++; return k; };
  const dvBest = new Map();   // child → [parent, score]
  for (let i = 0; i < nEntries; i++) {
    const x = N[i]; if (!x.dv) continue;
    const T = byTitle.get(x.f);
    for (const w0 of x.dv) {
      const cs = T && T.get(nfc(w0)); if (!cs) continue;
      for (const c of cs) {
        if (c === i || c >= nEntries || !N[c].e || !bare0(c)) continue;
        const sc = lcp(N[c].t, x.t), b = dvBest.get(c);
        if (N[c].say && UNSURE.test(N[c].say.slice(0, 40))) continue;   // its own page says nobody knows (putus)
        if (!b || sc > b[1]) dvBest.set(c, [i, sc]);
      }
    }
    x.dv = null;
  }
  for (const [c, [p]] of dvBest) { edge(own, c, p, "der", "v"); dvAdded++; }
  log(`Derived-terms lists: ${dvAdded} history-less entries placed under the entry that lists them`);
  Object.assign(descStat, { dvAdded });
  // {{root}}: only where the root isn't reached already
  let rootKept = 0, rootDropped = 0;
  const up = (i) => own.get(i);
  for (const [c, m] of own) {
    for (const [p, v] of [...m]) {
      if (v.k !== "root") continue;
      // BFS over the other parents
      const seen = new Set([c]); const q = []; for (const [pp, vv] of m) if (pp !== p) q.push(pp);
      let hit = false, steps = 0;
      while (q.length && steps < 400) { const y = q.shift(); steps++; if (y === p) { hit = true; break; } if (seen.has(y)) continue; seen.add(y); const mm = up(y); if (mm) for (const z of mm.keys()) q.push(z); }
      if (hit) { m.delete(p); rootDropped++; } else { v.k = "der"; v.s = "r"; rootKept++; }
    }
  }
  log(`{{root}}: ${rootKept} kept, ${rootDropped} already reached through the entry's own history`);
}

// ---- keep: the four languages and everything they descend from ---------------------------
// words/ keys English proper nouns in lower case (richardson ← Richardson): such an entry stands
// for that headword unless the lower-case page exists too
function aliasHeadwords(headwords) {
  const en = byTitle.get("English") || new Map(); let n = 0;
  for (const [t, is] of en) { if (headwords.has(t)) continue; const lo = t.toLowerCase(); if (lo !== t && headwords.has(lo) && !en.has(lo)) { for (const i of is) N[i].hwk = lo; n++; } }
  return n;
}
const hwName = (x) => x.hwk || x.t;
// a person, place or organisation: only a proper noun, and not a calendar, festival, language or
// scripture word (Monday, January, Christmas, Purim, Romansh, New Testament keep their points)
const NAME_KEEP = /day of the week|\bmonth\b|calendar|festival|feast|holiday|celebrat|\blanguage\b|\bdialect\b|\bbible\b|testament|gospel/i;
const properName = (x) => x.e && x.p && x.p.size === 1 && x.p.has("name") && !NAME_KEEP.test(x.g || (x.gs && x.gs[0]) || "");
function prune(headwords) {
  const keep = new Uint8Array(N.length);
  const q = [];
  let enDropped = 0, namesHeld = 0;
  for (let i = 0; i < N.length; i++) {
    const x = N[i], lc = FOUR_FAM[x.f];
    if (!lc) continue;
    // English: points are the words that have an entry in the app (words/); other English entries
    // stay only as ancestors of something kept
    if (lc === "en" && !headwords.has(hwName(x))) { if (x.e) enDropped++; continue; }
    // names (Toronto, Fiona, CIA) aren't points of their own; they stay only as ancestors (Caesar → Kaiser)
    if (properName(x)) { namesHeld++; continue; }
    keep[i] = 1; q.push(i);
  }
  while (q.length) { const i = q.pop(); const m = own.get(i); if (m) for (const p of m.keys()) if (!keep[p]) { keep[p] = 1; q.push(p); } }
  let enRescued = 0; for (let i = 0; i < N.length; i++) if (keep[i] && N[i].f === "English" && !headwords.has(hwName(N[i])) && N[i].e) enRescued++;
  let namesKept = 0; for (let i = 0; i < N.length; i++) if (keep[i] && properName(N[i]) && FOUR_FAM[N[i].f]) namesKept++;
  log(`names: ${namesHeld} not points of their own, ${namesKept} kept as ancestors`); stat.namesHeld = namesHeld; stat.namesKeptAsAncestors = namesKept;
  return { keep, enDropped: enDropped - enRescued, enRescued };
}

async function main() {
  await load();
  log(`${records} records → ${N.length} entry nodes`);
  const db = new DatabaseSync(path.join(ROOT, "rootwork.sqlite"), { readOnly: true });
  const headwords = new Set(db.prepare("select word from words").all().map((r) => r.word));
  headwordsG = headwords;
  const rank = new Map();
  for (const line of fs.readFileSync(path.join(ROOT, "review", "ranks.tsv"), "utf8").split("\n").slice(1)) { const i = line.lastIndexOf("\t"); if (i > 0) rank.set(line.slice(0, i), Number(line.slice(i + 1))); }
  // inflected headwords (greatest, sent) that have no lemma entry: a point folded under the lemma
  { const en = byTitle.get("English") || new Map(); let n = 0;
    for (let [w, base] of formOf) {
      if (!headwords.has(w) || en.has(w) || w === base) continue;
      base = baseOf(base); const bp = (formSay.get(w) || [[]])[0][0];
      const say = formSay.get(w);
      const i = N.length; N.push({ f: "English", t: w, e: 1, p: new Set(["form"]), labels: new Map([["English", 1]]), lcode: "en", ...(say ? { g: say[0][1][0], sn: say.map((x) => [x[0], x[1]]) } : {}),
        rels: [{ from: null, to: { c: "en", t: base, p: bp }, k: "der", src: "form", inferred: false }] });
      pushTo(byTitle, "English", w, i); pushTo(byNorm, "English", w, i); n++;
    }
    log(`inflected headwords placed under their lemma: ${n}`); stat.formOf = n; }
  build();
  log(`resolution: ${JSON.stringify(stat)}`);
  if (process.env.AMB) { const a = [...ambS].sort((x, y) => y[1] - x[1]); log("top ambiguous: " + a.slice(0, 40).map((x) => x[0] + " " + x[1]).join(" · ")); const byF = new Map(); for (const [k, v] of a) { const f = k.split("|")[0]; byF.set(f, (byF.get(f) || 0) + v); } log("by language: " + JSON.stringify([...byF])); process.exit(0); }
  // stage bridging: a parentless bare form that exists one stage earlier
  const STAGES = { "French": ["Middle French", "Old French"], "Middle French": ["Old French"], "English": ["Middle English", "Old English"],
    "Middle English": ["Old English"], "German": ["Middle High German", "Old High German"], "Middle High German": ["Old High German"],
    "Dutch": ["Middle Dutch", "Old Dutch"], "Middle Dutch": ["Old Dutch"] };
  let bridged = 0;
  for (let i = 0; i < N.length; i++) {
    if (N[i].e || own.has(i)) continue;
    for (const older of STAGES[N[i].f] || []) {
      const c = ((byTitle.get(older) || new Map()).get(N[i].t) || [])[0] ?? (bareKey.get(bareId(older, N[i].t)) || [])[0];
      if (c !== undefined && own.has(c)) { edge(own, i, c, "inh", "s"); bridged++; break; }
    }
  }
  log(`bridged ${bridged} later-stage citations to their earlier stage`);
  log(`English proper nouns matched to lower-case headwords: ${aliasHeadwords(headwords)}`);
  const { keep, enDropped, enRescued } = prune(headwords);
  // keys
  const seenKey = new Set();
  for (let i = 0; i < N.length; i++) {
    if (!keep[i]) continue;
    const x = N[i];
    let k = x.f + "|" + hwName(x);
    if (seenKey.has(k)) k += "#" + (x.n || i);
    while (seenKey.has(k)) k += "'";
    seenKey.add(k); keyOfNode[i] = k;
  }
  // children (kept) for drawn / folding
  const hasKid = new Uint8Array(N.length);
  for (const [c, m] of own) if (keep[c]) for (const p of m.keys()) hasKid[p] = 1;
  const isAff = (t) => /^\*?[-‐]|[-‐]$/.test(t || "");
  const top = (m) => { let b = null, c = -1; if (m) for (const [k, v] of m) if (v > c) { b = k; c = v; } return b; };
  const display = (x) => {
    // a headword carrying notes ("point oblique singular or …") is not a label
    if (x.e) return x.f === "English" ? hwName(x) : x.h && (!/\s/.test(x.h) || /\s/.test(x.t)) ? x.h : x.t;
    let best = x.t, score = -1;
    for (const [f, c] of x.forms || []) {
      if (/\s/.test(f) && !/\s/.test(x.t)) continue;   // a display carrying notes ("general (oblique singular) or …")
      const marks = (f.normalize("NFD").match(/\p{M}/gu) || []).length + (f.startsWith("*") ? 1 : 0); const s = c * 10 + marks; if (s > score) { best = f; score = s; } }
    return best;
  };
  // English descendants per node (detail panel), as before
  const enDesc = new Map();
  for (let i = 0; i < N.length; i++) {
    if (!keep[i] || N[i].f !== "English" || !headwords.has(hwName(N[i]))) continue;
    const seen = new Set([i]); const q = [[i, 0]];
    while (q.length) { const [y, d] = q.shift(); if (d >= 12) continue; const m = own.get(y); if (m) for (const p of m.keys()) if (!seen.has(p) && keep[p]) { seen.add(p); q.push([p, d + 1]); let s = enDesc.get(p); if (!s) enDesc.set(p, (s = [])); s.push(hwName(N[i])); } }
  }
  const ancOf = (i) => { const seen = new Map([[i, 0]]); const q = [i]; while (q.length) { const y = q.shift(); const d = seen.get(y); if (d >= 12) continue; const m = own.get(y); if (m) for (const p of m.keys()) if (keep[p] && !seen.has(p)) { seen.set(p, d + 1); q.push(p); } } seen.delete(i); return seen; };
  const enIdx = new Map(); for (let i = 0; i < N.length; i++) if (keep[i] && N[i].f === "English" && N[i].e && !enIdx.has(hwName(N[i]))) enIdx.set(hwName(N[i]), i);
  const splitPoint = (i, w) => { const j = enIdx.get(w); if (j === undefined) return -1; const A = ancOf(i), B = ancOf(j); let best = -1, bd = 1e9; for (const [k, da] of A) if (B.has(k)) { const s2 = da + B.get(k); if (s2 < bd) { bd = s2; best = k; } } return best; };
  const rankOf = (w) => (rank.has(w) ? rank.get(w) : 9e6 + w.length);
  // write
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  const shards = new Map();
  const shardOf = (key) => { let h = 5381; for (let i = 0; i < key.length; i++) h = ((h << 5) + h + key.charCodeAt(i)) >>> 0; return (h & 255).toString(16).padStart(2, "0"); };
  const per = {}; const bump = (lc, f) => { per[lc] = per[lc] || { points: 0, drawn: 0, entries: 0, folded: 0, quiet: 0, unconnected: 0 }; per[lc][f]++; };
  let written = 0;
  for (let i = 0; i < N.length; i++) {
    if (!keep[i]) continue;
    const x = N[i], key = keyOfNode[i], lc = FOUR_FAM[x.f];
    const rec = { l: x.e ? x.f : top(x.labels) || x.f, t: display(x) };
    if (x.f === "English" && headwords.has(hwName(x))) { rec.hw = 1; if (x.hwk && x.t !== x.hwk) rec.cap = x.t; }   // words/ has it as "america"; it is written America
    if (lc) rec.lc = lc;
    if (x.e) rec.e = 1;
    if (x.g) rec.g = x.g;
    if (x.ipa) rec.ipa = x.ipa;
    if (!rec.hw || (byTitle.get("English").get(x.t) || []).length > 1) { if (x.say) rec.x = x.say; if (x.sn) rec.sn = x.sn; } else if (x.say) rec.st = UNSURE.test(x.say.slice(0, 160)) ? 2 : 1;   // English headwords have theirs in words/, one record a spelling
    const m = own.get(i);
    const ups = m ? [...m].filter(([p]) => keep[p]) : [];
    if (x.line) { const l = x.line.map((p) => keyOfNode[p]).filter(Boolean); if (l.length > 1) rec.line = l; }
    if (ups.length) rec.up = ups.map(([p, v]) => { const kind = v.k === "part" ? (isAff(N[p].t) ? "aff" : "cmp") : v.k; const o = [keyOfNode[p], kind]; if (v.s && v.s !== "d" && v.s !== "f") o.push(1); else if (v.s) o.push(0); if (v.s) o.push(v.s); return o; });
    if (ups.length && ups.every(([p]) => N[p].f === x.f)) rec.fold = ups.filter(([p]) => !isAff(N[p].t)).map(([p]) => keyOfNode[p]);
    let drawn = 1;
    if (!ups.length && !hasKid[i]) { drawn = 0; if (lc) bump(lc, "unconnected"); }
    if (x.qn && x.qn === x.pn) { const rk = rank.get(x.t); if (!(lc === "en" && rk != null && rk <= 25000)) { drawn = 0; rec.q = 1; if (lc) bump(lc, "quiet"); } }
    if (!drawn) rec.dr = 0;
    if (lc) { bump(lc, "points"); if (drawn) bump(lc, "drawn"); if (x.e) bump(lc, "entries"); if (rec.fold) bump(lc, "folded"); }
    else { bump("ancestors", "points"); if (drawn) bump("ancestors", "drawn"); if (x.e) bump("ancestors", "entries"); }
    const d = enDesc.get(i);
    if (d) { const u = [...new Set(d)].filter((w) => w !== rec.t).sort((a, b) => rankOf(a) - rankOf(b)); rec.ne = u.length; rec.en = u.slice(0, 48); }
    if (rec.hw && x.dbl) rec.dbl = [...new Set(x.dbl)].filter((w) => headwords.has(w) && w !== rec.t).map((w) => { const v = splitPoint(i, w); return v >= 0 ? [w, keyOfNode[v]] : [w]; });
    if (rec.hw && x.cog) rec.cog = x.cog.map(([c, t, g]) => (g ? [langName(c), t, g] : [langName(c), t]));
    const s = shardOf(key); let o = shards.get(s); if (!o) shards.set(s, (o = [])); o.push(JSON.stringify(key) + ":" + JSON.stringify(rec));
    written++;
  }
  for (const [s, arr] of shards) fs.writeFileSync(path.join(OUT, s + ".json"), "{\n" + arr.join(",\n") + "\n}\n");
  // the reader's lexicon: every French and German entry, with its map key when it is a point
  // (scripts/build-reader.py reads these; the map and the reader share one set of entries)
  for (const lc of Object.keys(READER)) {
    const fam = FOUR[lc], lines = [];
    for (let i = 0; i < N.length; i++) {
      const x = N[i]; if (!x.e || x.f !== fam) continue;
      const o = { k: keep[i] ? keyOfNode[i] : null, t: x.t, p: [...x.p] };
      if (x.h) o.h = x.h; if (x.n) o.n = x.n; if (x.gs) o.g = x.gs; if (x.gl) o.gl = x.gl; if (x.ipa) o.ipa = x.ipa;
      if (x.tags) o.q = [...x.tags]; if (x.ao) o.ao = x.ao;
      if (properName(x)) o.nm = 1;
      lines.push(JSON.stringify(o));
    }
    fs.writeFileSync(path.join(OUT, "lex-" + lc + ".jsonl"), lines.join("\n") + "\n");
    const fm = {}; for (const [f, ls] of READER[lc].forms) fm[f] = [...ls.keys()];
    // which part of speech each form is of its lemma: will is the verb wollen's, not the adjective's (wollen "woolen")
    const fp = {}; for (const [f, ls] of READER[lc].forms) { const o = {}; for (const [l, p] of ls) o[l] = [...p]; fp[f] = o; }
    fs.writeFileSync(path.join(OUT, "formpos-" + lc + ".json"), JSON.stringify(fp));
    fs.writeFileSync(path.join(OUT, "forms-" + lc + ".json"), JSON.stringify(fm));
    log(`reader lexicon ${lc}: ${lines.length} entries, ${READER[lc].forms.size} inflected forms`);
  }
  const stats = { desc: descStat, fromProse, fromDerive, records, nodes: N.length, written, resolution: stat, bridged, englishEntriesDropped: enDropped, englishEntriesKeptAsAncestors: enRescued, per };
  fs.writeFileSync(path.join(OUT, "stats.json"), JSON.stringify(stats, null, 1));
  log(`wrote ${written} nodes; ${JSON.stringify(per)}`);
}
main();
