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
    if (n === undefined) n = { lit: "Lithuanian", alg: "Algonquian", mun: "Munda", lav: "Latvian", ger: "German", fre: "French", gre: "Greek", bnt: "Bantu", sla: "Slavic", roa: "Romance", gem: "Germanic", cel: "Celtic", itc: "Italic", trk: "Turkic", map: "Austronesian", poz: "Malayo-Polynesian", nah: "Nahuatl", ber: "Berber", ath: "Athabaskan", iro: "Iroquoian", sit: "Sino-Tibetan", inc: "Indo-Aryan", ira: "Iranian", cus: "Cushitic", dra: "Dravidian", fiu: "Finno-Ugric", smi: "Sami", bat: "Baltic" }[c];   // codes of another standard, or of a whole family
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
const latinCitation = (t) => t.replace(/([gd])inem$/, "$1o").replace(/tatem$/, "tas").replace(/([st])ionem$/, "$1io").replace(/ationem$/, "atio")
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
let rankG = new Map();
const formSay = new Map();  // … and what its form-only pages say (children: "plural of child")
const formOf = new Map();   // English inflected form → lemma (FORMS=1 extraction), used only for words/ headwords
const formTags = new Map();   // French and German: "de|verdient" → what it is a form of, and how
const baseOf = (t) => String(t).replace(/\s+(?:in|with|when|as|used)\s.*$/, "");   // works, "plural of work in its countable senses"
function addRecord(r) {
  if (r.fo) {
    const fo = [].concat(r.fo);
    if (r.l === "en") { const w = nfc(r.w); if (!formOf.has(w)) formOf.set(w, nfc(fo[0])); if (!r.g && r.fg) { const o = formSay.get(w) || []; o.push([r.p, r.fg, nfc(fo[0]), r.fn || ""]); formSay.set(w, o); } }
    else if (READER[r.l]) { const m = READER[r.l].forms; const w = nfc(r.w); let x = m.get(w); if (!x) m.set(w, (x = new Map())); for (const f0 of fo) { const f = nfc(f0); let p = x.get(f); if (!p) x.set(f, (p = new Set())); if (r.p) p.add(r.p); }
      for (const [f, tags] of r.ft || []) { let a = formTags.get(r.l + "|" + w); if (!a) formTags.set(r.l + "|" + w, (a = [])); a.push({ of: nfc(f), tags, p: r.p, same: !!r.g, g: r.g }); } }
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
  if (!x.h && r.h && !(/^(?:first|second|third|declension|conjugation|comparative|superlative|plural|singular|indeclinable)$/i.test(r.h) && r.h !== r.w)) x.h = nfc(r.h);
  if (r.x && !x.say) x.say = r.x;                      // for the card: the etymology text and every sense, whole
  if (r.sn) (x.sn || (x.sn = [])).push([r.p, r.sn]);
  if (r.q) { const qs = r.q.filter((t) => QUIET_NOW.has(t)); x.qn = (x.qn || 0) + (qs.length ? 1 : 0); if (READER[r.l]) { x.tags = x.tags || new Set(); for (const t of r.q) x.tags.add(t); } }
  if (READER[r.l] && r.g && !x.gs) x.gs = [];
  if (READER[r.l] && r.g && x.gs.length < 4 && !x.gs.includes(r.g)) x.gs.push(r.g);
  if (READER[r.l] && r.gl) { x.gl = x.gl || []; x.gl.push(r.gl); }   // senses per part of speech, for scripts/definitions.py
  x.pn = (x.pn || 0) + 1;
  // a page's own mark comes first; the source sometimes lists its namesakes' after it (both *sek- carry "cut" and "dry out")
  if (/^Proto-/.test(fam) && (r.id || [])[0]) ownId.set(i, String(r.id[0]).toLowerCase());
  const selfId = ((r.et || []).find((e) => /^(?:etymon|ety)$/.test(e.n) && e.id) || {}).id;
  (selfId && (r.id || []).includes(selfId) ? [selfId, ...r.id.filter((q) => q !== selfId)] : r.id || []).forEach((id, k) => { const q = fam + "|" + title + "|" + id; if (!byId.has(q) || (k === 0 && byIdLater.has(q))) { byId.set(q, i); if (k) byIdLater.add(q); else byIdLater.delete(q); } });
  if (r.ds) x.ds = x.ds ? x.ds.concat(r.ds) : r.ds;
  if (r.dv) x.dv = x.dv ? x.dv.concat(r.dv) : r.dv;
  let gotRel = false;
  if (r.et) {
    const rel = relations(r);
    if (rel.length) { x.rels = x.rels ? x.rels.concat(rel) : rel; gotRel = !rel.every((q) => q.to.shown || q.k === "root"); if (!gotRel && r.x && x.rels === rel) x.prose = r.x.slice(0, 400); }   // sources with no page of their own: the sentence may say more, and is read first
    if (r.l === "en") { const d = doublets(r); if (d.length) x.dbl = (x.dbl || []).concat(d); const c = cognates(r); if (c.length && !x.cog) x.cog = c.slice(0, 12); }
  }
  if (!gotRel && r.x && !x.rels) x.prose = r.x.slice(0, 400);   // where it came from is said first; the rest compares cognates
  // letters stand for what the entry says first: CD is the compact disc, whatever its verb is short for ("Initialism of cross-dress")
  { const caps = r.l === "en" && /^\p{Lu}[\p{Lu}\d&.]+$/u.test(r.w), m = caps && x.pn === 1 && !r.ao && /^(?:Initialism|Abbreviation|Acronym) of (?:the )?([^,;:(“.]+)/.exec(r.g || "");
    if (m) x.ab = x.ao = nfc(m[1].trim()); else if (r.ao && !x.ao && !(caps && x.pn > 1)) x.ao = nfc(r.ao); }
  if (r.mf && !x.mf) x.mf = nfc(r.mf);
  x.lcode = r.l;
}
// ---- prose fallback (etym-parse.js, etym-derive.js) for entries whose templates gave nothing ----
let fromProse = 0, fromDerive = 0;
function proseRelations(i, langNames) {
  const x = N[i], self = langName(x.lcode);
  x.prose = x.prose.replace(/([\p{L}-])\+(?=[\p{L}-])/gu, "$1 + ");   // in+halten
  const o = P.parse(x.t, x.prose);
  // the meaning the sentence gives a word in brackets tells its namesakes apart: "Diminutive of testis (“testicle”)"
  const meant = (t) => { const k = x.prose.indexOf(t), m = k >= 0 && /^[^\s(]*\s*\((?:[^()“]*,\s*)?“([^”]+)”/.exec(x.prose.slice(k + t.length)); return m ? m[1] : undefined; };
  const withG = (ref) => { if (!ref.g) { const g = meant(ref.t); if (g) ref.g = g; } return ref; };
  const rel = [];
  const GRAM = /^(?:plural|singular|feminine|masculine|neuter|genitive|dative|accusative|nominative|ablative|oblique|diminutive|infinitive)\s+/i;
  // the sentence's own words left round the cited one ("the shape *haizēō", 'Erasmos "beloved"'), and what cites no word at all
  const NOTE = /^(?:(?:the\s+)?(?:(?:slang|dialectal?|obsolete|colloquial|regional|archaic|older|earlier|unattested|informal|legal|nautical|military)\s+)?(?:shapes?|roots?|stems?|forms?|words?|terms?|compound|nickname|surname|expression|phrase|acronym|abbreviation|personal name|given name|saints?['’]?\s+name)\s+)+(?=\S)/i, GLOSS = /\s*["“].*$/;
  const said = (t) => String(t).replace(/[;.]?\n[\s\S]*$/, "").replace(NOTE, "").replace(GLOSS, "").replace(GRAM, "").trim();
  const PROSE = /^(?:mythology|legend|folklore|scripture|combining|roots?|stems?|sources?|etymon|origins?|name|past|present|participle|dialects?|compound|suffix|prefix|the|its|their|this|an?|with|by|in|as|via|cognate|verb|noun|adjective|adverb|word|term|phrase|forms?|vernacular|see|above|below|meaning|for|literally|sense|of|and|or|words?|language|unknown|uncertain)(?:$|\s)|^\*?$/i;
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
  if (!dv) {
    const m = /^(?:Derived )?[Ff]rom ([\p{L}\p{M}'’-]+)(?=\s*(?:\([^)]*“|[.,;]|$))/u.exec(x.prose), w = m && nfc(m[1]);
    if (!w || w === x.t || w.length < 3 || PROSE.test(w) || langNames.includes(w) || !(tit.has(w) || (byNorm.get(x.f) || new Map()).has(ruleFor(x.f)(w)) || (x.f === "Latin" && ((byNorm.get("Latin") || new Map()).has(ruleFor("Latin")(latinCitation(w))) || formPages("Latin", w).length))) || skel(w).slice(0, 1) !== skel(x.t).slice(0, 1) && x.f !== "Ancient Greek") return null;
    fromDerive++; return [{ from: null, to: withG({ ln: self, t: w }), k: "der", src: "prose", inferred: false }];
  }
  for (const p of dv.parts) rel.push({ from: null, to: withG({ ln: (p.l && proseLang(p.l)) || self, t: p.t }), k: "part", src: "prose", inferred: false });
  if (dv.parent) rel.push({ from: null, to: withG({ ln: (dv.parent.l && proseLang(dv.parent.l)) || self, t: dv.parent.t }), k: "der", src: "prose", inferred: false });
  if (rel.length) { fromDerive++; return rel; }
  return null;
}
// "Neuter of comprōmissus, past participle of …", "An apocopic form of mayden", "Shortened form of X": the first word of its own language the
// sentence says it is a form of
const FORM_SAYS = /^(?:(?:Probably|Perhaps|Possibly|Originally)\s+)?(?:(?:from|an?|the)\s+)*(?:[\p{L}-]+\s+){0,3}?(?:neuter|feminine|masculine|plural|singular|diminutive|augmentative|participle|gerundive|variant|variation|alteration|corruption|spelling|form|forms|shortening|clipping|abbreviation|contraction|ellipsis|reduction|substantivi[sz]ation|nominali[sz]ation|respelling|deverbal|verbal noun|agent noun|back-?formation)(?:\s+(?:forms?|spelling|plural|singular))?\s+(?:of|from|for)\s+(?:(?:the|an?|earlier|older|obsolete|dialectal|archaic|verb|noun|adjective|adverb|participle|phrase|word|term|name|expression|%L)\s+)*/iu;
const formSays = new Map();
function formRel(i) {
  const x = N[i], self = langName(x.lcode); let re = formSays.get(self); if (!re) formSays.set(self, (re = new RegExp(FORM_SAYS.source.replace("%L", self.replace(/[^\p{L} -]/gu, "") || "the"), "iu")));
  const say = x.say.slice(0, 300).replace(/^[*\s]+/, "").replace(/^First attested[^.“]*\.\s*(?=Deverbal|Back-?formation|Verbal noun)/i, ""), T0 = byTitle.get(x.f), known = (w) => T0.has(w) || (READER[x.lcode] && READER[x.lcode].forms.has(w)), lemma = (w) => (T0.has(w) || !READER[x.lcode] ? w : [...READER[x.lcode].forms.get(w).keys()].find((q) => T0.has(q)) || w);
  // "A contraction of ce and est"; "Ellipsis of ich danke dir": made of those words, the one it is spelled like first
  { const q = /^(?:an?\s+|the\s+)?(?:contraction|univerbation|fusion|blend|ellipsis|clipping|shortening)\s+(?:of|from)\s+(?:the\s+(?:phrase|expression)\s+)?([^.;(,“]+(?:\s*\([^)]*\)\s*(?:and|\+)\s*[^.;(,“]+)?)/iu.exec(say), ws = q ? q[1].replace(/\([^)]*\)/g, " ").split(/\s+(?:and|\+)\s+|\s+/).map((w) => nfc(w.replace(/[“”"]/g, ""))).filter(Boolean) : [];
    // "Ellipsis of charta precāria, … from precarius": what is left is the word itself, so not the word that was dropped but what this one is made from
    if (q && ws.length > 1 && ws.length < 6 && /ellipsis|clipping|shortening/i.test(q[0]) && !/\band\b|\+/.test(q[1]) && ws.some((w) => skel(w) === skel(x.t))) {
      const B0 = byNorm.get(x.f), me = skel(x.t), near = (w) => w !== x.t && skel(w).slice(0, 3) === me.slice(0, 3), page = (w) => (T0.has(w) ? w : B0 && B0.has(ruleFor(x.f)(w)) ? N[B0.get(ruleFor(x.f)(w))[0]].t : null), to = (t, p) => [{ from: null, to: { c: x.lcode, t, ...(p ? { p } : {}) }, k: "der", src: "prose", inferred: false }];
      for (const m of say.slice(q[0].length).matchAll(/\b(?:from|(?:feminine|neuter|masculine|plural|participle|form) of)\s+([\p{L}\p{M}'’-]+)/giu)) { const w = nfc(m[1]); if (near(w) && page(w)) return to(page(w)); }
      for (const p of formPages(x.f, x.t)) { const w = nfc(p.of); if (near(w) && page(w)) return to(page(w)); }
      const lo = x.t.toLowerCase(); if (lo !== x.t && T0.has(lo)) return to(lo);
      for (const p of ["adj", "verb"]) if (!x.p.has(p) && (T0.get(x.t) || []).some((j) => j !== i && N[j].p.has(p))) return to(x.t, p);
      return null; }
    if (ws.length > 1 && ws.length < 6 && !T0.has(ws.join(" "))) { const use = [...new Set(ws.filter(known).map(lemma))].filter((w) => w !== x.t && w.length > 1).sort((a, b) => apart(a, x.t) - apart(b, x.t)); if (use.length) return use.slice(0, 3).map((t) => ({ from: null, to: { c: x.lcode, t }, k: "part", src: "prose", inferred: false })); } }
  // "from use of the noun": the word beside it
  { const q = /\b(?:from|via)\b[^.;]{0,40}?\b(?:use|usage|conversion)\s+of\s+the\s+(noun|verb|adjective|adverb|interjection|proper noun|name|surname|place name)\b/i.exec(say), P0 = q && ({ noun: "noun", verb: "verb", adjective: "adj", adverb: "adv", interjection: "intj" }[q[1].toLowerCase()] || "name"), flip = x.t.charAt(0) === x.t.charAt(0).toLowerCase() ? x.t.charAt(0).toUpperCase() + x.t.slice(1) : x.t.charAt(0).toLowerCase() + x.t.slice(1);
    if (q) for (const t of [x.t, flip]) { const j = (T0.get(t) || []).find((j) => j !== i && N[j].p.has(P0)); if (j !== undefined && !(t === x.t && N[j].p.has([...x.p][0]))) return [{ from: null, to: { c: x.lcode, t, p: P0 }, k: "der", src: "prose", inferred: false }]; } }
  const m = re.exec(say); if (!m) return null;
  const ws = say.slice(m[0].length).split(/[\s]+/).slice(0, 3), T = byTitle.get(x.f), B = byNorm.get(x.f), rule = ruleFor(x.f);
  for (let k = 3; k > 0; k--) { const t = nfc(ws.slice(0, k).join(" ").replace(/[.,;:()“”"]+$/, "")); if (!t || t === x.t || t.length < 3 || /[.,;:(“"]/.test(t) || skel(t)[0] !== skel(x.t)[0] && !(/\baph(?:a?eretic|etic|a?eresis)/i.test(say) && skel(t).endsWith(skel(x.t)))) continue; if (T.has(t) || (B && B.has(rule(t)) && !B.get(rule(t)).includes(i))) return [{ from: null, to: { c: x.lcode, t }, k: "der", src: "prose", inferred: false }];
    const p = k === 1 && formPages(x.f, t).find((p) => T.has(nfc(p.of)) || (B && B.has(rule(nfc(p.of))))); if (p && nfc(p.of) !== x.t) return [{ from: null, to: { c: x.lcode, t: nfc(p.of) }, k: "der", src: "prose", inferred: false }]; }   // comprōmissus has no page of its own but is of comprōmittō
  return null;
}

// ---- resolution ------------------------------------------------------------------------------
const ambS = new Map();
const COMMON = new Set();
const TRACE = new Set((process.env.TRACE || "").split(",").filter(Boolean));   // TRACE="Arabic|قهوة": which entries say where a form comes from
const STOP = new Set(["the", "a", "an", "of", "to", "in", "or", "and", "for", "used", "form", "with", "as", "on", "from", "by", "that", "which", "be", "is"]);
const glossed = (x, w) => [x.g || "", ...(x.sn || []).flatMap((s) => s[1]).flat()].join(" ").toLowerCase().split(/[^\p{L}'’-]+/u).includes(w.toLowerCase());
const words = (s) => String(s).toLowerCase().match(/\p{L}+/gu)?.filter((w) => w.length > 2 && !STOP.has(w)) || [];
const POSW = { adv: /\badverb/i, adj: /\badjective/i, noun: /\bnoun|substantive/i, verb: /\bverb/i, name: /\bnoun|name/i };
const descStat = {};
const stat = { exact: 0, rule: 0, bare: 0, ambiguous: 0, ambiguousAffix: 0, ambiguousWord: 0, byId: 0, byDesc: 0, byPos: 0, byGloss: 0, byAffixGloss: 0, homographs: 0, descAmbiguous: 0, descByParent: 0, byParentLang: 0 };
// A form without a page stands once for each word it spells: Old French deu "due" (from dēbitus) is not deu "god" (from deus).
// next: what the text citing it says it comes from; pi: the entry whose list of descendants it is in
// the namesake meant where its page and the text give the rules nothing to go by (checked by eye)
const NAMESAKE = { "English|fine|fin": ["fyn", /^fine/], "English|lease|*lesen": null, "English|rap|rap": null, "German|wann|wanne": null, "English|ad in|ad": /^Advantage/, "English|ad out|ad": /^Advantage/, "English|*|ad": /advertisement/,
  "English|maria|mare": /dark plain/, "Middle English|dees|de": "dé", "Old French|des|de": "dé", "Old French|contesse|conte": /form of comte/, "Old French|burel|*bure": null, "Middle English|hey|*hē": null, "English|hey|*hē": null, "Middle English|hey|hē": null,
  // *gʰel- on its page is "to call"; glass is of "to shine", geld of "to cut"
  // the dictionary names the word, not which of those so spelled; and a slip of its own (Middle French sud "from Old French nort", which is north)
  "French|outrer|outre": /as well as|beyond/, "French|mater|mat": /checkmate/, "German|Enkelin|Enkel": /grandchild/, "German|oral|os": /mouth/, "French|tendance|tendre": /tighten/, "English|Vermont|ver": "vert", "Middle French|sud|nort": "sud", "Latin|contamino|*tāmen": null, "Latin|contāminō|*tāmen": null,
  "Proto-Germanic|glasą|*gʰel-": "*ǵʰel-", "Proto-Germanic|galdijaną|*gʰel-": null, "Proto-Germanic|galdijaz|*gʰel-": null, "Old Norse|geldr|*gʰel-": null, "Proto-Slavic|želězo|*gʰel-": null };   // null: none of the pages (bure "butter" isn't the cloth)
const setApart = new Map();
const hints = new Map();   // form without a page → Map(entry the texts say it is made from → times said)
const BTR = new Set((process.env.BARET || "").split(","));
function bare(fam, form, label, disp, next, pi, kids, by) {
  const nk = bareId(fam, form);
  if (BTR.has(fam + "|" + form)) log(`bare ${fam} ${form} for ${by || ""} next ${JSON.stringify(next || null)} pi ${pi === undefined ? "" : N[pi].f + " " + N[pi].t} pages ${((byTitle.get(fam) || new Map()).get(form) || []).map((j) => (N[j].h || N[j].t) + " cites " + JSON.stringify([...(N[j].cites || [])].map(([k, v]) => [k, [...v]]))).join(" / ")} @${new Error().stack.split("\n")[2].trim().replace(/.*:(\d+):\d+\)?$/, "$1")}`);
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
// tagged "red" but glossed "a kind of hard oak": the meaning written out is believed over the tag, where only another page has it
function otherwise(ref, cands, c) { if (!ref.g) return false; const W = words(ref.g).filter((w) => !COMMON.has(w)), has = (j) => { const g = new Set(words((N[j].sn || []).flatMap((s) => s[1]).flat().join(" ") || N[j].g || "")); return W.filter((w) => g.has(w)).length; }; return W.length > 0 && !has(c) && cands.some((j) => j !== c && has(j) > 1); }
// lēx and lēgem, vōx and vōcem: one noun by its nominative and by its accusative
const oneNoun = (a, b) => { const acc = /em$/.test(a) ? a : /em$/.test(b) ? b : null, nom = acc === a ? b : a; if (!acc || /em$/.test(nom)) return false; const st = acc.slice(0, -2); return st.length > 1 && (nom === st + "s" || nom === st + "is" || nom === st + "es" || (/[cg]$/.test(st) && nom === st.slice(0, -1) + "x") || (/ic$/.test(st) && nom === st.slice(0, -2) + "ex") || (/[td]$/.test(st) && nom === st.slice(0, -1) + "s") || (/on$/.test(st) && nom === st.slice(0, -1)) || (/in$/.test(st) && nom === st.slice(0, -2) + "o")); };
function resolve(ref, ctx, count) {
  { let k = ctx && ctx.f && NAMESAKE[ctx.f + "|" + ctx.w + "|" + ref.t]; if (k === undefined && ctx && ref.t === "ad" && famOfRef(ref) === "English" && !ref.g) k = NAMESAKE[ctx.f + "|*|ad"]; if (Array.isArray(k)) { ref = { ...ref, t: k[0], d: null }; k = k[1]; } if (typeof k === "string") ref = { ...ref, t: k, d: null }; else if (k === null) { const key = famOfRef(ref) + "|" + nfc(cited(ref.t)); let b = setApart.get(key); if (b === undefined) { b = N.length; N.push({ f: famOfRef(ref), t: nfc(cited(ref.t)), labels: new Map([[famOfRef(ref), 1]]), forms: new Map([[nfc(ref.t), 1]]), apart: 1 }); setApart.set(key, b); } return b; } else if (k) { const j = ((byTitle.get(famOfRef(ref)) || new Map()).get(nfc(cited(ref.t))) || []).find((j) => k.test(N[j].g || "")); if (j !== undefined) return j; } }
  if (ref.at !== undefined) return ref.at;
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
  // named by its capital or without it (Danish News, from English news)
  if (!cands && (fam === "English" || fam === "German") && !/\s/.test(t)) { const T = byTitle.get(fam) || new Map(), o = t === t.toLowerCase() ? t[0].toUpperCase() + t.slice(1) : t.toLowerCase(), c = o !== t && T.get(o) && T.get(o).filter((i) => !(N[i].p && N[i].p.size === 1 && N[i].p.has("name"))); if (c && c.length) { cands = c; how = null; } }
  // the word its text explains it by: Latin meum, "accusative of meus", is the form of meus and not the plant mēum
  const tail = ctx && ctx.say ? (() => { const k = ctx.say.indexOf(cited(ref.d || ref.t)); return k < 0 ? "" : ctx.say.slice(k + String(ref.d || ref.t).length, k + 170); })() : "", tailW = tail ? new Set(tail.split(/[^\p{L}\p{M}*-]+/u).filter((w) => w.length > 2).map(skel)) : null;
  if (cands && tailW && tailW.size) { const fp = formPages(fam, t).find((p) => tailW.has(skel(p.of)) && skel(p.of) !== skel(t)); if (fp && !cands.some((c) => N[c].kin && [...N[c].kin].some((q) => skel(q.slice(q.indexOf("|") + 1)) === skel(fp.of)))) { if (count) stat.formNamed = (stat.formNamed || 0) + 1; return bare(fam, t, fam, ref.d ? nfc(firstSpelling(ref.d)) : null, ((ctx && ctx.next) || []).concat([[fam, bareId(fam, nfc(fp.of))]])); } }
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
    for (const c of cands) { const hit = byId.get(fam + "|" + N[c].t + "|" + ref.id); if (hit === c && !otherwise(ref, cands, c)) { if (count) stat.byId++; return c; } }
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
  // Middle English hey from Old English *hē: not the pronoun he
  if (/^\*/.test(ref.t) && !/^Proto-|^Frankish$|^Vulgar/.test(fam) && ctx && ctx.pos && cands.every((c) => N[c].e && !/^\*/.test(N[c].t) && N[c].p && ![...ctx.pos].some((p) => N[c].p.has(p)))) return bare(fam, nfc(ref.t), fam, nfc(ref.d || ref.t), ctx.next || []);
  // cāssus "from cadō" is not the page cassus "empty": other long marks, and a source that page doesn't name
  if (fam === "Latin" && ctx && ctx.near && ctx.near.length && MARKS.test(mk.normalize("NFD")) && !cands.some((c) => nfc(N[c].h || N[c].t) === mk || (N[c].kin && ctx.near.some((q) => N[c].kin.has(q))))) {
    if (count) stat.otherMarks = (stat.otherMarks || 0) + 1;
    return bare(fam, t, top1(N[cands[0]].labels), mk, ctx.next.concat(ctx.near.map((q) => [fam, q])));
  }
  // a noun isn't from "alas" because it is spelled so
  if (cands.length === 1 && ctx && ctx.next && ctx.next.length && ctx.pos && N[cands[0]].p && N[cands[0]].p.size === 1 && N[cands[0]].p.has("intj") && !ctx.pos.has("intj") && !N[cands[0]].cites) return bare(fam, t, top1(N[cands[0]].labels), ref.d ? nfc(firstSpelling(ref.d)) : null, ctx.next.concat([[fam, "?"]]));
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
      for (const [nf, nt] of ctx.next) { const has = x.cites.get(nf); if (!has) continue; if (has.has(nt) || (nf === "Latin" && [...has].some((h) => latinCitation(h.slice(6)) === nt.slice(6) || latinCitation(nt.slice(6)) === h.slice(6) || oneNoun(h.slice(6), nt.slice(6))))) { hit = 1; continue; } const d = Math.min(...[...has].map((h) => apart(h, nt))); if (d > 0.5) bad = 1; else if (d > 0.34) near = 1; }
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
    if (x.isAlt) v -= ctx && ctx.f === fam && !(ctx.next && ctx.next.length) ? 1 : 3;   // mom, clipped from momma "alternative spelling of mama"
    if (ctx && ctx.pos && x.p && ctx.pos.size > 1 && x.p.has([...ctx.pos][0])) v += 0.5;
    if (x.isAlt && ctx && ctx.f === "English" && ctx.w && (x.g || "").includes("“" + ctx.w + "”") && x.gw && ctx.gw && [...ctx.gw].some((w) => x.gw.has(w) && !COMMON.has(w))) { v += 9.5; hitAny = true; }   // barn, "alternative form of bern (“barn”)"
    if (cands.length > 1 && /\b(?:name|letter) of the letter\b|^(?:the|a) name of the letter/i.test(x.g || "") && !(W && W.has("letter"))) v -= 8;   // dē and ex, not D and X
    if (tailW && tailW.size && x.kin && [...x.kin].some((q) => { const w = skel(q.slice(q.indexOf("|") + 1)); return w.length > 2 && w !== skel(t) && !/^[*]?-|-$/.test(q.slice(q.indexOf("|") + 1)) && tailW.has(w); })) v += 5;   // Latin pēdīculus, "from pēdis"
    // nothing said of its meaning: the citing word's own is a hint (page "a youth attending a person")
    if (!(W && W.size) && ctx && ctx.gw && ctx.gw.size) { const g = x.gw || (x.gw = new Set(words((x.sn || []).flatMap((s) => s[1]).flat().join(" ") || x.g || ""))); let o = 0; for (const w of ctx.gw) if (!COMMON.has(w) && (g.has(w) || (w.length > 5 && x.n !== "form" && /(?:ly|y|en|al|ish|ful)$/.test(w) && g.has(w.replace(/(?:ly|y|en|al|ish|ful)$/, ""))))) o++; v += Math.min(o, 3) * 0.8; if (o) near = 0; }
    // its source only looks something like the one named, and nothing in its meaning agrees: sex is not from "alternative form of
    // sax", due not from deu "god" because debitus and deus have letters in common
    if (near && !hitAny && !(W && W.size && [...W].some((w) => (x.gw || new Set()).has(w) && !COMMON.has(w)))) { bad = 1; if (count) stat.nearOnly = (stat.nearOnly || 0) + 1; }
    if (x.isAlt && !hitAny && ctx && ctx.next && ctx.next.length && ctx.f !== fam && !(x.gw && ctx.gw && [...ctx.gw].some((w) => x.gw.has(w) && !COMMON.has(w)))) bad = 1;   // sewer, "alternative form of suren"
    if (ctx && ctx.f === "English" && ctx.w && ctx.w.length > 1 && fam !== "English" && glossed(x, ctx.w) && !x.isAlt) v += 4;   // glossed with the very word: barn "barn", or "or"
    if (x.isAlt && !hitAny && ctx && ctx.next && pos && x.p && ![...pos].some((p) => x.p.has(p))) bad = 1;   // said (a verb) from seide "alternative form of seed"
    if (pos && x.p) { if (aff) { if ([...pos].some((p) => POSW[p] && POSW[p].test(x.g || ""))) v += 2.5; } else if ([...pos].some((p) => x.p.has(p))) v += 2; }
    if (x.rels || x.cites || x.say) v += 0.4;
    // handmade, unmade, heartfelt end in the participle, not in made "a grub" or felt "cloth"; a word of many senses may well be meant itself (underground)
    if (x.n === "form" && ctx && ctx.f === "English" && ctx.wp && ctx.wp.has("adj") && !/^(?:pre|post|peri|intra|inter|trans|supra|infra|sub|super|over|aqua)/.test(ctx.w || "") && ctx.w && ctx.w !== t && ctx.w.endsWith(t) && !(W && W.size) && /\bpast participle\b/.test(x.g || "") && cands.every((o) => o === c || (N[o].sn || []).reduce((n, s) => n + s[1].length, 0) <= (ctx.wp && ctx.wp.has("adj") ? 8 : 3))) v += 6;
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
const baseAt = (base, bp, mine) => { const c = ((byTitle.get("English") || new Map()).get(base) || []).filter((j) => N[j].p && !N[j].p.has("form") && !(N[j].p.size === 1 && N[j].p.has("name"))), ok = bp && c.some((j) => N[j].p.has(bp)) ? c.filter((j) => N[j].p.has(bp)) : c; if (ok.length < 2) return {};
    const G = (j) => new Set(words((N[j].sn || []).flatMap((s) => s[1]).flat().join(" ") || N[j].g || "").filter((w) => !COMMON.has(w))), me = new Set((mine || []).flatMap((i) => words(N[i].g || "").filter((w) => !COMMON.has(w)))), v = (j) => Math.log2(1 + (N[j].sn || []).reduce((n, s) => n + (!bp || s[0] === bp ? s[1].length : 0), 0)) + 0.5 * Math.min(3, [...G(j)].filter((w) => me.has(w)).length) - (N[j].isAlt ? 1 : 0) - (N[j].ao ? 1 : 0);
    return { at: ok.map((j) => [j, v(j)]).sort((a, b) => b[1] - a[1])[0][0] }; };   // rounded is of round "circular", not round "to whisper"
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

// Does the text say "perhaps" of this very step? What stands between the source named before it (or the start of its sentence) and the source's own
// name. undefined: the text doesn't name it.
const HEDGE = /\b(?:perhaps|possibly|probably|maybe|presumably|likely|apparently|might|may (?:be|have|come|derive|go)|could be|uncertain|unknown|obscure|disputed|unclear|either|traditionally|tentatively|conjectur\w*|speculat\w*|hypothes\w*|theor(?:y|ies)|(?:been|is|was|also) (?:suggested|proposed)|suggest(?:s|ion)?|proposes?|proposed|proposal|believed to|thought to|considered|not (?:entirely )?certain|debated|some (?:scholars|linguists|authors))\b/i;
const AFTER = /^[^.;]{0,160}?\b(?:though|although|but|however)\b[^.;]{0,80}?\b(?:uncertain|disputed|unclear|doubtful|unlikely|problematic|questioned|rejected)\b/i;
const TRACEV = new Set((process.env.HQV || "").split(",")), TRACEH = new Set((process.env.HQT || "").split(","));
function hedged(x, r) {
  const t = cited(r.to.d || r.to.t), s = x.say0 || (x.say0 = x.say.slice(0, 700).replace(/“[^”]*”/g, (q) => " ".repeat(q.length))); const prev = r.from && cited(r.from.d || r.from.t);
  // whole words only ("mod" isn't in "mode"), and the first time it stands after the form it is said to be the source of
  const whole = (w, at) => { for (let j = s.indexOf(w, at); j >= 0; j = s.indexOf(w, j + 1)) if (!/[\p{L}\p{M}]/u.test(s[j - 1] || " ") && !/[\p{L}\p{M}]/u.test(s[j + w.length] || " ")) return j; return -1; };
  const p0 = prev ? whole(prev, 0) : -1, seek = (w) => { const j = p0 >= 0 ? whole(w, p0 + prev.length) : -1; return j >= 0 ? j : whole(w, 0); };
  let k = seek(t); if (k < 0 && r.to.d) k = seek(cited(r.to.t)); if (k < 0) k = s.indexOf(t); if (k < 0) return undefined;
  let from = Math.max(s.lastIndexOf(". ", k), s.lastIndexOf("; ", k), s.lastIndexOf("). ", k)) + 1; const p = prev ? s.lastIndexOf(prev, k - 1) : -1; if (p >= 0) from = Math.max(from, p + prev.length);
  // "Of uncertain origin; from X", "of uncertain origin, perhaps from X": the doubt just before it is about it
  const first = s.split(/[.;](?:\s|$)/)[0];
  if (process.env.HQT && TRACEH.has(x.f + "|" + x.t)) log(`hedge ${x.t}: ${prev} > ${t} at ${k} from ${from} "${s.slice(from, k)}"`);
  return HEDGE.test(s.slice(from, k).replace(/\([^()]*\)/g, " ")) || AFTER.test(s.slice(k + t.length)) || (r.from === null && from > 0 && (from < 90 && UNSURE.test(s.slice(0, from)) || first.length < 140 && k > first.length && UNSURE.test(first)));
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
  for (let i = 0; i < nEntries; i++) if (N[i].prose) { let r = proseRelations(i, langNames); if (r && r.some((q) => langNames.includes(q.to.t))) { r = r.filter((q) => !langNames.includes(q.to.t) && !(q.from && langNames.includes(q.from.t))); if (!r.length) r = null; } if (r) N[i].rels = r; N[i].prose = null; }
  { let n = 0, d = 0, sup = 0, wrong = 0, unk = 0;
    for (let i = 0; i < nEntries; i++) { const x = N[i]; if (!x.say) continue;
      if (!x.rels) { const r = formRel(i); if (r) { x.rels = r; n++; } continue; }
      // the root given for a word nobody can explain is a guess (OK)
      if (x.rels.every((r) => r.k === "root" && !skel(x.say).includes(skel(r.to.t))) && x.f === "English" && UNSURE.test(x.say.slice(0, 60))) { x.rels = null; unk++; continue; }
      // parts of another word the text brings in (lunch: "lunching, equivalent to lunch + -ing")
      if (x.f === "English") { const e = x.rels.filter((r) => r.k === "part" && r.from === null && /^-(?:ing|ness|ment|ful|less|ish|ism|ist)$/.test(r.to.t)); if (e.length && new Set(e.map((r) => r.to.t)).size === 1 && !x.t.endsWith(e[0].to.t.slice(e[0].to.t === "-ism" || e[0].to.t === "-ist" ? 2 : -2))) { x.rels = x.rels.filter((r) => !(r.k === "part" && r.from === null)); wrong++; if (!x.rels.length) x.rels = null; continue; } }
      // "From en- + gage, guage (“pledge”) + -ier", where only the endings are marked up: the word between them is what it is made of
      const own0 = x.rels.filter((r) => r.from === null); if (own0.length && own0.every((r) => /^\*?-|-$/.test(r.to.t)) && !/^\*?-|-$/.test(x.t)) {
        const s0 = x.say.split(/\.\s/)[0].replace(/\([^()]*\)/g, " ").replace(/“[^”]*”/g, " "), c = own0[0].to.c || x.lcode, f = famOf(c), T = byTitle.get(f) || new Map(), B = byNorm.get(f) || new Map();
        if (/\s\+\s/.test(s0)) for (const q of s0.split(/\s\+\s/)) { const ws = q.trim().split(/,|\bor\b/)[0].trim().split(/\s+/), t = nfc((own0[0].to.t.endsWith("-") || q !== s0.split(/\s\+\s/)[0] ? ws[0] : ws[ws.length - 1]).replace(/[.,;:]+$/, "")); if (t.length < 2 || /^-|-$|^(?:sur|place|nick)?names?$|^(?:suffix|prefix|word|root|stem|clipping|shortening|abbreviation|diminutive|blend|initialism|acronym|reduplication|alteration|corruption|back-formation)$/i.test(t) || t === x.t || !(T.has(t) || B.has(ruleFor(f)(t)))) continue; x.rels.push({ from: null, to: { c, t }, k: "part", src: "prose", inferred: false }); sup++; break; } }
    }
    log(`"form of" sentences read: ${n}; words between endings: ${sup}; parts of another word: ${wrong}; roots of the unexplained: ${unk}`); }
  // an alternative spelling with no history of its own takes its main spelling's (christian → Christian)
  // (the structured link, else a gloss that says so: "Alternative letter-case form of Buddha."; the
  // target must be a page of the same language; "India from the NATO/ICAO Phonetic Alphabet" → India)
  let alt = 0;
  const ALT = /^(?:(?:alternative|medieval|contracted|apocopic|syncopic|early|later|older|northern|southern|uncommon|obsolete|archaic|dated|rare|nonstandard|informal|eye dialect|less common|standard|(?:pre|post)-\d{4}|reformed|unreformed|Swiss(?: Standard German)?|Switzerland and Liechtenstein standard)\s+)?(?:letter-case\s+|spelling\s+|typographic(?:al)?\s+|capitali[sz]ation\s+)?(?:form|spelling|variant)\s+of\s+(.+?)\.?$/i;
  const target = (s0) => String(s0).replace(/\s*\(.*$/, "").replace(/\s+from\s+the\s+.*$/, "").replace(/[.;:,]+$/, "").trim();
  for (let i = 0; i < nEntries; i++) {
    const x = N[i]; if (x.rels) continue;
    let t = x.ao ? target(x.ao) : null;
    if (!t && x.g) { const m = x.g.match(ALT); if (m) t = target(m[1]); }
    if (!t || t === x.t) continue;
    if (!(byTitle.get(x.f) || new Map()).has(t)) { const c = (byNorm.get(x.f) || new Map()).get(ruleFor(x.f)(nfc(t))), j = c && c.find((j) => j !== i && N[j].t !== x.t); if (j === undefined) continue; t = N[j].t; }   // iūstus is on the page iustus
    const q = /\(“([^”]+)”\)/.exec(x.g || ""), is = byTitle.get(x.f).get(t), gw = q ? new Set(words(q[1])) : null;
    // countee, "alternative form of counte (“county”)": which of the words so spelled
    const pick = gw && is.length > 1 ? is.map((j) => [j, words([N[j].g || "", ...(N[j].sn || []).flatMap((s) => s[1]).flat()].join(" ")).filter((w) => gw.has(w)).length]).sort((a, b) => b[1] - a[1])[0] : null;
    x.rels = [{ from: null, to: { c: x.lcode, t, ...(pick && pick[1] ? { at: pick[0], g: q[1] } : {}) }, k: "der", src: "alt", inferred: false, alt: 1 }]; alt++;
  }
  log(`alternative spellings placed under their main spelling: ${alt}`); stat.altOf = alt;
  // a phrase with nothing said of it is made of its words, the last one first (electronic mail)
  let phr = 0;
  { const T = byTitle.get("English"); for (let i = 0; i < nEntries; i++) { const x = N[i]; if (x.f !== "English" || x.rels || (x.say && !/^Literally\b/.test(x.say)) || !/^\S+ \S+$/.test(x.t)) continue; const ws = x.t.split(" "); if (!ws.every((w) => T.has(w))) continue; x.rels = ws.reverse().map((w) => ({ from: null, to: { c: "en", t: w }, k: "part", src: "words", inferred: false })); phr++; }
    // French and German ones too, leaving out the little words between (coup de main); French says the main word first
    const LITTLE = /^(?:le|la|les|l'|un|une|des|de|du|d'|à|a|au|aux|en|et|ou|der|die|das|den|dem|des|ein|eine|einen|einem|einer|und|oder|zu|zum|zur|in|im|am|an|auf|von|vom|mit|für|se|sich|s'|y|ne|pas)$/i;
    for (const [f, c] of [["French", "fr"], ["German", "de"]]) { const T = byTitle.get(f); for (let i = 0; i < nEntries; i++) { const x = N[i]; if (x.f !== f || x.rels || (x.say && !/^Literally\b/.test(x.say)) || !/^\S+(?: \S+){1,4}$/.test(x.t)) continue; const ws = x.t.replace(/([ld]')/gi, "$1 ").split(/\s+/).filter((w) => !LITTLE.test(w)); if (!ws.length || ws.length > 3 || !ws.every((w) => T.has(w) || READER[c].forms.has(w))) continue; const use = ws.map((w) => { const fm = !T.has(w) && READER[c].forms.get(w); return fm ? [...fm.keys()][0] : w; }).filter((w) => T.has(w)); if (!use.length) continue; if (f === "German") use.reverse(); x.rels = use.map((w) => ({ from: null, to: { c, t: w }, k: "part", src: "words", inferred: false })); phr++; } } }
  // travaux "roadwork", verdient "deserved", schlimmer: a page with a meaning and no history, spelled like a form of another word
  // Only a form that can become a word of its own counts: a participle, a comparative, a feminine, an infinitive used as a noun (das Kriechen), a plural whose
  // own page gives the meaning; not a word that merely looks like some person or case of another (la muse, il muse; der Rums, des Rums)
  { let n = 0, not = 0; const G = (i) => new Set(words((N[i].sn || []).flatMap((s) => s[1]).flat().join(" ") || N[i].g || "").filter((w) => !COMMON.has(w)));
    for (let i = 0; i < nEntries; i++) { const x = N[i]; if ((x.f !== "French" && x.f !== "German") || x.rels || x.say || x.ao || x.mf || x.p.has("name")) continue;
      const T = byTitle.get(x.f), has = (w) => w && w !== x.t && T.has(w), put = (of, p) => { x.rels = [{ from: null, to: { c: x.lcode, t: of, ...(p ? { p } : {}) }, k: "der", src: "form", inferred: false }]; n++; };
      const named = /\b(?:gerund|feminine|participle|plural|diminutive|spelling|form|variant|nominali[sz]ation) of ([\p{L}\p{M}'’-]+)/u.exec(x.g || ""); if (named && has(nfc(named[1]))) { put(nfc(named[1])); continue; }
      const up = x.t.charAt(0).toUpperCase() + x.t.slice(1), lo = x.t.charAt(0).toLowerCase() + x.t.slice(1);
      if (x.f === "French" && up !== x.t && T.has(up) && (x.g || "").split(/[^\p{L}]+/u).includes(up)) { put(up); continue; }   // bordeaux, "Bordeaux (wine)"
      if (x.f === "German" && lo !== x.t && x.p.has("noun") && /(?:[^aeiou]n|en)$/.test(x.t) && (T.get(lo) || []).some((j) => N[j].p.has("verb"))) { put(lo, "verb"); continue; }
      const fm = (formTags.get(x.lcode + "|" + x.t) || []).filter((q) => has(q.of)); if (!fm.length) continue; const mine = G(i);
      const fits = (q) => { if (q.same) return N[i].g === q.g || (x.gs || []).includes(q.g); const adj = x.p.has("adj") || x.p.has("adv"); if (/\bparticiple\b/.test(q.tags) || /\binfinitive\b/.test(q.tags)) return true; if (/\b(?:comparative|superlative)\b/.test(q.tags) && adj) return true;
        const g = new Set(T.get(q.of).flatMap((j) => [...G(j)])), alike = [...mine].some((w) => g.has(w)); if (/\bfeminine\b/.test(q.tags) && !/\bplural\b/.test(q.tags)) return true; return alike; };
      const q = fm.find(fits); if (q) put(q.of); else not++; }
    log(`French and German words placed under the word they are a form of: ${n}; only spelled like a form: ${not}`); }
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
    if (say && is.every((i) => !N[i].rels || (N[i].rels.every((q) => q.src === "alt") && (N[i].sn || []).reduce((n, s) => n + s[1].length, 0) < 2 && (rankG.get(String(N[i].rels[0].to.t).toLowerCase()) || 1e9) > (rankG.get(base) || 1e9)))) for (const i of is) if (N[i].rels) { N[i].rels = null; N[i].ao = null; }   // washed, once "ellipsis of washed up", is the past of wash
    if (is.some((i) => N[i].p.has("form"))) continue;
    if (!is.some((i) => N[i].rels)) { N[is[0]].rels = [{ from: null, to: { c: "en", t: base, p: bp, ...baseAt(base, bp, is) }, k: "der", src: "form", inferred: false }]; fo++; continue; }
    if (!say || is.some((i) => N[i].rels && N[i].rels.some((r) => r.from === null && nfc(cited(r.to.t)) === base && famOfRef(r.to) === "English"))) continue;
    // the form and one of those words are one etymology on the page (said, "simple past of say" and "aforementioned"): that point is
    // the form's too, and what it is a form of is part of what it is built on
    const twin = is.find((i) => (N[i].n || "") === say[0][3] && N[i].rels);
    if (twin !== undefined) { N[twin].rels.push({ from: null, to: { c: "en", t: base, p: bp, ...baseAt(base, bp, [twin]) }, k: "part", src: "form", inferred: false }); foTwin++; continue; }
    const i = N.length; N.push({ f: "English", t: w, n: "form", e: 1, p: new Set(["form"]), labels: new Map([["English", 1]]), lcode: "en", g: say[0][1][0], sn: say.map((x) => [x[0], x[1]]),
      rels: [{ from: null, to: { c: "en", t: base, p: bp, ...baseAt(base, bp) }, k: "der", src: "form", inferred: false }] });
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
  // "from Latin efficientem, nominative efficiēns"; "neuter of memorandus"; "Old French debat, deverbal of debatre"; "retrover, itself from re- + trover":
  // what the text says next of a form that has no page. Kept for the forms about which nothing better turns up.
  const HREL = "(?:(?:an?|the)\\s+)?(?:(?:present|past|perfect|future|active|passive|accusative|dative|genitive|oblique|nominative|feminine|neuter|masculine|singular|plural)\\s+)*(?:nominative|participle of|deverbal of|deverbal from|feminine of|neuter of|masculine of|plural of|singular of|accusative of|genitive of|ablative of|dative of|form of|stem of|variant of|diminutive of|frequentative of|gerundive of|supine of|infinitive of|from)";
  const HINT = new RegExp("^[^\\s,;.()]*\\s*(?:\\([^()]*\\)\\s*)?,?\\s*(?:itself\\s+|which is\\s+|the\\s+)?" + HREL + "\\s+((?:[A-Z][\\p{L}-]+\\s+){0,3})([\\p{L}\\p{M}*'’-]+)((?:\\s*\\([^()]*\\))?\\s*\\+\\s*([\\p{L}\\p{M}*'’-]+))?", "u");
  function hint(p, say, to) {
    const t = cited(to.d || to.t), k = say.indexOf(t); if (k < 0) return;
    let rest = say.slice(k + t.length, k + t.length + 320), j, m;
    for (let n = 0; n < 3 && j === undefined; n++) {
      m = HINT.exec(rest); if (!m || /\b(?:perhaps|possibly|probably)\b/i.test(m[0])) return; rest = rest.slice(m[0].length);
      const ln = m[1].trim(), f = ln ? (langNames.includes(ln) ? FAMILY(langId(ln)) : null) : N[p].f; if (!f) continue;
      let w = nfc(m[2]); if (/[-‐]$/.test(w)) { if (!m[4]) return; w = nfc(m[4]); }
      if (/^\*?[-‐]/.test(w) || w.length < 3 || skel(w) === skel(N[p].t)) return;
      const page = (g, q) => (byTitle.get(g) && byTitle.get(g).get(q)) || (byNorm.get(g) && byNorm.get(g).get(ruleFor(g)(q))), c = page(f, w) || formPages(f, w).map((q) => page(f, nfc(q.of))).find(Boolean) || (f === "Middle French" ? page("Old French", w) : f === "Middle English" ? page("Old English", w) : undefined); if (!c) continue;
      j = c.find((q) => N[q].p && !N[q].p.has("name") && !N[q].isAlt) ?? c[0];
    }
    if (j === undefined) return;
    let h = hints.get(p); if (!h) hints.set(p, (h = new Map()));
    const v = h.get(j) || { n: 0, k: m[4] ? "cmp" : "der" }; v.n++; h.set(j, v);
  }
  // pass 1: entries' own relations
  for (let i = 0; i < N.length; i++) {
    const x = N[i]; if (!x.rels || !x.e) continue;
    const ctx = { f: x.f, w: x.t, pos: x.p, gw: new Set(words(((x.sn || []).flatMap((s) => s[1]).flat().slice(0, 4).join(" ") || x.g || "") + (x.f === "English" ? " " + x.t : ""))) };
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
    const R = (ref, part) => { const k = (ref.c || ref.ln) + "|" + ref.t + "|" + (ref.id || ""); let j = refIdx.get(k); if (j === undefined) { const f = famOfRef(ref); refIdx.set(k, (j = resolve(ref, { ...ctx, say: x.say, wp: x.p, pos: (part || (famOfRef(ref) === x.f && ref.t !== x.t)) && !/^\*?-|-$/.test(ref.t) ? undefined : ctx.pos,   // a noun made from a verb (mandātum, from mandō)
      next: (after.get(ref) || []).map(normRef).filter((q) => q[0] !== f), near: x.rels.filter((r) => r.from === ref).map((r) => normRef(r.to)).filter((q) => q[0] === f && !/^[^|]*\|\*?-/.test(q[1])).map((q) => q[1]) }, true))); } return j; };
    // "From Middle English fede, from the verb (see above)": the verb beside it is its source; a Middle English page so spelled may be another word (fede "feud")
    if (x.f === "English" && x.say) { const m = /^(?:Inherited )?[Ff]rom Middle English (?:(?!\bfrom\b)[^.;]){0,60}?,? from the (verb|noun|adjective)\b(?= \(see|[.;,]|$)/.exec(x.say), p = m && { verb: "verb", noun: "noun", adjective: "adj" }[m[1]];
      const sib = p && !(x.p && x.p.has(p)) && (byTitle.get("English").get(x.t) || []).find((j) => j !== i && N[j].p && N[j].p.has(p)); if (sib !== undefined && sib !== null && sib !== false) { edge(own, i, sib, "der", ""); x.rels = null; stat.fromBeside = (stat.fromBeside || 0) + 1; continue; } }
    const proposed = (r) => { const at = x.say ? x.say.indexOf(cited(r.to.t)) : -1; if (at <= 0) return false; const b = Math.max(x.say.lastIndexOf(". ", at), x.say.lastIndexOf("; ", at)), en = x.say.indexOf(". ", at); return (b > 0 || x.f === "Proto-Indo-European") && (/\b(?:propos|suggest|claim|argue|(?:one|another|a|some) theor|hypothes|alternativel|another (?:theory|possibility)|less likely|speculat|ha(?:s|ve) (?:also |often |been |sometimes )*(?:compared|linked|connected|related)|some (?:scholars|authors|linguists))/i.test(x.say.slice(Math.max(b, 0), at)) || /\b(?:led to|gave rise to|basis of) (?:proposals|suggestions|speculation|the (?:theory|hypothesis))/i.test(x.say.slice(at, en < 0 ? undefined : en))); };
    // "Of unclear origin. … has been connected by Walde with *kʷel-": nobody knows, whoever has guessed
    const nobody = !!x.say && UNSURE.test(x.say.split(/[.;](?:\s|$)/)[0].slice(0, 90));
    const line = []; let unbroken = 0, broken = false, prev = null;   // the steps its text takes back, nearest first: build-map-index.js uses them where a line stops short, as far as each is said to come from the last
    for (const r of x.rels) {
      const p = R(r.to, r.k === "part"); if (r.k !== "part" && r.k !== "root" && p !== i && !line.includes(p)) { const f = r.from === null ? null : R(r.from); if (line.length && !(f === prev || (f !== null && line.includes(f)))) broken = true; line.push(p); if (!broken) unbroken = line.length; } if (r.k !== "part" && r.k !== "root") prev = r.from === null ? null : R(r.from);
      // named only as somebody's proposal, or after "alternatively", beside a source the text gives outright: not where it comes from
      if (r.from === null && r.k !== "part" && r.k !== "root" && x.say && proposed(r) && (nobody || (x.f === "Proto-Indo-European" && famOfRef(r.to) !== x.f) || x.rels.some((q) => q !== r && q.from === null && q.k !== "root" && q.to.t !== r.to.t && !/^\*?-/.test(q.to.t) && (!proposed(q) || x.rels.indexOf(q) < x.rels.indexOf(r))))) { stat.proposal = (stat.proposal || 0) + 1; continue; }
      // "Hamp has suggested derivation from *péḱu + *-ō … this theory is unlikely"; "similar to Proto-Semitic *šabʕ-, from which it may be a borrowing"
      if (r.from === null && r.k === "part" && x.f === "Proto-Indo-European" && x.say && (famOfRef(r.to) !== x.f ? /\bmay be a (?:borrowing|loan)|\bsimilar to\b/i.test(x.say) : proposed(r) && /\bunlikely\b|\bdoubtful\b|\brejected\b/i.test(x.say))) { stat.proposal = (stat.proposal || 0) + 1; continue; }
      if (!N[p].e && r.k !== "part" && r.k !== "root" && x.say) hint(p, x.say, r.to);
      if (!N[p].e && x.say && (!N[p].toldOf || N[p].toldOf.length < 12)) { const w = cited(String(r.to.d || r.to.t)), a = x.say.indexOf(w), m = a < 0 ? null : /^[^.;]{0,60}?\b(?:participle|supine|form|infinitive|plural|accusative|singular)\b of ([^\s,.;()“]+)/.exec(x.say.slice(a + w.length)); if (m) (N[p].toldOf = N[p].toldOf || []).push(new Set([skel(nfc(m[1]))])); }
      // "perhaps related to *(s)teg-" names kin, not a source
      if (r.k === "root" && x.say) { const at = x.say.indexOf(cited(String(r.to.t).replace(/^(\*?\S+)\s+\([^()]+\)$/, "$1"))), from = Math.max(x.say.lastIndexOf(". ", at), x.say.lastIndexOf("; ", at), 0); if (at > 0 && /\b(?:perhaps|possibly|may be|might be|probably|maybe)\s+(?:\w+ly\s+)?(?:related|connected|cognate|akin|linked)\b/i.test(x.say.slice(from, at))) { stat.kinRoot = (stat.kinRoot || 0) + 1; continue; }
        // a root only tagged, never named, in a text that says the origin is unknown
        if (at < 0 && /\b(?:of|is) (?:an? )?(?:uncertain|unknown|obscure|disputed)(?: or \w+)? (?:origin|etymology)|\b(?:origin|etymology) (?:is )?(?:uncertain|unknown|obscure)/i.test(x.say.slice(0, 700))) { stat.tagRoot = (stat.tagRoot || 0) + 1; if (process.env.TAGR) log("tagroot " + x.f + "|" + x.t + " " + r.to.t); continue; } }
      if ((r.to.g || r.to.id) && !/^\*?-|-$/.test(N[p].t.replace(/^\*/, "").replace(/-$/, N[p].f === "Proto-Indo-European" ? "" : "-")) && ((byTitle.get(N[p].f) || new Map()).get(N[p].t) || []).length > 1) (x.told = x.told || new Set()).add(p);   // which of the words so spelled it means
      const doubt = x.say ? hedged(x, r) : undefined; if (doubt !== undefined && r.from === null) x.hq = 1; if (doubt && r.k !== "part" && r.k !== "root") (x.lineQ = x.lineQ || new Set()).add(p);
      if (r.from === null) { edge(own, i, p, r.k, r.k === "root" ? "r" : r.alt ? "a" : r.k === "part" && r.src === "form" ? "f" : ""); if (doubt && own.get(i) && own.get(i).get(p)) own.get(i).get(p).q = 1; }
      else { const c = R(r.from); if (c === p) continue; if (r.k !== "root" && !(r.k === "part" && isAffix(p))) { x.nx = x.nx || new Map(); if (!x.nx.has(c)) x.nx.set(c, p); } edge(inf, c, p, r.k, ""); if (N[c].e && r.k !== "root" && r.k !== "part") (N[c].said = N[c].said || new Map()).set(p, { k: r.k, s: "" }); const v = inf.get(c).get(p); if (v.last !== i) { v.votes = (v.votes || 0) + 1; v.last = i; if (doubt) v.hq = (v.hq || 0) + 1; else if (doubt === undefined) v.nm = (v.nm || 0) + 1; } if (!properName(x)) v.word = 1; if (TRACE.has(N[c].f + "|" + N[c].t)) log(`trace ${N[c].t} ← ${N[p].f} ${N[p].t} (${r.k}) says ${x.f} ${x.t}`); }
    }
    if (line.length && !N[line[line.length - 1]].e && x.say && UNSURE.test(x.say.slice(0, 260))) N[line[line.length - 1]].stop = 1;   // as far as it can be followed
    x.rels = null; if (line.length) { x.line = line.slice(0, 12); x.whole = Math.min(12, unbroken); }
  }
  log(`entries' own relations: ${own.size} children; inferred chains for ${inf.size}`);
  // a form with no entry whose page says which word it is a form of comes from that word
  let formLed = 0;
  for (let i = nEntries; i < N.length; i++) {
    const x = N[i]; if (x.e || own.has(i) || [...x.forms.keys()].every((f) => f[0] === "*")) continue;
    // cited forms are nominatives, accusatives, participles and infinitives; and a form of another stem (ἰδεῖν of ὁράω, lātus of ferō) has a source of its own
    const all = formPages(x.f, x.t).filter((p) => (/\bnominative\b/.test(p.g) || !/\b(?:dative|ablative|genitive|vocative|locative|instrumental)\b/.test(p.g)) && !/\b(?:first|second|third)-person\b/.test(p.g) && (skel(p.of)[0] === skel(x.t)[0] || !inf.has(i))); if (!all.length) continue;
    const marked = [...x.forms.keys(), x.t].filter((f) => MARKS.test(f.normalize("NFD"))).map(nfc), ps = marked.length && all.some((p) => marked.includes(nfc(p.h || p.w))) ? all.filter((p) => marked.includes(nfc(p.h || p.w))) : all;
    const T = byTitle.get(x.f) || new Map(), B = byNorm.get(x.f) || new Map(), rule = ruleFor(x.f), opts = new Map();
    for (const p of ps) for (const j of T.get(nfc(p.of)) || B.get(rule(nfc(p.of))) || []) {
      // the lemma's own sources must not be another word's than those the citing texts go on to name
      let v = 0; if (x.next && N[j].cites) for (const [f, a] of x.next) { const has = N[j].cites.get(f); if (!has) continue; const d = Math.min(...[...a].flatMap((q) => [...has].map((h) => apart(h, q)))); v += d <= 0.4 ? 3 : -3; }
      if (x.next) for (const a of x.next.get(x.f) || []) v += apart(a, N[j].t) <= 0.2 ? 4 : 0;
      if (N[j].h && p.of !== N[j].t && nfc(N[j].h) === nfc(p.of)) v += 1.5;   // dēcīdere is of dēcīdō, not dēcidō
      if (x.toldOf) v += Math.min(5, 2.5 * x.toldOf.filter((s) => s.has(skel(p.of))).length);   // concrētus, "past participle of concrēscō"
      if (N[j].p && N[j].p.has("verb")) v += 0.5; if (N[j].rels || N[j].cites || own.has(j)) v += 0.4; if (N[j].isAlt) v -= 1;
      if (!(v <= opts.get(j))) opts.set(j, v);
    }
    const [best] = [...opts].sort((a, b) => b[1] - a[1]); if (!best || best[1] < (x.next && x.f !== "Latin" ? 3 : -1)) continue;
    if (bareKey.get(bareId(x.f, x.t)).length > 1 && best[1] < (opts.size > 1 ? 3 : 0) && x.next) continue;   // several words so spelled: only the one whose sources agree
    edge(own, i, best[0], "der", ""); formLed++;
  }
  log(`forms without an entry placed under the word they are a form of: ${formLed}`); stat.formLed = formLed;
  // an ancestor's own entry outranks a chain inferred from a descendant's entry
  // Middle French tousjours is only another spelling of tousiours: what texts say it comes from is where tousiours comes from
  { let n = 0; for (const [c, m] of [...inf]) { const o = own.get(c); if (!o || o.size !== 1) continue; const [[main, e]] = o; if (e.s !== "a" || N[main].f !== N[c].f || own.has(main) || inf.has(main) || [...m.keys()].includes(main)) continue; inf.set(main, m); n++; } log(`main spellings given the source texts name for another spelling: ${n}`); }
  // French peut, "obsolete spelling of put: third-person singular past historic of pouvoir"
  { let n = 0; for (let i = 0; i < N.length; i++) { const x = N[i]; if (!x.e || own.has(i) || inf.has(i)) continue; const q = /\b(?:spelling|form) of [^:]+: .*\b(?:singular|plural|participle|infinitive|tense|historic)\b.* of (\S+)$/.exec(x.g || ""); if (!q) continue; const j = ((byTitle.get(x.f) || new Map()).get(nfc(q[1])) || []).find((k) => N[k].p && N[k].p.has("verb")); if (j === undefined || j === i) continue; edge(own, i, j, "inh", "f"); n++; } log(`forms of a verb told only by their gloss: ${n}`); }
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
    // surnames and given names have histories of their own (Morphew, from *malos and fāōr): they don't speak for a word, or for a form other words name
    if ([...m.values()].some((v) => v.word) || (!N[c].e && /^\*?\p{Ll}/u.test(N[c].t))) for (const [p, v] of m) if (!v.word) m.delete(p);
    if (!m.size) continue;
    if (hasOwnHistory(c)) { infDropped += m.size; continue; }
    // several descendants route different chains through one form that has no entry of its own
    // (Old French suer "sister" / suer "to sweat"): per source language, keep the source most of
    // them name; parts are kept as they are
    const best = new Map();
    for (const [p, v] of m) if (v.k !== "part") { const f = N[p].f; best.set(f, Math.max(best.get(f) || 0, v.votes || 1)); }
    for (const [p, v] of m) {
      if (v.k !== "part" && (v.votes || 1) < best.get(N[p].f)) { infOutvoted++; continue; }
      edge(own, c, p, v.k, "i"); infKept++; if (v.hq && v.hq * 2 >= (v.votes || 1) - (v.nm || 0)) own.get(c).get(p).q = 1; if (process.env.HQT && TRACEV.has(N[c].f + "|" + N[c].t)) log(`step ${N[c].t} ← ${N[p].t} ${JSON.stringify(v)}`);
    }
  }
  inf.clear();
  // a form that came to stand beside the page of its spelling, and about which nothing more is known, is that page's word after all
  { let joined = 0; const kids = new Map(); for (const [c, m] of own) for (const p of m.keys()) if (!N[p].e && !own.get(p)) { let a = kids.get(p); if (!a) kids.set(p, (a = [])); a.push(c); }
    for (const [p, cs] of kids) { const x = N[p]; if (x.stop || x.apart || formPages(x.f, x.t).length) continue; const T = (byTitle.get(x.f) || new Map()).get(x.t) || (byNorm.get(x.f) || new Map()).get(ruleFor(x.f)(x.t)); if (!T) continue;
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
      if (m && N[pi].pis) { const tw = bareKey.get(bareId(N[pi].f, N[pi].t)), o = tw && tw.length > 1 ? [...m.keys()].find((q) => q !== pi && tw.includes(q)) : undefined; if (o !== undefined && N[c].e && m.get(o).s !== "d") { descSkipped++; continue; } if (o !== undefined && m.get(o).s === "d") { const v = m.get(o); m.delete(o); m.set(pi, v); stat.twinMoved = (stat.twinMoved || 0) + 1; continue; } }
      // its own text names the source it already has, and not this one (mase, "probably from masen")
      if (N[c].e && N[c].say && m && !skel(N[c].say).includes(skel(N[pi].t)) && [...m.keys()].some((q) => skel(N[q].t).length > 2 && skel(N[c].say).includes(skel(N[q].t)))) { descSkipped++; continue; }
      // "Deverbal of conter": not from comes, whatever the list of comes says
      if (N[c].e && N[c].say && N[pi].f !== N[c].f && /^(?:First attested[^.]*\.\s*)?(?:Deverbal|Back-?formation|Verbal noun|Abbreviation|Clipping|Onomatop|Imitative)/i.test(N[c].say) && !skel(N[c].say).includes(skel(N[pi].t))) { descSkipped++; continue; }
      if ((N[c].e && crossParent(c)) || comesFrom(pi, c) || (N[c].e && N[c].say && !own.get(c) && (N[pi].f === N[c].f ? UNSURE.test(N[c].say) : UNSURE.test(N[c].say.split(/\.\s/)[0].slice(0, 200)) && !skel(N[c].say).includes(skel(N[pi].t))))) { descSkipped++; continue; }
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
  // a list says las "alas" comes from laqueus "noose"; the word that descends from it says lassus "weary", and laqueus is nothing like it
  { let n = 0; for (let i = 0; i < nEntries; i++) { const m = own.get(i), q = N[i].said; if (!m || !q || m.size !== 1) continue; const [[p, v]] = m; if (v.s !== "d" || !N[p].e || q.has(p)) continue; const o = [...q].filter(([j, w]) => N[j].f === N[p].f && N[j].e && w.k !== "root" && w.k !== "part"); if (o.length !== 1 || (N[i].say && skel(N[i].say).includes(skel(N[p].t)))) continue;
      const j = o[0][0], me = skel(N[i].t); if (apart(me, skel(N[p].t)) <= apart(me, skel(N[j].t)) || comesFrom(p, j) || comesFrom(j, p) || comesFrom(j, i)) continue; m.delete(p); m.set(j, { ...o[0][1], s: "i" }); n++; if (n <= 60) log(`  by the word's own text: ${N[i].f} ${N[i].t} ← ${N[j].t}, not ${N[p].t}`); }
    log(`${n} words taken from a list's lookalike to the source a descendant names`); }
  reconcile(nEntries);
  { let n = 0; const kids = new Map(); for (const [c, m] of own) for (const p of m.keys()) if (!N[p].e && FOUR_FAM[N[p].f]) { let a = kids.get(p); if (!a) kids.set(p, (a = [])); a.push(c); }
    const up = (i) => { const o = new Set(), q = [i]; while (q.length && o.size < 200) for (const p of (own.get(q.shift()) || new Map()).keys()) if (!o.has(p)) { o.add(p); q.push(p); } return o; };
    for (const [p, cs] of kids) { const x = N[p], T = (byTitle.get(x.f) || new Map()).get(x.t); if (!T || x.apart) continue; const mine = up(p), ok = T.filter((j) => !cs.includes(j) && !cs.some((c) => up(j).has(c)) && !properName(N[j])); if (!ok.length) continue;
      const to = mine.size ? ok.find((j) => [...up(j)].some((q) => mine.has(q))) : ok[0]; if (to === undefined) continue;
      for (const c of cs) { const m = own.get(c), v = m && m.get(p); if (!v) continue; m.delete(p); if (!m.has(to) && c !== to) m.set(to, v); } own.delete(p); n++; }
    log(`twins without a page joined to their word: ${n}`); }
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
        // its own text is what counts: mug (cup), "of unknown origin", beside mug from motherfucker; beep, "onomatopoeic"
        if (N[c].say && N[c].say.length > 12 && !/^See (?:the )?(?:etymology|above|main entry|there)/i.test(N[c].say) && !skel(N[c].say).includes(skel(x.t))) continue;
        if (cs.length > 1 && cs.some((q) => q !== c && (own.get(q) || new Map()).has(i))) continue;
        const sc = lcp(N[c].t, x.t), b = dvBest.get(c);
        if (N[c].ab && !skel(N[c].ab).includes(skel(x.t))) continue;   // ATM is the cash machine before it is anything of mouth's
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
  if (process.env.SHORT) { const o = []; for (let i = 0; i < nEntries; i++) { const x = N[i]; if (x.say && !(own.get(i) || new Map()).size && (FOUR_FAM[x.f] || x.f === "Old French" || x.f === "Middle English")) o.push([x.f, x.t, x.n || "", x.say.slice(0, 170).replace(/\s+/g, " ")].join("\t")); } fs.writeFileSync(process.env.SHORT, o.join("\n")); }
  log(`{{root}}: ${rootKept} kept, ${rootDropped} already reached through the entry's own history`);
}

// ---- one spelling, two words ---------------------------------------------------------------
// Middle English force is French force (Latin fortia) and also the waterfall (Old Norse foss); bille is the bird's bill, the sword and the
// bulla. Citations only give a spelling, so such words can have run together. Every line is now checked against the sources each text goes
// on to name, the oldest words first: an entry that hangs from a page whose history shares nothing with those sources moves to the namesake
// that does share it, or to a form of its own; a form without a page whose sources have nothing in common is divided among them.
const plainKey = (t) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const isAffix = (i) => /^\*?[-‐]/.test(N[i].t) || (/[-‐]$/.test(N[i].t) && !/^Proto-/.test(N[i].f));
function reconcile(nEntries) {
  const memo = new Map();
  const above = (i) => { let a = memo.get(i); if (a) return a; const seen = new Set(), q = [[i, 0]]; while (q.length) { const [y, d] = q.shift(); if (d > 12) continue; for (const [p, v] of own.get(y) || []) if (p !== i && !seen.has(p) && v.k !== "cal" && !isAffix(p)) { seen.add(p); q.push([p, d + 1]); } } memo.set(i, seen); return seen; };
  const wide = (is) => { const o = new Set(); for (const i of is) if (!isAffix(i)) { o.add(i); for (const p of above(i)) o.add(p); } return o; };
  const shares = (A, B, far = 0.3) => { for (const a of A) if (B.has(a)) return true; const f = new Map(); for (const a of A) { let x = f.get(N[a].f); if (!x) f.set(N[a].f, (x = [])); x.push(a); } for (const b of B) for (const a of f.get(N[b].f) || []) { const n = Math.min(skel(N[a].t).length, skel(N[b].t).length); if (n > (N[a].f === "Proto-Indo-European" ? 5 : 2) && !(N[a].e && N[b].e && skel(N[a].t) !== skel(N[b].t)) && apart(N[a].t, N[b].t) <= (/^Proto-|^Frankish$/.test(N[a].f) ? Math.max(far, 0.3) : Math.min(far, 0.2))) return true; } return false; };
  // the steps a text names after one of its words, each said to come from the next ("from A, from B"), not the other sources it weighs
  const follow = (e, c) => { const nx = N[e].nx, o = []; for (let y = nx && nx.get(c); y !== undefined && y !== c && !o.includes(y); y = nx.get(y)) o.push(y); return o; };
  const renext = (e, from, to) => { const nx = N[e].nx; if (!nx) return; for (const [c, p] of [...nx]) { if (p === from) nx.set(c, to); if (c === from) { nx.delete(c); nx.set(to, p === from ? to : p); } } };
  const tongue = (i) => N[i].f;
  const says0 = (i) => new Set(words((N[i].sn || []).flatMap((s) => s[1]).flat().join(" ") + " " + (N[i].g || "")).filter((w) => !COMMON.has(w)));
  // Frankish is Proto-West Germanic by another name: a form of one is the page of the other
  let frankish = 0; { const T = byTitle.get("Proto-West Germanic") || new Map(); for (let i = nEntries; i < N.length; i++) { const x = N[i]; if (x.f !== "Frankish" || x.e) continue; const w = x.t.replace(/^\*/, ""), is = T.get(x.t) || T.get(w) || (byNorm.get("Proto-West Germanic") || new Map()).get(ruleFor("Proto-West Germanic")(w)) || [], c = is.find((j) => own.has(j)) ?? is[0]; if (c === undefined || above(c).has(i)) continue; own.set(i, new Map([[c, { k: "inh", s: "s" }]])); frankish++; } memo.clear(); }
  const kidsOf = new Map(); for (const [c, m] of own) for (const p of m.keys()) { let a = kidsOf.get(p); if (!a) kidsOf.set(p, (a = new Set())); a.add(c); }
  const thru = new Map(); for (let i = 0; i < N.length; i++) if (N[i].line) for (const p of N[i].line) if (!N[p].e) { let a = thru.get(p); if (!a) thru.set(p, (a = [])); a.push(i); }
  // parents before children
  const order = [], state = new Uint8Array(N.length), n0 = N.length;
  for (let r = 0; r < n0; r++) { if (state[r]) continue; const st = [[r, null]]; state[r] = 1; while (st.length) { const top = st[st.length - 1]; if (!top[1]) top[1] = [...(own.get(top[0]) || new Map()).keys(), ...(N[top[0]].line || [])]; const nx = top[1].pop(); if (nx === undefined) { order.push(top[0]); st.pop(); } else if (!state[nx]) { state[nx] = 1; st.push([nx, null]); } } }
  const twin = (p) => { const j = N.length, x = N[p]; N.push({ f: x.f, t: x.t, labels: new Map(x.labels), forms: x.forms ? new Map(x.forms) : new Map([[x.h || x.t, 1]]) }); return j; };
  const move = (c, from, to) => { const m = own.get(c), v = m && m.get(from); if (!v) return; const o = new Map(); for (const [p, w] of m) o.set(p === from ? to : p, w); own.set(c, o); kidsOf.get(from).delete(c); let a = kidsOf.get(to); if (!a) kidsOf.set(to, (a = new Set())); a.add(c); };
  const made = new Map(); let moved = 0, apartN = 0, divided = 0, dropped = 0; const shown = [];
  for (const i of order) {
    const x = N[i];
    if (x.e) {
      if (!x.line) continue;
      if (TRACE.has(x.f + "|" + x.t)) log(`trace line ${x.f} ${x.t} ${x.n || ""}: ${x.line.map((p) => N[p].f + " " + N[p].t + (N[p].e ? "(page " + (N[p].n || "") + ")" : "") + " →[" + follow(i, p).map((q) => N[q].t).join(",") + "] above " + [...above(p)].slice(0, 4).map((q) => N[q].t).join(",")).join(" | ")}`);
      for (let k = x.line.length - 1; k >= 0; k--) {
        const P = x.line[k]; if (!N[P].e || isAffix(P)) continue; let L = follow(i, P).filter((j) => !isAffix(j)); if (!L.length && k === 0) L = [...(own.get(i) || [])].filter(([p, v]) => v.k === "part" && !isAffix(p) && above(p).size).map(([p]) => p).slice(0, 1); if (!L.length) continue;
        const B = wide(L), A = above(P), th = (j) => skel(N[j].t).replace(/[þð]/g, "th"), kinA = [...A, ...(own.get(P) || new Map()).keys()]; if (L.some((j) => kinA.some((a) => tongue(a) === tongue(j) && th(a).length > 2 && th(a) === th(j)))) continue;   // sothen, of soth: that is the sōþ of sōþian
        if (L.some((j) => above(j).has(P) || (N[j].f === N[P].f && ((skel(N[P].t).length > 2 && skel(N[j].t).startsWith(skel(N[P].t))) || (N[P].t.length > 3 && plainKey(N[j].t).startsWith(plainKey(N[P].t).slice(0, -1)))))) || shares(A, B)) continue;   // manūteneō is built on manus
        const same = ((byTitle.get(N[P].f) || new Map()).get(N[P].t) || []).concat((byNorm.get(N[P].f) || new Map()).get(ruleFor(N[P].f)(N[P].t)) || []);
        let Q = same.find((j) => j !== P && j !== i && [...above(j)].some((q) => B.has(q))) ?? same.find((j) => j !== P && j !== i && shares(above(j), B)) ?? same.find((j) => j !== P && j !== i && N[j].say && !above(j).size && N[L[0]].t.length > 3 && skel(N[j].say).includes(skel(N[L[0]].t)));
        const own1 = (j) => x.f === "English" && glossed(N[j], x.t);
        if (own1(P) && !N[P].isAlt && !(Q !== undefined && own1(Q) && !N[Q].isAlt)) continue;   // the page means this very word
        if (Q !== undefined) moved++;
        else {
          // a form of its own only where the text goes on to another language than the page does, and page and entry mean different things
          let up = [...(own.get(P) || new Map())].filter(([p, v]) => v.k !== "part" && v.k !== "root" && !isAffix(p)).map(([p]) => p); if (!up.length && N[P].f !== N[L[0]].f) up = [...(own.get(P) || new Map())].filter(([p, v]) => v.k === "part" && !isAffix(p)).map(([p]) => p);   // coment "how", made of come, where the text goes on to commentum
          const L0 = L[0], other = N[L0].e && up.length && up.every((p) => N[p].e && N[p].f === N[L0].f && skel(N[p].t)[0] === skel(N[L0].t)[0] ? skel(N[p].t) !== skel(N[L0].t) && !N[p].isAlt && !N[L0].isAlt && ![...says0(p)].some((w) => says0(L0).has(w)) : N[p].e && N[p].f === N[L0].f);   // Old French las, from laqueus “noose”, where the text says from lassus “weary”
          if (!up.length || !other && up.some((p) => N[p].f === N[L[0]].f || /^Proto-/.test(N[L[0]].f) && /^Proto-/.test(N[p].f)) || (N[P].f === N[L[0]].f && !N[L[0]].e)) continue;
          const g = says0(P), w = says0(i); if (x.f === "English") w.add(x.t.toLowerCase()); if ([...w].some((q) => g.has(q))) continue;
          const key = P + ">" + L[0]; Q = made.get(key); if (Q === undefined) { Q = twin(P); made.set(key, Q); own.set(Q, new Map([[L[0], { k: N[Q].f === N[L[0]].f ? "der" : "inh", s: "i" }]])); kidsOf.set(Q, new Set()); let a = kidsOf.get(L[0]); if (!a) kidsOf.set(L[0], (a = new Set())); a.add(Q); } apartN++; }
        if (TRACE.has(N[P].f + "|" + N[P].t) || TRACE.has(x.f + "|" + x.t)) log(`trace ${x.f} ${x.t}: ${N[P].f} ${N[P].t} → ${N[Q].e ? "page " + (N[Q].n || "") : "own form"} (${L.map((j) => N[j].t).join(" ← ")})`);
        if (FOUR_FAM[x.f] && shown.length < 9000) shown.push(`${x.f} ${x.t}: not ${N[P].t} “${(N[P].g || "").slice(0, 30)}” but ${N[Q].e ? "“" + (N[Q].g || "").slice(0, 30) + "”" : "from " + L.map((j) => N[j].t).slice(0, 3).join(" ← ")}`);
        const c = k ? x.line[k - 1] : i; if (k === 0 || !N[c].e) { const v = own.get(c) && own.get(c).get(P); if (v && (k === 0 || v.s === "i")) move(c, P, Q); }
        x.line[k] = Q; renext(i, P, Q);
      }
      continue;
    }
    const m = own.get(i); if (!m || isAffix(i)) continue;
    const ps = [...m].filter(([p, v]) => v.k !== "part" && v.k !== "cal" && !isAffix(p)).map(([p]) => p), says = (thru.get(i) || []).filter((e) => N[e].line && N[e].line.includes(i)).map((e) => { const F = follow(e, i); if (!F.length && N[e].line[0] === i) for (const [p, v] of own.get(e) || []) if (v.k === "part" && !isAffix(p) && N[p].f !== N[e].f && (N[p].f === N[i].f || !ps.length) && above(p).size) { F.push(p); break; } return [e, wide(F), F.find((j) => !isAffix(j))]; }).filter(([, B]) => B.size);
    if (!ps.length || (ps.length < 2 && !says.length)) continue;
    const cl = [];   // the groups of sources that have something in common
    const near = (c, is) => shares(new Set([...c.ps, ...(c.first !== undefined ? [c.first] : [])]), new Set(is), 0.45);   // spōk and *spōk, sokkōn and sukōn: one word
    const add = (is, W, first) => { const hit = cl.filter((c) => shares(c.W, W) || near(c, first === undefined ? is : [first])); const c = { ps: [...is], W: new Set(W), n: 0, es: [] }; for (const h of hit) { for (const p of h.ps) c.ps.push(p); for (const w of h.W) c.W.add(w); c.es.push(...h.es); cl.splice(cl.indexOf(h), 1); } cl.push(c); return c; };
    for (const p of ps) add([p], wide([p]));
    for (const [e, B, f] of says) { let c = cl.find((c) => shares(c.W, B) || (f !== undefined && near(c, [f]))); if (!c) { c = add([], B, f); c.first = f; } c.es.push(e); }
    if (TRACE.has(x.f + "|" + x.t)) log(`trace groups of ${x.f} ${x.t}: ps ${ps.map((p) => N[p].f + " " + N[p].t).join("+")}; ` + cl.map((g) => "{" + g.ps.map((p) => N[p].t).join("+") + (g.first !== undefined ? ">" + N[g.first].t : "") + " W " + [...g.W].slice(0, 7).map((q) => N[q].t).join(",") + " by " + g.es.slice(0, 8).map((e) => N[e].f + " " + N[e].t).join(",") + "}").join(" "));
    if (cl.length < 2) continue;
    const kids = [...(kidsOf.get(i) || [])], at = new Map();
    for (const c of kids) { let best = null, bn = 0; for (const g of cl) { const n = g.es.filter((e) => e === c || (N[e].line.indexOf(c) >= 0 && N[e].line.indexOf(c) < N[e].line.indexOf(i))).length; if (n > bn) { bn = n; best = g; } } if (!best && own.get(c).get(i).s === "d") best = cl.find((g) => g.ps.some((p) => m.get(p) && m.get(p).s === "d")); if (best) { at.set(c, best); best.n += 1 + (kidsOf.get(c) || new Set()).size; } }
    const mine0 = x.e && x.say ? cl.find((g) => g.ps.some((p) => m.get(p) && m.get(p).s === "")) : undefined;   // the page keeps the source its own text names
    const main = mine0 || [...cl].sort((a, b) => (b.es.length + (b.ps.length ? 1 : 0) > 1) - (a.es.length + (a.ps.length ? 1 : 0) > 1) || b.n - a.n || b.es.length - a.es.length || (b.ps.some((p) => m.get(p).s !== "d") - a.ps.some((p) => m.get(p).s !== "d")))[0];
    for (const g of cl) if (!g.ps.length && g.first !== undefined && g.first !== i && !above(g.first).has(i)) { m.set(g.first, { k: N[g.first].f === x.f ? "der" : "inh", s: "i" }); g.ps.push(g.first); let a = kidsOf.get(g.first); if (!a) kidsOf.set(g.first, (a = new Set())); a.add(i); }
    let did = 0;
    for (const g of cl) { if (g === main) continue; const mine = kids.filter((c) => at.get(c) === g);
      const j = mine.length ? twin(i) : -1; if (j >= 0) { own.set(j, new Map()); kidsOf.set(j, new Set()); divided++; did = 1; } else dropped++;
      for (const p of g.ps) { const v = m.get(p); if (!v) continue; m.delete(p); kidsOf.get(p).delete(i); if (j >= 0) { own.get(j).set(p, v); kidsOf.get(p).add(j); } }
      if (j >= 0) { for (const c of mine) move(c, i, j); for (const e of g.es) { N[e].line = N[e].line.map((q) => (q === i ? j : q)); renext(e, i, j); } } }
    if (!m.size) own.delete(i);
    if (shown.length < 9000) shown.push(`DIV ${x.f} ${x.t}: ${cl.map((g) => (g === main ? "MAIN " : at.size && kids.some((c) => at.get(c) === g) ? "" : "dropped ") + g.ps.map((p) => N[p].t + " " + (own.get(i) && own.get(i).get(p) ? own.get(i).get(p).s : "")).join("+") + " (" + kids.filter((c) => (at.get(c) || main) === g).map((c) => N[c].t).slice(0, 4).join(",") + ")").join(" / ")}`);
    memo.delete(i); if (TRACE.has(x.f + "|" + x.t)) log(`trace ${x.f} ${x.t} divided: ${cl.map((g) => (g === main ? "main " : "") + g.ps.map((p) => N[p].f + " " + N[p].t).join("+") + " for " + kids.filter((c) => (at.get(c) || main) === g).map((c) => N[c].t).join(",")).join(" / ")}`);
  }
  if (process.env.SHOWN) fs.writeFileSync(process.env.SHOWN, shown.join("\n"));
  // a page that names its source and stops (Middle French dieu "from Old French deu") means the deu its descendants' pages follow on to deus, not the deu of devoir
  let sisters = 0; { memo.clear(); const votes = new Map();
    for (let e = 0; e < N.length; e++) { const l = N[e].line; if (!l) continue; for (let k = 0; k + 1 < l.length; k++) { const P = l[k], Z = l[k + 1], m = own.get(P); if (!N[P].e || !m || m.has(Z) || isAffix(Z) || !above(Z).size || above(Z).has(P)) continue;
      const Y = [...m].find(([p, v]) => p !== Z && v.k !== "part" && v.k !== "root" && !v.s && N[p].f === N[Z].f && plainKey(N[p].t) === plainKey(N[Z].t)); if (!Y || (N[P].line || []).length > 1 || shares(above(Y[0]), above(Z), 0.2) || above(Y[0]).has(Z)) continue;
      const key = P + ">" + Y[0]; let v = votes.get(key); if (!v) votes.set(key, (v = new Map())); v.set(Z, (v.get(Z) || 0) + 1); } }
    for (const [key, v] of votes) { const [P, Y] = key.split(">").map(Number), Z = [...v].sort((a, b) => b[1] - a[1])[0][0]; if (N[Y].e && says0(Y).size && [...says0(P)].some((w) => says0(Y).has(w))) continue; move(P, Y, Z); if (N[P].line) N[P].line = N[P].line.map((q) => (q === Y ? Z : q)); renext(P, Y, Z); sisters++; if (process.env.SISTERS) log(`sister ${N[P].f} ${N[P].t}: ${N[Y].f} ${N[Y].t} (${[...above(Y)].slice(0, 2).map((q) => N[q].t)}) → (${[...above(Z)].slice(0, 2).map((q) => N[q].t)})`); } memo.clear(); }
  log(`bare citations given the namesake their descendants follow: ${sisters}`);
  log(`one spelling, two words: ${moved} entries moved to the namesake their text means, ${apartN} given a form of its own; ${divided} forms divided, ${dropped} sources dropped that no text supports; ${frankish} Frankish forms joined to their Proto-West Germanic page`);
}

// ---- keep: the four languages and everything they descend from ---------------------------
// words/ keys English proper nouns in lower case (richardson ← Richardson): such an entry stands
// for that headword unless the lower-case page exists too
function aliasHeadwords(headwords) {
  const en = byTitle.get("English") || new Map(); let n = 0;
  for (const [t, is] of en) { if (headwords.has(t)) continue; const lo = t.toLowerCase(); if (lo !== t && headwords.has(lo) && (!en.has(lo) || (en.get(lo).every((j) => !N[j].say || N[j].say.length < 60) && is.some((i) => N[i].say && !properName(N[i]))) || /^\p{Lu}\p{Ll}+$/u.test(t) && is.some((i) => N[i].say && N[i].p && N[i].p.has("adj") && !/^(?:alternative|shortened|obsolete|abbreviation|clipping|short for)\b/i.test(N[i].g || "")))) { for (const i of is) N[i].hwk = lo; n++; } }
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
  // a name words/ has an entry for (Atlanta, Kafka) is a point already: it carries what its page says of its origin, the first page that says something
  const nameOf = new Map(), plain = new Set(); for (let i = 0; i < N.length; i++) { const x = N[i]; if (FOUR_FAM[x.f] !== "en" || !x.e || !headwords.has(hwName(x))) continue; const w = hwName(x); if (!properName(x)) { plain.add(w); continue; } const j = nameOf.get(w); if (j === undefined || (!own.has(j) && own.has(i))) nameOf.set(w, i); }
  for (let i = 0; i < N.length; i++) {
    const x = N[i], lc = FOUR_FAM[x.f];
    if (!lc) continue;
    // English: points are the words that have an entry in the app (words/); other English entries
    // stay only as ancestors of something kept
    if (lc === "en" && !headwords.has(hwName(x))) { if (x.e) enDropped++; continue; }
    // names (Toronto, Fiona, CIA) aren't points of their own; they stay only as ancestors (Caesar → Kaiser)
    if (properName(x) && !(lc === "en" && x.e && !plain.has(hwName(x)) && nameOf.get(hwName(x)) === i)) { namesHeld++; continue; }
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
  rankG = rank;
  // inflected headwords (greatest, sent) that have no lemma entry: a point folded under the lemma
  { const en = byTitle.get("English") || new Map(); let n = 0;
    for (let [w, base] of formOf) {
      if (!headwords.has(w) || en.has(w) || w === base) continue;
      base = baseOf(base); const bp = (formSay.get(w) || [[]])[0][0];
      const say = formSay.get(w);
      const i = N.length; N.push({ f: "English", t: w, e: 1, p: new Set(["form"]), labels: new Map([["English", 1]]), lcode: "en", ...(say ? { g: say[0][1][0], sn: say.map((x) => [x[0], x[1]]) } : {}),
        rels: [{ from: null, to: { c: "en", t: base, p: bp, ...baseAt(base, bp) }, k: "der", src: "form", inferred: false }] });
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
  // children, did, has: named in other words' entries, their own page only says what they are a form of
  { const en = byTitle.get("English") || new Map(), R = (w) => rank.get(w) || 1e9; let n = 0;
    for (let i = 0; i < N.length; i++) { const x = N[i]; if (x.e || x.f !== "English" || own.has(i)) continue; const say = (formSay.get(x.t) || []).filter((q) => baseOf(q[2]) !== x.t && en.has(baseOf(q[2]))); if (!say.length) continue;
      say.sort((a, b) => R(baseOf(a[2])) - R(baseOf(b[2]))); const to = en.get(baseOf(say[0][2])), j = to.find((k) => N[k].p && N[k].p.has(say[0][0])) ?? to[0]; if (j === i) continue;
      inf.delete(i); edge(own, i, j, "inh", "f"); x.g = say[0][1][0]; x.sn = say.map((q) => ["form", q[1]]); n++; }
    log(`English forms without an entry placed under their word: ${n}`); }
  { let n = 0; for (let i = 0; i < N.length; i++) { const x = N[i]; if (own.has(i) || (x.f !== "French" && x.f !== "German") || x.say || (x.sn || []).length) continue; const T = byTitle.get(x.f), c = x.f === "French" ? "fr" : "de", q = (formTags.get(c + "|" + x.t) || []).find((q) => q.of !== x.t && T.has(q.of)); if (!q) continue;
      const to = T.get(q.of), j = to.find((k) => N[k].p && N[k].p.has(q.p)) ?? to[0]; if (j === i) continue; inf.delete(i); edge(own, i, j, "inh", "f"); n++; }
    log(`French and German forms without an entry of their own placed under their word: ${n}`); }
  let bridged = 0;
  for (let i = 0; i < N.length; i++) {
    if (N[i].e || own.has(i)) continue;
    for (const older of STAGES[N[i].f] || []) {
      const c = ((byTitle.get(older) || new Map()).get(N[i].t) || [])[0] ?? (bareKey.get(bareId(older, N[i].t)) || [])[0];
      if (c !== undefined && own.has(c)) { edge(own, i, c, "inh", "s"); bridged++; break; }
    }
  }
  log(`bridged ${bridged} later-stage citations to their earlier stage`);
  // Anglo-Norman purchacer, of which nothing more is said, is the Old French page of the same letters: it comes from where that comes from.
  // And a plural (Old French armes) from where its singular does, when a word made from it names a source of the singular
  { let n = 0, m = 0; const got = [], up = (i, k = 0, o = new Set()) => { if (k < 6 && !o.has(i)) { o.add(i); for (const [p, v] of own.get(i) || []) if (v.k !== "part") up(p, k + 1, o); } return o; };
    const kids = new Map(); for (const M of [own, inf]) for (const [c, o] of M) for (const p of o.keys()) if (!N[p].e) { const a = kids.get(p); a ? a.push(c) : kids.set(p, [c]); }
    const flat = (t) => nfc(t).normalize("NFD").replace(/[\u0300-\u036f\u064b-\u0652\u0670*]/g, ""), CASE = /^[^.;()]{0,40}?(?:\([^)]*\)[^.;()]{0,20}?)?\b(?:nominative|accusative|genitive|dative|ablative|instrumental|feminine|masculine|neuter|plural|singular|(?:past|present|perfect) (?:active |passive )?participle)(?: (?:singular|plural|form))* of (?:the )?(?:\p{Lu}[\p{L}-]+ )*\*?([\p{L}\p{M}\p{No}]+)/u; let f = 0;
    // cōnsuētūdinem is consuetudo, whatever else a later word's text goes on to speak of
    for (let i = 0; i < N.length; i++) { const x = N[i]; if (x.e || !/Latin$/.test(x.f) || !/(?:[gd]inem|tātem|tatem|i[oō]nem)$/.test(x.t)) continue; const mine = [...(own.get(i) || [])]; if (mine.some(([, v]) => v.s !== "i" && v.k !== "part")) continue;
      const c = ((byNorm.get("Latin") || new Map()).get(ruleFor("Latin")(latinCitation(x.t))) || []).filter((j) => N[j].e && own.has(j) && ![...up(j)].includes(i)); if (c.length !== 1 || mine.some(([p]) => p === c[0])) continue; own.delete(i); inf.delete(i); edge(own, i, c[0], "inh", "f"); f++; if (got.length < 60) got.push(x.t + "→" + N[c[0]].t); }
    const pages = new Map(), pagesOf = (fam) => { let m = pages.get(fam); if (!m) { pages.set(fam, (m = new Map())); for (const [t, a] of byTitle.get(fam) || []) { const k = flat(t), v = m.get(k); v ? v.push(...a.filter((j) => N[j].e)) : m.set(k, a.filter((j) => N[j].e)); } } return m; };
    for (let i = 0; i < N.length; i++) { const x = N[i]; if (x.e || own.has(i)) continue; const V = VARIETY_OF[x.f];
      if (V) { const c = ((byTitle.get(V) || new Map()).get(x.t) || []).filter((j) => N[j].e && own.has(j) && own.get(j).size); if (c.length === 1 && ![...own.get(c[0]).keys()].includes(i)) { own.set(i, new Map([...own.get(c[0])].map(([p, v]) => [p, { ...v, s: v.s || "s" }]))); n++; continue; } }
      // *dagōs, "plural of *dagaz"
      { const a = flat(x.t); let to; const q = [...(kids.get(i) || [])]; for (let k = 0; k < q.length && q.length < 40; k++) if (!N[q[k]].say) for (const d of kids.get(q[k]) || []) if (!q.includes(d)) q.push(d);
        for (const k of q) { const s = flat(N[k].say || ""), at = s.search(new RegExp("(?<!\\p{L})" + a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?!\\p{L})", "u")); if (at < 0) continue; const g = CASE.exec(s.slice(at + a.length)); if (!g || g[1] === a || /\bfrom\b/.test(g[0].split(/ of /)[0])) continue;
          const c = (pagesOf(x.f).get(g[1]) || []).filter((j) => own.has(j) && ![...up(j)].includes(i)); if (c.length === 1) { to = c[0]; break; } }
        if (to !== undefined) { edge(own, i, to, "inh", "f"); f++; if (got.length < 60) got.push(x.t + "→" + N[to].t); continue; } }
      if (/^(?:Old French|Anglo-Norman|Middle French|Middle English)$/.test(x.f) && /[^s]s$/.test(x.t)) { const c = ((byTitle.get(V || x.f) || new Map()).get(x.t.slice(0, -1)) || []).filter((j) => N[j].e && own.has(j)); if (c.length !== 1) continue;
        const above = [...up(c[0])].slice(1).map((j) => nfc(N[j].t).normalize("NFD").replace(/[\u0300-\u036f*]/g, "")).filter((t) => t.length > 2), q = [...(kids.get(i) || [])]; for (const k of [...q]) q.push(...(kids.get(k) || []));
        for (let k = 0; k < q.length && k < 40; k++) for (const [d, o] of [[q[k], own.get(q[k])]]) if (o && !q.includes(d)) q.push(d);
        const text = q.map((k) => N[k].say || "").join(" ").normalize("NFD").replace(/[\u0300-\u036f*]/g, ""); if (!above.some((t) => new RegExp("(?<!\\p{L})" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?!\\p{L})", "u").test(text))) continue;
        edge(own, i, c[0], "inh", "f"); m++; if (got.length < 40) got.push(x.t); } }
    log(`Anglo-Norman and the like joined to their page's source: ${n}; plurals to their singular: ${m}; cases to their word: ${f}: ${got.join(" ")}`); }
  // "From the weapons sense of Etymology 1": the other word of the same page
  { let n = 0; const got = []; for (let i = 0; i < N.length; i++) { const x = N[i]; if (!x.e || !x.n || !x.say || (own.has(i) && own.get(i).size)) continue; const s1 = x.say.split(/\.(?:\s|$)/)[0], m = /^(.*?)\b(?:from|same(?: word)? as|identical with|sense of|use of|form of|of|see)\b(?: the| in| under)?(?: [^,;()]{0,40}?)?\b[Ee]tymology (\d+)\b/.exec(s1); if (!m || m[2] === String(x.n) || /\b(?:compare|related|relation|doublet|cognate|influenc|akin|alter(?:ed|ation) after|unrelated|not|distinct|different|confus|conflat)/i.test(s1.slice(0, m[0].length))) continue;
      const to = ((byTitle.get(x.f) || new Map()).get(x.t) || []).filter((j) => String(N[j].n) === m[2]); if (to.length !== 1 || to[0] === i || (own.get(to[0]) || new Map()).has(i)) continue; edge(own, i, to[0], "der", ""); if (UNSURE.test(m[0])) own.get(i).get(to[0]).q = 1; n++; if (n % 12 === 1) got.push(x.f + " " + x.t + m[2]); }
    log(`words from another word of their own page: ${n}: ${got.slice(0, 40).join(", ")}`); }
  const hinted = new Set();
  { let n = 0; const got = [], comesFrom = (a, b) => { const seen = new Set([a]), q = [a]; while (q.length) for (const p of (own.get(q.pop()) || new Map()).keys()) { if (p === b) return true; if (!seen.has(p)) { seen.add(p); q.push(p); } } return false; };
    for (const [i, h] of hints) { if (own.has(i) && own.get(i).size) continue; const s = [...h].sort((a, b) => b[1].n - a[1].n).find(([j]) => j !== i && !comesFrom(j, i)); if (!s) continue; edge(own, i, s[0], s[1].k === "cmp" ? "part" : "der", "i"); hinted.add(i); n++; if (n % 60 === 1) got.push(N[i].f + " " + N[i].t + "←" + N[s[0]].t); }
    log(`forms placed by the words after them in a text: ${n}: ${got.slice(0, 60).join("; ")}`); }
  // A form set apart from the page of the same letters because a text seemed to mean another word. Where that gained nothing (one of the
  // two is a dead end) and nothing said of them disagrees, they are one word after all: Latin mōtor and the page motor, "from moveō"
  { const seenBy = new Map(); let n = 0; const into = new Map(), some = (a, f) => a && [...a].some(f), gl = (x) => new Set(words([x.g || "", ...(x.sn || []).flatMap((s) => s[1]).flat()].join(" ")).filter((w) => !COMMON.has(w)));
    for (let i = 0; i < N.length; i++) if (N[i].e && !(N[i].p && N[i].p.has("form"))) { const k = N[i].f + "|" + skel(N[i].t) + (/^\*?[-‐]/.test(N[i].t) ? "<" : "") + (/[-‐]$/.test(N[i].t) ? ">" : ""); const v = seenBy.get(k); if (v) v.push(i); else seenBy.set(k, [i]); }
    const kidsOf = new Map(); for (const [c, m] of own) for (const p of m.keys()) if (!N[p].e) { let a = kidsOf.get(p); if (!a) kidsOf.set(p, (a = [])); a.push(c); }
    for (let i = 0; i < N.length; i++) { const x = N[i]; if (x.e || x.apart || x.f === "English") continue;
      const P = seenBy.get(x.f + "|" + skel(x.t) + (/^\*?[-‐]/.test(x.t) ? "<" : "") + (/[-‐]$/.test(x.t) ? ">" : "")); if (!P || P.length !== 1) continue; const p = P[0], y = N[p], a = own.get(i), b = own.get(p); if (/^\*/.test(x.t) && !/^\*/.test(y.t) && !/^Proto-|^Frankish$|^Vulgar/.test(x.f) && y.p && !(kidsOf.get(i) || []).some((c) => !N[c].p || [...N[c].p].some((q) => y.p.has(q)))) continue;
      const both = a && a.size && b && b.size, guess = both && [...a.values()].every((v) => v.s === "i" || v.s === "d");
      const name = y.p && y.p.size === 1 && y.p.has("name"), h = both && (hinted.has(i) || name);   // only placed by a word in passing: the page knows better
      if (both ? !guess || (!h && !/^Proto-/.test(x.f) && y.cites) : !(a && a.size) && !(b && b.size)) continue;   // both say where they come from, or neither
      const same = (t) => nfc(t).normalize("NFD").replace(/[\u0304\u0306*()]/g, "").replace(/^[-‐]|[-‐]$/g, "").normalize("NFC"); if (same(x.t) !== same(y.t) && !/^Proto-/.test(x.f)) continue;   // the same letters but for marks of length: papa is not papá
      const kin = y.kin || new Set(), near = x.next && x.next.get(x.f); if (!(both && nfc(x.t) === nfc(y.t) && /^Proto-/.test(x.f)) && near && kin.size && !some(near, (t) => [...kin].some((k) => alike(k.slice(k.indexOf("|") + 1), t.slice(t.indexOf("|") + 1))))) continue;   // cāssus "from cadō" isn't cassus "from careō"
      if (x.next && y.cites && [...x.next].some(([f, ts]) => y.cites.has(f) && !some(ts, (t) => some(y.cites.get(f), (h) => alike(h.slice(h.indexOf("|") + 1), t.slice(t.indexOf("|") + 1)))))) continue;
      if (a && a.size && y.say && UNSURE.test(y.say.slice(0, 160))) continue;
      const G = gl(x), H = gl(y); if (both && !G.size) for (const c of kidsOf.get(i) || []) for (const w of gl(N[c])) G.add(w);
      if (!name && (G.size && H.size && ![...G].some((w) => H.has(w))) || (both && !h && !/^Proto-/.test(x.f) && !(G.size && H.size))) continue;
      into.set(i, p); n++; }
    const settled = (o) => [...o.values()].some((v) => v.s !== "i" && v.k !== "part");
    for (const [i, p] of into) { const m = own.get(i), had = own.has(p) && own.get(p).size; if (m) { for (const [q, v] of m) if (q !== p) { let o = own.get(p); if (!o) own.set(p, (o = new Map())); if (!had && !settled(o)) o.set(q, v); } own.delete(i); }
      for (const c of kidsOf.get(i) || []) { const o = own.get(c); if (!o || !o.has(i)) continue; if (c === p || o.has(p)) { o.delete(i); continue; } own.set(c, new Map([...o].map(([q, v]) => [q === i ? p : q, v]))); } }   // in its place: the order says which source comes first
    for (const x of N) if (x.line) x.line = x.line.map((q) => into.get(q) ?? q);
    log(`forms rejoined to the page of the same letters: ${n}`); if (process.env.TRACEJ) log([...into].map(([i, p]) => N[i].f + " " + N[i].t + "→" + N[p].t + (kidsOf.get(i) || []).slice(0, 2).map((c) => " <" + N[c].t).join("")).join(" | ")); }
  log(`English proper nouns matched to lower-case headwords: ${aliasHeadwords(headwords)}`);
  { let n = 0; for (const [i, m] of own) { const x = N[i]; if (!x.e || !x.say) continue; for (const [p, v] of m) if (v.s === "d" && !v.q && hedged(x, { from: null, to: { t: N[p].t } })) { v.q = 1; n++; } } log(`steps from another word's list that the word's own text doubts: ${n}`); }
  { let n = 0; for (const [i, m] of own) { const x = N[i]; if (!x.say || !UNSURE.test(x.say.split(/[.;](?:\s|$)/)[0].slice(0, 90))) continue; for (const v of m.values()) if (v.s === "d" && !v.q) { v.q = 1; n++; } } log(`steps from another word's list that the word's own text calls unknown: ${n}`); }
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
    if (x.e) return x.f === "English" ? hwName(x) : x.h && nfc(String(x.h).replace(/^[\s.…!?-]+|[\s.…!?]+$/g, "")) !== x.t.replace(/^-/, "") && (!/\s/.test(x.h) || /\s/.test(x.t)) ? x.h : x.t;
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
  // names in words/ that aren't points with a history keep their capital all the same (Greece, Houston)
  { const caps = {}, en = byTitle.get("English") || new Map(); for (const t of en.keys()) { const lo = t.toLowerCase(); if (lo !== t && headwords.has(lo) && !en.has(lo) && (!caps[lo] || (/^\p{Lu}[^\p{Lu}]*$/u.test(t) && !/^\p{Lu}[^\p{Lu}]*$/u.test(caps[lo])))) caps[lo] = t; } fs.writeFileSync(path.join(OUT, "caps.json"), JSON.stringify(caps)); }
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
    if (!rec.hw || (byTitle.get("English").get(x.t) || []).length > 1) { if (x.say) rec.x = x.say; if (x.sn) rec.sn = x.sn; } else if (x.say) { rec.st = UNSURE.test(x.say.slice(0, 160)) ? 2 : 1; const first = x.say.split(/\bfrom\b/i)[0].slice(0, 160); if (UNSURE.test(first) || /\b(?:perhaps|possibly|probably|maybe|presumably|likely)\b/i.test(first)) if (!x.hq) rec.dq = 1; }   // English headwords have theirs in words/, one record a spelling. dq: the doubt is about the first step, not one further back (eel)
    const m = own.get(i);
    const ups = m ? [...m].filter(([p]) => keep[p]) : [];
    if (x.told) { const q = [...x.told].map((p) => keyOfNode[p]).filter(Boolean); if (q.length) rec.told = q; }
    if (x.line) { const l = x.line.slice(0, x.whole).map((p) => keyOfNode[p]).filter(Boolean); if (l.length > 1) rec.line = l; if (l.length > 1 && x.lineQ) { const q = [...x.lineQ].map((p) => keyOfNode[p]).filter((k) => k && l.includes(k)); if (q.length) rec.lq = q; } }
    if (x.hq) rec.hq = 1;
    if (x.f === "English" && x.sn) { rec.ns = 0; let nm = 0; for (const q of x.sn) { if (q[0] === "form") continue; const c = q[1].filter((g) => !/^(?:(?:alternative|obsolete|archaic|dated|rare|informal|nonstandard|dialectal|eye dialect|pronunciation|common|a|an) )?(?:misspelling|spelling|form|clipping|abbreviation|initialism|letter-case form|surname|male given name|female given name|diminutive)\b/i.test(String(Array.isArray(g) ? g[g.length - 1] : g))).length; if (q[0] === "name") nm += c; else rec.ns += c; } rec.ns += Math.min(nm, 1); if (nm && x.p && x.p.size === 1 && x.p.has("name")) rec.nm = 1; }   // how many senses of its own
    if (ups.length) rec.up = ups.map(([p, v]) => { const kind = v.k === "part" ? (isAff(N[p].t) ? "aff" : "cmp") : v.k; const o = [keyOfNode[p], kind]; if (v.s && v.s !== "d" && v.s !== "f") o.push(1); else if (v.s) o.push(0); if (v.s) o.push(v.s); if (v.q) { while (o.length < 3) o.push(0); if (o.length < 4) o.push(""); o.push(1); } return o; });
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
