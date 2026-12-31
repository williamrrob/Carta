#!/usr/bin/env node
/*
 * build-map-index.js — numbers every word of the graph and writes what the map and the word cards
 * read, except where the points stand (build-map-geometry.js, run next):
 *
 *   node --max-old-space-size=6000 scripts/build-map-index.js
 *
 * Each point keeps one main parent; its other sources are cross-links.
 * Input: g/*.json (scripts/build-lexeme-graph.js) + rootwork.sqlite headwords.
 * Output, in graph/ (pack-map.js packs the .bin files for the app):
 *   graph/info.json      { build, n, families, langs, eras }  (build: run stamp the
 *                        reader's lexicon must match, since it stores map indices)
 *   graph/labels.json    [display term per node]
 *   graph/meta.bin       Uint8 family, size per node
 *   graph/quiet.bin      bitset: headwords not drawn until visited (slang/Internet/neologism)
 *   graph/lang.bin       Uint16 language id per node
 *   graph/tree.bin       Int32 primary parent (-1 root)
 *   graph/links.bin      Int32 pairs child,parent (cross-links)
 *   graph/fold.bin       bitset: folded derivatives/compounds (every parent in the same language);
 *                        the parents they fold under are `fu` in the node details
 *   graph/edgekind.bin   Uint8 per edge: first N bytes = node → its primary parent (tree.bin), then one
 *                        per cross-link pair (links.bin order). Low 3 bits: 0 inherited, 1 borrowed,
 *                        2 derived, 3 calque, 4 part (compound member/affix), 7 none; +8 from a
 *                        Descendants tree, +16 inferred (stage bridge, {{root}})
 *   graph/n/<c>.json     node details for nodes c*1024 … c*1024+1023:
 *   graph/f/<c>.json     the whole entry of those marked f, for the card: { i: { s:[[part of speech, [sense | [parent, sense]]]], e: etymology text } }
 *                        { i: { g, tr, up:[[idx,kind,inferred?]], en:[words], ne, dbl:[[word, viaIdx]], cog } }
 */
"use strict";
const { whole } = require("./entry-text.js");
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const ROOT = path.join(__dirname, "..");
const GDIR = path.join(ROOT, "g");
const OUT = path.join(ROOT, "graph");
const CHUNK = 1024;

// ---- language → family --------------------------------------------------------
const FAMILIES = [
  ["English", /^English$/],
  ["Older English", /^(?:Middle|Old|Early Modern) English$|^Scots$|^Middle Scots$/],
  ["Germanic", /Germanic|Norse|Saxon|Frisian|German|Dutch|Danish|Swedish|Norwegian|Icelandic|Faroese|Gothic|Frankish|Flemish|Afrikaans|Yiddish|Norn|Limburgish|Luxembourgish/],
  ["Latin & Romance", /Latin|French|Norman|Italian|Spanish|Portuguese|Catalan|Occitan|Provençal|Galician|Romanian|Sicilian|Neapolitan|Venetan|Lombard|Picard|Walloon|Romance|Italic|Oscan|Umbrian|Sardinian|Ladino|Asturian|Aragonese|Friulian|Corsican|Romansh|Dalmatian|Mozarabic/],
  ["Greek", /Greek|Hellenic|Mycenaean/],
  ["Proto-Indo-European", /Indo-European/],
  ["Celtic", /Celtic|Irish|Welsh|Gaelic|Breton|Cornish|Manx|Gaulish|Brythonic|Brittonic|Goidelic/],
  ["Slavic & Baltic", /Slavic|Russian|Ukrainian|Belarusian|Polish|Czech|Slovak|Slovene|Serbo-Croatian|Bulgarian|Macedonian|Lithuanian|Latvian|Prussian|Sorbian|Kashubian|Rusyn|Baltic/],
  ["Indo-Iranian", /Sanskrit|Prakrit|Pali|Hindi|Urdu|Hindustani|Bengali|Punjabi|Gujarati|Marathi|Nepali|Sinhalese|Sindhi|Odia|Assamese|Konkani|Kashmiri|Persian|Avestan|Pashto|Tajik|Kurdish|Dhivehi|Romani|Indo-Iranian|Indo-Aryan|Iranian|Sogdian|Scythian|Ossetian/],
  ["Other Indo-European", /Armenian|Albanian|Hittite|Tocharian|Luwian|Lydian|Phrygian|Thracian|Illyrian|Anatolian/],
  ["Semitic & Afroasiatic", /Arabic|Hebrew|Aramaic|Syriac|Akkadian|Phoenician|Punic|Egyptian|Coptic|Amharic|Ge'ez|Semitic|Maltese|Hausa|Somali|Berber|Ugaritic|Mandaic/],
  ["East & Southeast Asian", /Chinese|Mandarin|Cantonese|Hokkien|Teochew|Hakka|Japanese|Korean|Ainu|Okinawan|Vietnamese|Thai|Lao|Khmer|Burmese|Tibetan|Dzongkha|Manchu|Mongol|Malay|Indonesian|Javanese|Tagalog|Filipino|Cebuano|Ilocano|Malagasy|Austronesian|Polynesian|Hawaiian|Maori|Māori|Samoan|Tongan|Tahitian|Fijian|Manipuri/],
  ["Uralic, Turkic & Caucasian", /Finnish|Estonian|Hungarian|Uralic|Finnic|Sami|Turkish|Turkic|Tatar|Kazakh|Kyrgyz|Uyghur|Uzbek|Azerbaijani|Chuvash|Bashkir|Georgian|Kartvelian|Basque|Etruscan|Sumerian|Elamite|Hurrian/],
  ["Dravidian", /Tamil|Telugu|Kannada|Malayalam|Tulu|Dravidian/],
  ["Americas", /Nahuatl|Quechua|Aymara|Guarani|Tupi|Nheengatu|Taino|Arawak|Carib|Maya|Cree|Ojibwe|Algonquian|Powhatan|Massachusett|Narragansett|Unami|Munsee|Abenaki|Dakota|Lakota|Navajo|Hopi|Inuktitut|Greenlandic|Aleut|Choctaw|Creek|Cherokee|Mohawk|Seneca|Ottawa|Menominee|Lenape|Mi'kmaq|Wampanoag|Mohegan|Halkomelem|Lushootseed|Yupik|Iñupiaq|Inupiaq|Chinook|Lokono/],
  ["African", /Swahili|Zulu|Xhosa|Yoruba|Igbo|Wolof|Akan|Twi|Kongo|Kimbundu|Tswana|Sotho|Shona|Bantu|Luganda|Kikuyu|Lingala|Ewe|Fula/],
  ["Australian & Pacific", /Dharug|Wiradjuri|Nyunga|Nyungar|Kaurna|Pitjantjatjara|Warlpiri|Yolŋu|Guugu|Tok Pisin|Bislama|Australian/],
  ["Other", /./],
];
const famIndex = (lang) => { for (let i = 0; i < FAMILIES.length; i++) if (FAMILIES[i][1].test(lang)) return i; return FAMILIES.length - 1; };

// ---- language → approximate year of the stage (for the radius) ---------------
const ERA = {
  "Proto-Indo-European": -4000, "Proto-Indo-Iranian": -2500, "Proto-Hellenic": -2000, "Proto-Italic": -1000,
  "Proto-Celtic": -800, "Proto-Germanic": -300, "Proto-West Germanic": 200, "Proto-Slavic": 500, "Proto-Balto-Slavic": -1000,
  "Proto-Semitic": -3500, "Proto-Iranian": -1500, "Proto-Brythonic": 300, "Proto-Turkic": -500, "Proto-Bantu": -1000,
  "Mycenaean Greek": -1400, "Ancient Greek": -450, "Doric Greek": -450, "Koine Greek": -100, "Hellenistic Greek": -100, "Byzantine Greek": 900, "Greek": 1900,
  "Old Latin": -300, "Latin": -50, "Vulgar Latin": 300, "Late Latin": 400, "Ecclesiastical Latin": 600, "Medieval Latin": 1000,
  "Early Medieval Latin": 700, "Renaissance Latin": 1500, "New Latin": 1650, "Anglo-Latin": 1200,
  "Old English": 850, "Middle English": 1300, "Early Modern English": 1600, "English": 2000, "Scots": 1700, "Middle Scots": 1500,
  "Old French": 1100, "Old Northern French": 1100, "Anglo-Norman": 1150, "Norman": 1300, "Middle French": 1450, "French": 1800,
  "Old Norse": 1000, "Old High German": 900, "Middle High German": 1200, "German": 1800, "Old Dutch": 900, "Middle Dutch": 1300,
  "Dutch": 1800, "Old Saxon": 850, "Middle Low German": 1300, "Low German": 1800, "Frankish": 500, "Old Frankish": 500, "Gothic": 350,
  "Old Frisian": 1200, "West Frisian": 1900,
  "Sanskrit": -1000, "Prakrit": 0, "Pali": -200, "Avestan": -800, "Old Persian": -500, "Middle Persian": 500, "Classical Persian": 1100, "Persian": 1850,
  "Arabic": 900, "Classical Syriac": 500, "Hebrew": -300, "Biblical Hebrew": -600, "Aramaic": -300, "Akkadian": -2000, "Sumerian": -2600,
  "Egyptian": -2000, "Coptic": 300, "Phoenician": -900, "Punic": -300, "Etruscan": -500,
  "Old Irish": 800, "Middle Irish": 1100, "Old Italian": 1300, "Old Spanish": 1200, "Old Occitan": 1150, "Old Portuguese": 1250,
  "Hittite": -1500, "Luwian": -1300, "Hurrian": -1500, "Urartian": -750, "Elamite": -1500, "Ugaritic": -1300, "Lydian": -500, "Lycian": -400,
  "Phrygian": -600, "Thracian": -400, "Illyrian": -200, "Ancient Macedonian": -400, "Venetic": -400, "Oscan": -300, "Umbrian": -300, "Faliscan": -400,
  "Gaulish": -100, "Transalpine Gaulish": -100, "Celtiberian": -100, "Hispano-Celtic": -100, "Ancient Ligurian": -300, "Early Brythonic": 300, "Brythonic": 500, "Pictish": 600, "Cumbric": 900,
  "Archaic Latin": -500, "Contemporary Latin": 1950, "Cretan Ancient Greek": -450, "Ionic Greek": -450, "Medieval Greek": 1200,
  "Lombardic": 700, "Burgundian": 450, "Vandalic": 450, "Suevic": 450, "Hunnic": 440, "Mozarabic": 1000, "Church Slavonic": 1200,
  "Demotic Egyptian": -400, "Late Egyptian": -1200, "Sahidic Coptic": 400, "Fayyumic Coptic": 400, "Meroitic": 0, "Ge'ez": 500, "Old South Arabian": -600,
  "Imperial Aramaic": -500, "Hatran Aramaic": 150, "Nabataean Aramaic": 0, "Jewish Babylonian Aramaic": 500, "Mandaic": 500, "Mishnaic Hebrew": 100, "Medieval Hebrew": 1100, "Andalusian Arabic": 1100,
  "Old Median": -600, "Old Iranian": -800, "Middle Iranian": 300, "Parthian": 100, "Bactrian": 300, "Sogdian": 700, "Tocharian": 700, "Chagatai": 1500, "Ottoman Turkish": 1600, "Old Anatolian Turkish": 1300, "Old Turkic": 800, "Old Armenian": 450, "Old Georgian": 600,
  "Ashokan Prakrit": -250, "Sauraseni Prakrit": 300, "Maharastri Prakrit": 300, "Old Tamil": 0, "Old Hindi": 1300, "Middle Hindi": 1500, "Old Javanese": 1000, "Old Khmer": 800, "Old Tibetan": 750, "Classical Tibetan": 1100,
  "Classical Nahuatl": 1550, "Classical Quechua": 1550, "Classical Guarani": 1650, "Old Tupi": 1550, "Taíno": 1500, "Classical Malay": 1500, "Old Malay": 800, "Classical Mongolian": 1650, "Middle Mongol": 1250, "Old Korean": 800, "Middle Korean": 1450,
  "Old Prussian": 1400, "Old Lithuanian": 1600, "Old Polish": 1400, "Old Czech": 1300, "Old Slovak": 1300, "Old Hungarian": 1200, "Old Ruthenian": 1500, "Old Swedish": 1350, "Old Danish": 1300, "Old Lombard": 1250, "Old Venetan": 1300, "Old Provençal": 1150, "Old Catalan": 1250, "Old Galician-Portuguese": 1250, "Old Gujarati": 1300, "Old Marathi": 1200, "Old Bengali": 1100,
  "Proto-Norse": 300, "Proto-Romance": 200, "Proto-Anglo-Frisian": 400, "Proto-Dravidian": -2500, "Proto-Japonic": -300, "Proto-Koreanic": -300, "Proto-Austronesian": -3000, "Proto-Malayo-Polynesian": -2000, "Proto-Oceanic": -1300, "Proto-Polynesian": -500, "Proto-Nuclear Polynesian": 0, "Proto-Eastern Polynesian": 700, "Proto-Malayic": 0,
  "Proto-Sino-Tibetan": -4000, "Proto-Uralic": -3000, "Proto-Finno-Ugric": -2500, "Proto-Finnic": -300, "Proto-Sami": 0, "Proto-Algonquian": -1000, "Proto-Common Turkic": 0, "Proto-Oghuz": 700, "Proto-Mongolic": 1200, "Proto-Nahuan": 500, "Proto-Uto-Aztecan": -2500, "Proto-Afroasiatic": -9000, "Proto-West Semitic": -2800, "Proto-New Indo-Aryan": 1000, "Proto-Tupi-Guarani": 0, "Proto-Austroasiatic": -2000, "Proto-Inuit": 1000,
  "Old East Slavic": 1100, "Old Church Slavonic": 900, "Middle Chinese": 700, "Old Chinese": -800, "Old Japanese": 750,
};
function eraOf(l) {
  if (ERA[l] !== undefined) return ERA[l];
  if (/^Proto-/.test(l)) return -1500;
  if (/^Pre-/.test(l)) return -1500;
  if (/^(?:Ancient|Classical|Biblical) /.test(l)) return -200;
  if (/^Old /.test(l)) return 1000;
  if (/^(?:Middle|Medieval) /.test(l)) return 1350;
  if (/^Late Middle /.test(l)) return 1450;
  if (/Latin$/.test(l)) return 800;
  return 1850; // modern languages, cited at their present form
}

// ---- load nodes ------------------------------------------------------------------
const { tidyText } = require("./lexeme-lib.js"), MARKED = /please verify|^Template:|\[\[|\]\]|\[(?:script needed|Term\?)\]|(?:Wikipedia){2,}|\[\[File:|`lsqb`|\{\{|\(This etymology is missing/;   // what the dictionary's editors leave for each other
const recs = new Map();
for (const f of fs.readdirSync(GDIR)) {
  if (!/^[0-9a-f]{2}\.json$/.test(f)) continue;
  const j = JSON.parse(fs.readFileSync(path.join(GDIR, f), "utf8"));
  for (const k in j) { const r = j[k]; if (r.x && MARKED.test(r.x)) r.x = tidyText(r.x); if (r.g && MARKED.test(r.g)) r.g = tidyText(r.g); if (r.sn) for (const q of r.sn) q[1] = q[1].map((g) => (typeof g === "string" ? (MARKED.test(g) ? tidyText(g) : g) : g.map((h) => (MARKED.test(h) ? tidyText(h) : h)))).filter((g) => (typeof g === "string" ? g : g[g.length - 1])); recs.set(k, r); }
}
const db = new DatabaseSync(path.join(ROOT, "rootwork.sqlite"), { readOnly: true });
const CAPS = JSON.parse(fs.readFileSync(path.join(GDIR, "caps.json"), "utf8"));
for (const { word } of db.prepare("select word from words").all()) {
  const k = "English|" + word;
  if (!recs.has(k)) recs.set(k, { l: "English", t: word, hw: 1, ...(CAPS[word] ? { cap: CAPS[word] } : {}) });
}
const keys = [...recs.keys()];
const idx = new Map(keys.map((k, i) => [k, i]));
const N = keys.length;
const langs = []; const langId = new Map();
const lid = (l) => { if (!langId.has(l)) { langId.set(l, langs.length); langs.push(l); } return langId.get(l); };
lid("English");
const year = new Float64Array(N);
for (let i = 0; i < N; i++) year[i] = eraOf(recs.get(keys[i]).l);
process.stderr.write(`${N} nodes\n`);

// ---- primary parents ---------------------------------------------------------------
const KIND_W = { inh: 0, bor: 1, lbor: 1, der: 2, via: 2, cal: 3, cmp: 4, aff: 9 };
const KCODE = { inh: 0, bor: 1, lbor: 1, der: 2, via: 2, cal: 3, cmp: 4, aff: 4 };
const ekind = (u) => (KCODE[u[1]] ?? 2) | (u[3] === "d" ? 8 : 0) | (u[3] === "r" || u[3] === "s" ? 16 : 0);
const parent = new Int32Array(N).fill(-1);
const treeKind = new Uint8Array(N).fill(7);
const cross = [], crossKind = [], against = new Uint8Array(N);
const weak = new Uint8Array(N), others = new Map(); const carriedQ = new Uint8Array(N); let loops = 0, reseated = 0;   // weak: how far its source is only implied; others: the sources that didn't become the parent
let backwards = 0, affixRoots = 0, onlyEnding = 0;
// *-óm, *-tis: an ending of the reconstructed languages is grammar, however it is explained
const ending = (k) => /^\*?[-‐]/.test((recs.get(k).t || "").trim());
// the consonants of a reconstruction, in order: *h₂eltós is visibly built on *h₂el-, *kl̥h₁rós on *kelh₁-
const bones = (t) => String(t).replace(/\([^)]*\)/g, "").normalize("NFD").replace(/([kgKG])\u0301/g, "$1^").replace(/[\u0300-\u036f*\-‐]/g, "").replace(/#\d+$/, "").replace(/u/g, "w").replace(/i/g, "y").replace(/[aeoə]/gi, "");
const builtOn = (word, root) => { const r = bones(root); return r.length > 1 && bones(word).startsWith(r); };
let builtOnRoot = 0, namesakes = 0;
// An ending that is a word in disguise (-dō "put", -φάγος "eater", -graphie) carries the meaning of what it ends, unlike -tiō
// or -os: its line leads to a full word or a root. It keeps its place in that family, and words made with it belong there.
const disguised = new Map(), full = (k, n = 0) => {
  if (!ending(k)) return true; if (recs.get(k).l === "Proto-Indo-European") return false; if (disguised.has(k)) return disguised.get(k); disguised.set(k, false); if (n > 12) return false;
  const v = (recs.get(k).up || []).some((u) => idx.has(u[0]) && u[1] !== "aff" && u[3] !== "i" && full(u[0], n + 1)); disguised.set(k, v); return v;
};
// words that only place what they stand before (dē + līberō, ad + iūstus, cum + cor)
const PLACES = new Set("a ab abs ad de e ex in con cum per pro prae contra super sub inter trans ob post ante extra ultra par pour sur sous en à outre al alla allo di del della da".split(" ")), places = (k) => /^(?:Latin|Old French|Middle French|French|Italian|Spanish|Vulgar Latin|Late Latin|Medieval Latin)$/.test(recs.get(k).l) && PLACES.has(String(recs.get(k).t).normalize("NFD").replace(/[\u0304\u0306]/g, "").normalize("NFC").toLowerCase());
const prefix = (k) => /[-‐]$/.test((recs.get(k).t || "").trim()) && recs.get(k).l !== "Proto-Indo-European";
for (let i = 0; i < N; i++) {
  // a source is not younger than what came from it, with one exception: languages borrow from their contemporaries and
  // Latin and Arabic were written for centuries, so a borrowing the word's own entry (or its source's) states stands
  // whatever the dates (German Zoom ← English zoom). A later "parent" that is inherited, or that was only pieced
  // together from other entries, is a mis-joined citation (an Old French form above a Proto-Indo-European root).
  const all = (recs.get(keys[i]).up || []).filter((u) => idx.has(u[0])), later = (u) => year[idx.get(u[0])] > year[i] + 150 && !(u[3] === "i" && (u[1] === "bor" || u[1] === "der") && year[i] >= 1000 && year[idx.get(u[0])] >= 1800 && year[idx.get(u[0])] <= 1850 && !recs.get(keys[i]).l.endsWith(recs.get(u[0]).l) && !/Latin|Greek/.test(recs.get(keys[i]).l));   // Middle French desastre is from an Italian word given in its present form
  const up = all.filter((u) => !later(u) || (u[1] !== "inh" && (!u[3] || u[3] === "d")))
    // and what other entries imply about a form of the oldest language (unless it is plainly built on the root they name), or the parts they give for a word that has its own entry, isn't its history
    .filter((u) => u[3] !== "i" || !((recs.get(keys[i]).l === "Proto-Indo-European" && !(recs.get(u[0]).l === "Proto-Indo-European" && builtOn(recs.get(keys[i]).t, recs.get(u[0]).t) && ++builtOnRoot)) || (recs.get(keys[i]).e && (u[1] === "aff" || u[1] === "cmp"))));
  // what a list elsewhere says gives way to the word's own text where that means a namesake (*bʰunégti is of *bʰewg- "enjoy", not *bʰewg- "flee"); and an adverb
  // with a page of its own isn't made from a root it doesn't resemble because it is named among that root's compounds (*úd under *tenh₂-)
  { const me = recs.get(keys[i]), mineOwn = up.filter((u) => !u[3]); for (let j = up.length - 1; j >= 0; j--) { const u = up[j]; if (u[3] !== "d") continue; const r = recs.get(u[0]);
    if (mineOwn.some((q) => q[0] !== u[0] && recs.get(q[0]).l === r.l && recs.get(q[0]).t === r.t) || (me.l === "Proto-Indo-European" && me.e && r.l === me.l && !builtOn(me.t, r.t) && !builtOn(r.t, me.t) && bones(me.t)[0] !== bones(r.t)[0])) { up.splice(j, 1); namesakes++; } } }
  backwards += all.length - up.length;
  // an affix (-tis, -ālis, com-) is a building block, not a descendant: it heads its own family,
  // so a shared ending never chains unrelated roots together; its links stay as cross-links
  // A prefix or combining form that means something (hydro-) keeps its place in its family, except a Proto-Indo-European
  // root, whose hyphen only says it is one: roots built on roots would run half the language together.
  const t = recs.get(keys[i]).t || "";
  if ((ending(keys[i]) && !full(keys[i])) || (recs.get(keys[i]).l === "Proto-Indo-European" && /[-‐]$/.test(t.trim()))) { for (const u of up) { cross.push(i, idx.get(u[0])); crossKind.push(ekind(u)); } affixRoots++; continue; }
  if (process.env.UPS && process.env.UPS.split(",").includes(keys[i])) process.stderr.write(`ups ${keys[i]} ${year[i]}: ${JSON.stringify(all)} kept ${up.length} years ${all.map((u) => year[idx.get(u[0])])}\n`);
  if (!up.length) continue;
  // nor does a word come from its ending: with nothing else known of it, it stands alone, linked to the ending
  if (up.every((u) => ending(u[0]) && !full(u[0]))) { for (const u of up) { cross.push(i, idx.get(u[0])); crossKind.push(ekind(u)); } onlyEnding++; continue; }
  // the nearest source stands as the parent: a root named only as the far end of the line comes after it
  let best = 0; const affix = ending(keys[i]) || prefix(keys[i]);
  // a loan-translation copies a foreign word's pattern in words of its own: it stands with those (concipiō with capiō, not under συλλαμβάνω)
  const own = up.some((u) => u[1] === "cmp" && !prefix(u[0]) && !ending(u[0]));
  // what its own text says comes before what a list elsewhere says: Latin ratus is of reor, not of the Germanic word for rat
  const said = up.some((u) => !u[3] && u[1] !== "cmp" && u[1] !== "aff" && u[1] !== "cal");
  // prae + parō: a preposition doing a prefix's work is not what the word is made of
  const far = (u) => (u[1] === "cmp" && (/#form$/.test(u[0]) || (recs.get(u[0]).up || []).some((q) => q[3] === "f") && /\bpast participle\b/.test(recs.get(u[0]).g || "")) && recs.get(keys[i]).l === "English" && t.length > recs.get(u[0]).t.length && t.endsWith(recs.get(u[0]).t) ? -1.5 : 0) + (ending(u[0]) ? (full(u[0]) ? 6 : 50) : u[1] === "cmp" && !affix && places(u[0]) ? 4.6 : u[1] === "cmp" && !affix && idx.has(u[0].replace(/(#.*)?$/, "-")) && String(recs.get(keys[i]).t).startsWith(recs.get(u[0]).t.slice(0, 2)) ? 4.5 : !affix && prefix(u[0]) ? 9 : u[1] === "cal" && own ? 8 : u[1] === "aff" && !ending(u[0]) && recs.get(u[0]).l === "Proto-Indo-European" ? 3.9 : KIND_W[u[1]] ?? 5) + (u[3] === "r" ? 5 : 0) + (later(u) && u[3] === "d" ? 3 : 0) + (u[3] === "d" && said ? 2.5 : 0) + (u[3] === "d" && !recs.get(keys[i]).e && up.some((q) => q[3] === "i" && q[1] !== "cmp" && q[1] !== "aff") ? 2.5 : 0);   // and what the words that come from it say of it
  for (let j = 1; j < up.length; j++) if (far(up[j]) < far(up[best])) best = j;
  against[i] = later(up[best]) ? 1 : 0;
  parent[i] = idx.get(up[best][0]); treeKind[i] = ekind(up[best]); weak[i] = up[best][3] === "i" ? 2 : treeKind[i] & 24 ? 1 : 0;
  if (up.length > 1) others.set(i, up.filter((u, j) => j !== best).sort((a, b) => far(a) - far(b)));
}
// A compound whose descendants kept only its second part goes on from that one: orange is by way of melarancia, "apple" + arancia, and is arancia
{ const kidsOf = new Map(); for (let i = 0; i < N; i++) if (parent[i] >= 0) { const a = kidsOf.get(parent[i]); if (a) a.push(i); else kidsOf.set(parent[i], [i]); }
  const cons = (i) => recs.get(keys[i]).t.normalize("NFD").toLowerCase().replace(/[^\p{L}]|[aeiouyæœ]/gu, "").replace(/[cgqkjx]/g, "k").replace(/(.)\1/g, "$1"), got = []; let n = 0;
  for (let i = 0; i < N; i++) { if ((treeKind[i] & 7) !== 4 || !others.has(i)) continue; const alt = others.get(i).filter((u) => u[1] === "cmp" && !ending(u[0]) && !prefix(u[0])); if (alt.length !== 1 || !kidsOf.has(i)) continue;
    const A = cons(parent[i]), j = idx.get(alt[0][0]), B = cons(j); if (B.length < 3 || A.length < 2) continue; const words = []; const q = [[i, 0]]; for (const [x, d] of q) if (d < 3) for (const c of kidsOf.get(x) || []) { q.push([c, d + 1]); const r = recs.get(keys[c]); if (!/[\s'’-]/.test(r.t)) words.push(r.l === recs.get(keys[j]).l ? "" : cons(c)); }
    if (words.length && words.every((w) => w.length > 1 && w[0] !== A[0] && (w === B || (w.length >= 3 && (B.startsWith(w) || w.startsWith(B)))))) { others.set(i, others.get(i).filter((u) => u !== alt[0]).concat([(recs.get(keys[i]).up || []).find((u) => u[0] === keys[parent[i]])])); parent[i] = j; treeKind[i] = ekind(alt[0]); n++; got.push(recs.get(keys[i]).t); } }
  process.stderr.write(`${n} compounds go on from the part that lived on: ${got.slice(0, 30).join(" ")}\n`); }
for (let i = 0; i < N; i++) { // break cycles: only a node ON the loop loses a parent (a node whose line
  // merely runs into a loop keeps its own); within the loop, cut an edge from a Descendants tree or an
  // inferred one if there is one, else one against the dates, else this node's
  const seen = new Set([i]); let x = parent[i];
  while (x >= 0) {
    if (x === i) {
      const loop = [i]; for (let y = parent[i]; y !== i; y = parent[y]) loop.push(y);
      // which word gives way: one whose source is only implied, then one placed by a list of descendants, then one against
      // the dates; between equals, one that names another source which doesn't lead back here, else one without a text
      const free = (y) => (others.get(y) || []).findIndex((u) => { if ((ending(u[0]) && !full(u[0])) || (u[1] === "cmp" && (treeKind[y] & 7) !== 4)) return false; for (let z = idx.get(u[0]), n = 0; z >= 0 && n < 200; z = parent[z], n++) if (z === y) return false; return true; });
      const tier = [(y) => weak[y] === 2, (y) => weak[y], (y) => against[y], () => true].map((f) => loop.filter(f)).find((l) => l.length);
      const cut = tier.find((y) => free(y) >= 0) ?? tier.find((y) => !recs.get(keys[y]).x) ?? tier[0], rest = others.get(cut) || [];
      const j = free(cut), was = parent[cut], wasKind = treeKind[cut]; loops++;
      if (j >= 0) { const u = rest.splice(j, 1)[0]; parent[cut] = idx.get(u[0]); treeKind[cut] = ekind(u); weak[cut] = u[3] === "i" ? 2 : treeKind[cut] & 24 ? 1 : 0; reseated++; } else { parent[cut] = -1; treeKind[cut] = 7; weak[cut] = 0; }
      cross.push(cut, was); crossKind.push(wasKind); break;
    }
    if (seen.has(x)) break;
    seen.add(x); x = parent[x];
  }
}
for (const [i, rest] of others) for (const u of rest) { cross.push(i, idx.get(u[0])); crossKind.push(ekind(u)); }
// ---- which of the words so spelled --------------------------------------------------------------------
// *aiks "oak" goes back to *h₂eyǵ-, and two roots are spelled so, "goat" and "oak". Where a form's own page doesn't say which it means,
// the words that come from it and name the root with its meaning decide.
{
  const bareKey = (k) => k.replace(/#.*$/, ""), votes = new Map(); let turned = 0; const got = [];
  for (let i = 0; i < N; i++) { const told = recs.get(keys[i]).told; if (!told) continue;
    const want = new Map(told.filter((k) => idx.has(k)).map((k) => [bareKey(k), k])), twice = new Set(told.map(bareKey)).size < told.length; if (twice) continue;
    for (let c = i, n = 0; parent[c] >= 0 && n < 30; c = parent[c], n++) { const pk = keys[parent[c]], w = want.get(bareKey(pk)); if (!w || (treeKind[c] & 7) === 4) continue; let m = votes.get(c); if (!m) votes.set(c, (m = new Map())); m.set(w, (m.get(w) || 0) + 1); } }
  for (const [c, m] of votes) { const was = keys[parent[c]]; if (m.size > 1 || m.has(was)) continue; const [to] = [...m.keys()];   // all of one mind
    const say = recs.get(keys[c]).x || "", above = parent[parent[c]]; if (/#form$/.test(to) || recs.get(keys[c]).hw || (above >= 0 && say.includes(recs.get(keys[above]).t.replace(/^\*/, "")))) continue;   // its own text goes on to where that one comes from
    const j = idx.get(to);
    if ((recs.get(keys[c]).told || []).includes(was)) continue;
    let loop = false; for (let z = j, n = 0; z >= 0 && n < 200; z = parent[z], n++) if (z === c) loop = true; if (loop) continue;
    const r = recs.get(keys[c]), u = (r.up || []).find((q) => q[0] === was); if (u && !(r.up || []).some((q) => q[0] === to)) u[0] = to;
    parent[c] = j; turned++; if (turned % 9 === 1) got.push(`${keys[c]} ← ${to}, not ${was}`); }
  process.stderr.write(`${turned} forms moved to the namesake their descendants mean: ${got.slice(0, 40).join("; ")}\n`);
}
// ---- lines that stop short ---------------------------------------------------------------------------
// Often the last form on a line has no entry, or one that says nothing of its history, while the words that come from it do say where
// it came from. (a) The next step back their texts name after it, the one most of them name; (b) failing that, for a form
// with no text at all: the older forms of the word its descendant is built on (Middle French national, beside English
// nation + -al, stands under Old French nacion). An entry that calls its word's origin unknown is taken at its word.
{
  const line = (i) => { const l = [i]; for (let x = parent[i], n = 0; x >= 0 && n < 200; x = parent[x], n++) l.push(x); return l; };
  const OPEN = /\b(?:explanations|theories|hypothes[ei]s|perhaps|possibly|unknown|uncertain|obscure|unclear|disputed|imitative|onomatop)/i, NAMESNONE = /^(?:(?:Inherited|Borrowed|Learned borrowing|Derived) )?(?:[Ff]rom )?(?:(?:Old|Middle|Ancient|Late|Medieval|Vulgar|New|High|Low|Early|Classical)[ -])*\p{Lu}[\p{L}-]+\.?$/u,   // "Old French.": says nothing of a source
    stated = (i) => { const x = recs.get(keys[i]).x; return x && x.length < 48 && NAMESNONE.test(x) ? "" : x || told0(i); }, told0 = (i) => (recs.get(keys[i]).st === 2 ? "unknown" : recs.get(keys[i]).st ? "said" : "");
  // the word a form is built on must be that form's own kin: nation for national, not zebra for donkey (by way of zonkey)
  const frame = (i) => recs.get(keys[i]).t.normalize("NFD").toLowerCase().replace(/þ|ð/g, "th").replace(/ph/g, "f").replace(/sch|sc|sh/g, "s").replace(/ck|[cqx]/g, "k").replace(/gh|ȝ|ġ/g, "g").replace(/[^\p{L}]|[aeiouyjæœ]/gu, "").replace(/(.)\1/g, "$1");
  const holds = (x, y) => x.length > 1 && y.length > 1 && (x.includes(y) || y.includes(x)), kin = (a, b) => { const x = frame(a), y = frame(b); return holds(x, y) || holds(x.replace(/w/g, ""), y.replace(/w/g, "")) || recs.get(keys[a]).t.slice(0, 3) === recs.get(keys[b]).t.slice(0, 3); };
  const bare = (i) => recs.get(keys[i]).t.normalize("NFD").replace(/[^\p{L}]/gu, "").toLowerCase();
  // *rādan and *rādāri, sellan and sellere: the same consonants once the ending of the verb is off
  const cons = (w) => w.replace(/[aeiouyæœø]/g, "").replace(/(.)\1/g, "$1"), sameStem = (a, b) => { const x = cons(bare(a).replace(/(?:j?ana|i?j?an|on|en)$/, "")), y = cons(bare(b)); return x.length > 1 && y.startsWith(x) && bare(a)[0] === bare(b)[0]; };
  // ποιητής and poētria: Greek read in our letters
  const GR = { β: "b", γ: "g", δ: "d", ζ: "z", θ: "th", κ: "k", λ: "l", μ: "m", ν: "n", ξ: "ks", π: "p", ρ: "r", σ: "s", ς: "s", τ: "t", φ: "f", χ: "k", ψ: "ps" }, latin = (i) => cons([...frame(i)].map((ch) => GR[ch] ?? (/[α-ω]/.test(ch) ? "" : ch)).join("")), sameSound = (a, b) => { const x = latin(a).replace(/s$/, ""), y = latin(b); return x.length > 1 && y.startsWith(x); };
  const words = new Map(), speaks = (t, c) => { let w = words.get(t); if (!w) words.set(t, (w = new Set((stated(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/\p{L}+/gu)) || []))); const b = bare(c); return b.length > 1 && w.has(b); };
  // Germanic, Romance: a silent form isn't handed a source from the other side by one word that comes after both (frāht from frangō, aggravātus from *grabą)
  const side = (i) => { const l = recs.get(keys[i]).l; return /Latin|French|Italic$|Italian|Spanish|Portuguese|Occitan|Catalan|Norman/.test(l) ? 1 : /German|English|Norse|Dutch|Frankish|Saxon|Frisian|Scots|Gothic|Danish|Swedish|Norwegian|Icelandic/.test(l) ? 2 : 0; }, across = (t, c) => side(t) && side(c) && side(t) !== side(c) && !/English|Scots/.test(recs.get(keys[t]).l);   // English takes from both
  const lead = (i) => frame(i).slice(0, 1); let alone = 0; const TR = process.env.TRACEX;
  let extended = 0, borrowedFrom = 0; const seen = new Set();
  const TC = process.env.TRACEC;
  // a word that comes straight from it says nobody knows where it came from (aequus, "of unknown origin", under *aikʷos)
  const unknown = new Uint8Array(N); for (let i = 0; i < N; i++) { const t = parent[i]; if (t >= 0 && !recs.get(keys[t]).x) { const r = recs.get(keys[i]); if (r.x && /\b(?:of|origin(?:s| is)?|etymology(?: is)?)\s+(?:further\s+)?(?:unknown|uncertain|obscure|unclear|disputed)\b/i.test(r.x.split(/\.\s/)[0].slice(0, 200)) && !(r.up || []).some((u) => u[0] !== keys[t] && (!u[3] || u[3] === "r"))) for (let q = t, k = 0; q >= 0 && k < 6 && !recs.get(keys[q]).x; q = parent[q], k++) unknown[q] = 1; } }
  // medieval neighbours: Old French estayer from Middle Dutch staeye, Anglo-Norman enginour with Old French engigneor, whose dates here are only their languages'
  const neighbours = (s, t) => year[s] >= 1000 && year[s] <= 1500 && year[t] >= 1000 && year[t] <= 1500 && recs.get(keys[s]).l !== recs.get(keys[t]).l && !(year[s] > year[t] && side(s) === side(t)) && !/English|Scots/.test(recs.get(keys[t]).l) && !recs.get(keys[t]).e && parent[s] >= 0 && kin(s, t) && !line(s).includes(t);
  const named = (a, b) => recs.get(keys[a]).l.replace(/^Biblical /, "") === recs.get(keys[b]).l.replace(/^Biblical /, "") && recs.get(keys[a]).t.replace(/^\*/, "") === recs.get(keys[b]).t.replace(/^\*/, "");
  for (let round = 0; round < 4; round++) { const doubts = new Map(), said = new Map();   // how many of the texts that name a further step say "perhaps" of it
    const roots = new Map(); const votes = new Map(); const vote = (t, c, w) => { let m = votes.get(t); if (!m) votes.set(t, (m = new Map())); m.set(c, (m.get(c) || 0) + w); };
    for (let i = 0; i < N; i++) {
      const r = recs.get(keys[i]), l = line(i), t = l[l.length - 1];
      let settled = false; const T = recs.get(keys[t]); if (T.e && stated(t) && (T.up || []).every((u) => ending(u[0]) || prefix(u[0])) && !/^(?:cognate|compare|see|doublet|akin|related)\b/i.test(stated(t)) && !OPEN.test(stated(t).slice(0, 160))) settled = true;   // it says where it comes from: only a source it names itself is taken
      if (t === i || year[t] <= -3000 || ending(keys[t]) || prefix(keys[t]) || places(keys[t]) || seen.has(t) || unknown[t]) continue; const open = OPEN.test(stated(t).slice(0, 160));   // where its own page can't say, a text that does is followed as a "perhaps"
      const on = new Set(l), steps = (r.line || []).map((k) => idx.get(k)).filter((j) => j !== undefined);
      let last = -1; steps.forEach((s, k) => { if (on.has(s)) last = k; });
      // a compound's text goes on to its other half: café au lait to lac
      const c = last < 0 || (r.up || []).filter((u) => u[1] === "cmp").length > 1 || /\S\s+\S/.test(r.t) ? undefined : steps.slice(last + 1).find((s) => !on.has(s) && !ending(keys[s]) && (year[s] < year[t] - 50 || neighbours(s, t) || (open && year[s] <= year[t] && recs.get(keys[s]).l === recs.get(keys[t]).l && kin(s, t) && bare(s) !== bare(t))));
      // its own entry names the root besides the form between (gradus: *graðus, *gʰredʰ-): the form between is of that root
      const beyond = c === undefined && parent[i] === t && !/\s/.test(r.t) && /^Proto-/.test(recs.get(keys[t]).l) && !(r.up || []).some((u) => u[1] === "cmp") ? (r.up || []).filter((u) => (!u[3] || u[3] === "r") && u[0] !== keys[t] && idx.has(u[0]) && recs.get(u[0]).l === "Proto-Indo-European" && !ending(u[0]) && !on.has(idx.get(u[0]))) : [];
      if (beyond.length === 1 && year[idx.get(beyond[0][0])] < year[t] - 50) { const c0 = idx.get(beyond[0][0]); if (!roots.has(t)) roots.set(t, c0); const k = t + ">" + c0; said.set(k, (said.get(k) || 0) + 1); if (beyond[0][4] || open) doubts.set(k, (doubts.get(k) || 0) + 1); continue; }
      if (c !== undefined && l.some((q) => named(q, c))) continue;   // יְהוּדָה doesn't come from יְהוּדָה
      if (settled && (c === undefined || !speaks(t, c))) continue;
      if (c !== undefined && open && !speaks(t, c)) continue;   // testa, "unknown, perhaps from torreō", isn't from testis because English test names both
      if (c !== undefined) { if (open || (r.lq || []).includes(keys[c])) { const k = t + ">" + c; doubts.set(k, (doubts.get(k) || 0) + 1); } const kk = t + ">" + c; said.set(kk, (said.get(kk) || 0) + 1); vote(t, c, parent[i] === t && steps[last] === t ? 600 : 100);   // gradus, the word taken straight from it, knows better than a far descendant built with another word
        if ((TR && keys[t] === TR) || (TC && keys[c] === TC)) process.stderr.write(`trace ${keys[t]} ← ${keys[c]} says ${keys[i]}\n`); }
      else if ((!/[\s-]/.test(r.t) && (r.up || []).some((u) => u[3] === "f")) || ((!stated(t) || open || /^related to\b/i.test(stated(t))) && steps.every((s) => on.has(s) || recs.get(keys[s]).l === recs.get(keys[t]).l))) {
        const form = !/[\s-]/.test(r.t) && (r.up || []).find((u) => u[3] === "f" && idx.has(u[0]) && !on.has(idx.get(u[0])) && kin(idx.get(u[0]), t));   // men, whose own line ends at *manniz: the line of man
        const part = form || (/\S\s+\S/.test(r.t) || (treeKind[i] & 7) === 4 && (r.up || []).filter((u) => u[1] === "cmp").length > 1 ?   // Kannkind says nothing of kann by way of Kind; but birthday, whose own parent is ġebyrddæġ, goes on by way of birth
          undefined : (r.up || []).find((u) => u[1] === "cmp" && idx.has(u[0]) && !on.has(idx.get(u[0])) && (kin(idx.get(u[0]), t) || line(idx.get(u[0])).slice(1, 5).some((q) => kin(q, t) || sameStem(q, t) || (bare(q).length > 1 && bare(t).startsWith(bare(q))))))); if (!part) continue;
        const older = line(idx.get(part[0])).find((s) => year[s] < year[i] - 50 && year[s] <= year[t] && s !== t);
        // reader, "equivalent to read + -er": its old form *rādāri is of *rādan, as reader is of read (one word and an ending, handed down whole, and alike to the end)
        const grown = !form && parent[i] !== t && older !== undefined && (r.up || []).filter((u) => u[1] === "cmp").length === 1 && (r.up || []).some((u) => u[1] === "aff") && l.slice(0, -1).every((q) => (treeKind[q] & 7) !== 4) && (kin(older, t) || bare(t).startsWith(bare(older)) || sameStem(older, t));
        if ((open || (stated(t) && !/^related to\b/i.test(stated(t)))) && !form) continue;
        if (older !== undefined && (form || grown || parent[i] === t) && (!form || kin(older, t)) && !across(t, older)) { vote(t, older, form ? 50 : 1); if (TC && keys[older] === TC) process.stderr.write(`trace ${keys[t]} ← ${keys[older]} by ${keys[i]} (${part[0]})\n`); }
      }
    }
    let now = 0;
    // the root a direct descendant names besides the form between: only where no text gives a nearer step, or none that leads to that root
    for (const [t, r0] of roots) { const m = votes.get(t); if (!m) { votes.set(t, new Map([[r0, 600]])); continue; } const via = [...m.keys()].filter((c) => line(c).includes(r0)); if (via.length) for (const c of via) m.set(c, m.get(c) + 600); else if (Math.max(...m.values()) < 600) m.set(r0, 600); }
    for (const [t, m] of votes) {
      const [c, w] = [...m].sort((a, b) => b[1] - a[1] || year[b[0]] - year[a[0]])[0]; if (line(c).includes(t)) { seen.add(t); continue; }
      // one text alone, and nothing alike in the two forms: more likely its sentence turned to another word (latte: … from قَهْوَة … lac)
      if (/^(?:Middle|Old) English$/.test(recs.get(keys[c]).l) && !/English|Scots/.test(recs.get(keys[t]).l)) { seen.add(t); alone++; continue; }   // an English word's line isn't its French, German or Dutch source's: refrescher isn't from fersċ
      if (recs.get(keys[t]).e && /^(?:English|French|German)$/.test(recs.get(keys[t]).l) && !kin(t, c)) { seen.add(t); alone++; continue; }
      if (w < 200 && across(t, c) && !neighbours(c, t)) { seen.add(t); alone++; continue; }
      if (w === 100 && year[c] > -2500 && !kin(t, c) && lead(t) !== lead(c)) { seen.add(t); alone++; continue; }
      parent[t] = c; treeKind[t] = 2 | 16; weak[t] = 2; now++; { const k = t + ">" + c; if ((doubts.get(k) || 0) * 2 >= (said.get(k) || 1e9)) carriedQ[t] = 1; } if (w >= 100) extended++; else borrowedFrom++;
    }
    if (!now) break;
  }
  // An inflected form whose own line still ends in another family (said ← seide ← sǣde, and no further; paid, by way of a
  // namesake, among the pagans) stands under its word. Forms of another stem (went, better, people) keep their own line.
  let gathered = 0;
  const alike = new Map(); for (let i = 0; i < N; i++) { const r = recs.get(keys[i]); if (r.l === "English") { const x = alike.get(r.t); if (x) x.push(i); else alike.set(r.t, [i]); } }
  const bones = (s) => s.toLowerCase().replace(/[^\p{L}]/gu, "").replace(/(?:ing|ed|es|er|est|en|n|s|d|t)$/, "").replace(/[aeiouy]/g, "").replace(/(.)\1/g, "$1");
  for (let i = 0; i < N; i++) {
    const r = recs.get(keys[i]), ups = r.up || []; if (r.t === "people" || r.l !== "English") continue;
    // said outright, or by its parts: "equivalent to pay + -ed"
    const parts = ups.filter((u) => u[1] === "cmp" || u[1] === "aff"), f = ups.find((u) => u[3] === "f" && idx.has(u[0])) || (parts.length === 2 && parts[0][1] === "cmp" && /^English\|-(?:ed|ing|er|est|s|en|t|d)(?:#|$)/.test(parts[1][0]) && idx.has(parts[0][0]) ? parts[0] : null); if (!f) continue;
    if (ups.some((u) => !u[3] && u[1] === "der" && u[0] !== f[0] && recs.get(u[0]) && recs.get(u[0]).l === "English")) continue;   // abs, short for abstract, is not ab's plural
    if (ups.some((u) => !u[3] && /^(?:inh|bor|lbor|der)$/.test(u[1])) && !/(?:ed|ing|t|d|n)$/.test(r.t) && !/\b(?:plural|comparative|superlative|third-person|past|participle|form)\b/i.test(r.g || "")) continue;   // trigger isn't "more trig"
    const b = idx.get(f[0]), li = line(i), lb = line(b);
    if ((alike.get(recs.get(keys[b]).t) || []).some((j) => j !== i && line(j)[line(j).length - 1] === li[li.length - 1])) continue;   // already with a word so spelled (longing, with long "to desire")
    if (b === i || lb.includes(i) || li[li.length - 1] === lb[lb.length - 1]) continue;
    const x = r.t.toLowerCase(), y = recs.get(keys[b]).t.toLowerCase(); if (x[0] !== y[0] || !(x.slice(0, 3) === y.slice(0, 3) || (x.length < 5 && x.slice(0, 2) === y.slice(0, 2)) || bones(x) === bones(y))) continue;
    if (parent[i] >= 0) { cross.push(i, parent[i]); crossKind.push(treeKind[i]); }
    parent[i] = b; treeKind[i] = 2; gathered++;
  }
  process.stderr.write(`${gathered} inflected forms brought under their word\n`);
  process.stderr.write(`${alone} further steps left out: one text alone names them\n`);
  process.stderr.write(`${extended} lines carried further back by what their descendants' texts say, ${borrowedFrom} by the word a descendant is built on\n`);
}
process.stderr.write(`${namesakes} places in another word's list of descendants given up for what the word's own page says\n`);
process.stderr.write(`${loops} loops broken, ${reseated} of those words kept another source\n`);
process.stderr.write(`dropped ${backwards} links that ran backwards in time; ${affixRoots} endings and roots head their own families, ${onlyEnding} words have only an ending to go by\n`);
// A form with no entry of its own, and the words right under it that have one: if those that name its source mostly say "perhaps" of it, so does the map
// (Neapolitan pizza, whose Italian heir is "possibly related to" πίτα).
const doubtedBelow = new Set(); { const say = new Map(); for (let i = 0; i < N; i++) { const p = parent[i]; if (p < 0 || recs.get(keys[p]).e || parent[p] < 0) continue; const r = recs.get(keys[i]); if (!r.e) continue; const k = keys[parent[p]], u = (r.up || []).find((x) => x[0] === k && (!x[3] || x[3] === "r")), named = u || (r.line || []).includes(k); if (!named) continue; const v = say.get(p) || [0, 0]; v[(u && u[4]) || (r.lq || []).includes(k) ? 0 : 1]++; say.set(p, v); }
  for (const [p, v] of say) if (v[0] && v[0] >= v[1]) doubtedBelow.add(p); process.stderr.write(`${doubtedBelow.size} steps of forms without an entry marked by what the words under them say\n`); }
let CHIEF = [];
// Of the English points spelled alike (Spanish and spanish among them) one stands for the spelling: the word most people mean by it.
// What speaks for a point: how many words come from it, how many senses it has, being the first history on its page. The past of a
// common verb or an irregular plural (made, saw, mice) speaks with its word's weight, but not a form nobody would think of first
// (drug "past of drag", pen "plural of pan"). chief lists those that wouldn't be picked by the number of their descendants alone.
{
  const PAST = new Set(("made found sat sent said saw heard sold won spoke fed fell ate left felt kept lost met paid read led held told thought brought bought taught caught built spent stood understood began ran came became gave took got wore tore swore drove rode wrote rose woke broke froze stole chose flew grew knew threw drew blew shook hung dug stuck struck swung spun shone slept crept wept swept dealt meant leapt bent lent rang sang sank drank shrank swam hid slid bled bred fled sped shot fought sought lit laid done gone been was were had did has does is am are seen known given taken shown eaten beaten written driven broken spoken stolen chosen frozen worn torn sworn grown thrown drawn flown risen woken hidden bitten ridden forgotten forgot went lay " +
    "men women children feet teeth geese mice lice oxen dice pence people lives wives knives leaves wolves halves thieves shelves loaves calves selves better best worse worst more most less least further").split(" "));
  const rank = new Map(fs.readFileSync(path.join(ROOT, "review", "ranks.tsv"), "utf8").split("\n").slice(1).map((l) => l.split("\t")).map((c) => [c[0], +c[1]])), at = (w) => rank.get(w.toLowerCase()) || 1e6;
  const senses = (r) => r.ns || 0;
  const g = new Map(); for (let i = 0; i < N; i++) { const r = recs.get(keys[i]); if (r.l === "English" && (r.hw || r.e)) { const w = (r.cap || r.t).toLowerCase(), a = g.get(w); if (a) a.push(i); else g.set(w, [i]); } }
  const MEANT = { i: /speaker or writer/, can: /^To know how to/, sound: /^A sensation perceived/, sheet: /^Bedsheet/, bound: /^Obliged/, palm: /^The inner/, yard: /^A small, usually/, seal: /^A pinniped/, second: /^Number-two/,
    present: /^Relating to now/, fly: /^To travel through the air/, min: /^Abbreviation of minute/, po: /chamberpot/, fed: /^simple past/, tart: /open pie/, gull: /^A seabird/, quail: /game birds/, meal: /^Food/, scale: /^Part of an overlapping|mass or weight/,
    shed: /temporary structure/, tester: /administers a test/, lake: /landlocked/, hope: /feeling|belief|trust/i, mr: /of Mister/, harry: /given name/, rick: /given name/, mike: /given name|microphone/, ms: /^Title used/, cm: /centimet/, te: /solf/, pa: /father|Pennsylvania/i,
    duck: /aquatic birds/, dawn: /^The morning|^To begin to brighten/, bacteria: /^plural of/, democrat: /member or supporter of a democratic/i, bye: /^Goodbye/, thou: /^Nominative/, er: /hesitating/, auto: /automobile/, ascii: /^Acronym/, sub: /submarine/, linux: /operating system/, dna: /deoxyribo/, mag: /magazine/, pm: /p\.m\./, china: /East Asia/, sierra: /range/, auburn: /colour|color/, ben: /given name/,
    rose: /shrub of the genus Rosa/, wales: /constituent countries/, jordan: /river in West Asia|country/i, manchester: /metropolitan borough/, portland: /largest city in Oregon/, nelson: /surname/, simon: /New Testament|given name/, kent: /county/, troy: /ancient city/, lafayette: /marquis/, einstein: /Albert Einstein/, uk: /United Kingdom/, gps: /Global Positioning/, nato: /North Atlantic/, ai: /artificial intelligence/, pc: /personal computer|politically/, cd: /compact disc/,
    gale: /very strong wind/, drove: /^simple past/, scat: /singing|excrement/, bear: /omnivorous mammal/, bay: /body of water/, panic: /fear|fright/i, ad: /advertisement/ };   // checked by eye
  // a country or a capital outweighs the lacquer, leather or china named after it; a given name, a rare word spelled like it (ben "in", ron "heroin")
  const PLACE = /^(?:A|An|The) (?:(?:[\p{L}-]+ )*country|continent|capital(?: and largest)? city|state) (?:in|of|located|and)\b/u;
  const rare = (r) => (r.ne || 0) <= 3 && senses(r) <= 4;
  const chief = []; for (const [w, a] of g) { if (a.length < 2) continue; const rw = at(w);
    const score = (i) => { const r = recs.get(keys[i]), own = senses(r), first = !/#/.test(keys[i]);
      const plain = own || (r.ne || 0) ? Math.log2(1 + Math.min(32, r.ne || 0)) + 1.3 * Math.log2(1 + own) + (first && (own || /^\p{Lu}[\p{Lu}\d]+$/u.test(r.cap || r.t)) ? 1 : 0) + (PLACE.test(r.g || "") ? 3 : 0) : /^\p{Lu}[\p{Lu}\d]+$/u.test(r.cap || r.t) && first && a.every((j) => !senses(recs.get(keys[j]))) ? 0.5 : 0;
      const f = (r.up || []).find((u) => u[3] === "f" && idx.has(u[0])) || (/#form$/.test(keys[i]) && (r.up || []).find((u) => idx.has(u[0]))), b = f && recs.get(f[0]); if (!b) return plain;
      const rivals = Math.max(0, ...a.filter((j) => j !== i).map((j) => senses(recs.get(keys[j])))), rb = at(b.t), form = /euphemis/i.test(r.g || "") ? null : PAST.has(w) ? (rb < rw * 1.5 ? (rw < 3000 ? 2 : 0.5) : -4) : rivals < 2 && rb < rw * 3 ? 0 : null;
      return form === null ? Math.min(plain, 1) : Math.max(plain, Math.log2(1 + (b.ne || 0) * 0.9) + 1.3 * Math.log2(1 + Math.min(8, senses(b))) + form); };
    const s = a.map((i) => [i, MEANT[w] && MEANT[w].test(recs.get(keys[i]).g || "") ? 99 : score(i) - (/^\p{Lu}/u.test(recs.get(keys[i]).cap || recs.get(keys[i]).t) ? (recs.get(keys[i]).nm && !/\b(?:country|continent|island|state of the United States|capital)\b/i.test(recs.get(keys[i]).g || "") ? (/given name|Apostle|New Testament/.test(recs.get(keys[i]).g || "") && a.every((j) => recs.get(keys[j]).nm || rare(recs.get(keys[j]))) ? -2.5 : 2.5) : 1) : 0)]).sort((x, y) => y[1] - x[1]), best = s[0][0]; if (s[0][1] <= 0) continue;
    const plainFirst = [...a].sort((x, y) => (recs.get(keys[y]).ne || 0) - (recs.get(keys[x]).ne || 0))[0]; if (best !== plainFirst || a.some((i) => (recs.get(keys[i]).cap || recs.get(keys[i]).t) !== (recs.get(keys[best]).cap || recs.get(keys[best]).t))) chief.push(best); }
  CHIEF = chief;
  process.stderr.write(`${chief.length} spellings stand for another point than the one with most descendants\n`);
}
// ---- per-node arrays -------------------------------------------------------------------
const meta = new Uint8Array(N * 2), langArr = new Uint16Array(N);
const labels = new Array(N);
for (let i = 0; i < N; i++) {
  const r = recs.get(keys[i]);
  meta[i * 2] = famIndex(r.l);
  meta[i * 2 + 1] = Math.min(255, Math.round(Math.log2(1 + (r.ne || 0)) * 18) + (r.hw ? 0 : 6));
  langArr[i] = lid(r.l);
  labels[i] = r.cap ? r.cap : r.e && r.lc ? r.t : r.t.replace(/^\*(?=.)/, "");   // the italic and the tint already say a form is reconstructed; German *innen is spelled with its star
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, "n"), { recursive: true });
fs.writeFileSync(path.join(OUT, "labels.json"), JSON.stringify(labels));
fs.writeFileSync(path.join(GDIR, "keys.json"), JSON.stringify(keys));   // index → node key (not served; for reports)
fs.writeFileSync(path.join(OUT, "meta.bin"), Buffer.from(meta.buffer));
fs.writeFileSync(path.join(OUT, "lang.bin"), Buffer.from(langArr.buffer));
fs.writeFileSync(path.join(OUT, "tree.bin"), Buffer.from(parent.buffer));
fs.writeFileSync(path.join(OUT, "links.bin"), Buffer.from(Int32Array.from(cross).buffer));
fs.writeFileSync(path.join(OUT, "edgekind.bin"), Buffer.concat([Buffer.from(treeKind.buffer), Buffer.from(Uint8Array.from(crossKind).buffer)]));
{
  const fold = new Uint8Array(Math.ceil(N / 8));
  for (let i = 0; i < N; i++) if (recs.get(keys[i]).fold) fold[i >> 3] |= 1 << (i & 7);
  fs.writeFileSync(path.join(OUT, "fold.bin"), Buffer.from(fold.buffer));
}
// the quiet layer: words with no relations at all, and Internet slang, neologisms, nonce words and
// slang-only words unless common (flagged dr:0 / q:1 by build-lexeme-graph.js; rank rescues "surfing").
// They stay on the map (search and links still reach them) but aren't drawn until visited.
{
  const quiet = new Uint8Array(Math.ceil(N / 8));
  let nq = 0;
  // not drawn (scripts/build-lexeme-graph.js): no relations at all, or the quiet register layer
  const hasKid = new Uint8Array(N), linked = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (parent[i] >= 0) hasKid[parent[i]] = 1;
  for (const i of cross) linked[i] = 1;
  for (let i = 0; i < N; i++) {
    const r = recs.get(keys[i]);
    if (r.dr === 0 || (r.hw && !r.up && parent[i] < 0 && !hasKid[i] && !linked[i])) { quiet[i >> 3] |= 1 << (i & 7); nq++; }
  }
  // set phrases built from English words ("lump together", "out of breath", "electric eel"):
  // their history is just their parts, which are already on the map, so as points they're
  // clutter. Quiet unless they came in whole from another language ("salt of the earth" ←
  // Greek, "ruin value" ← Ruinenwert) or something descends from them.
  {
    for (let i = 0; i < N; i++) {
      const lc = recs.get(keys[i]).lc;
      if (!lc || hasKid[i] || !/\S\s+\S/.test(labels[i] || "")) continue;
      const p = parent[i];
      if (p >= 0 && langArr[p] !== langArr[i]) continue;
      if (!(quiet[i >> 3] & (1 << (i & 7)))) { quiet[i >> 3] |= 1 << (i & 7); nq++; }
    }
  }
  fs.writeFileSync(path.join(OUT, "quiet.bin"), Buffer.from(quiet.buffer));
  process.stderr.write(`${nq} words in the quiet layer\n`);
}
// build stamp: the reader's lexicon stores map indices from this run and checks it against this
const BUILD = Date.now().toString(36);
fs.writeFileSync(path.join(GDIR, "build.txt"), BUILD);
fs.writeFileSync(path.join(OUT, "info.json"), JSON.stringify({
  build: BUILD,
  n: N, chunk: CHUNK, chief: CHIEF, families: FAMILIES.map((f) => f[0]), langs, eras: langs.map(eraOf),
}));
// a headword's first definition; where several entries share a spelling, one of them owns the word's record
// (words/) and the others show their own meaning (o)
const firstDef = new Map();
const spelled = new Map(); for (const k of keys) { const r = recs.get(k); if (r.hw) spelled.set(r.t, (spelled.get(r.t) || 0) + 1); }
const unhalf = (g) => g.replace(/\p{Cs}/gu, "");   // a cut can leave half of a rare letter behind
const clip = (g) => (g.length > 90 ? unhalf(g.slice(0, 88)) + "…" : g);
for (const row of db.prepare("select word, gloss from senses where rowid in (select min(rowid) from senses group by word)").all()) {
  if (row.gloss && !firstDef.has(row.word)) firstDef.set(row.word, clip(row.gloss));
}
const owner = new Map();   // spelling → key of the entry the record is about: its meaning is the record's first, or an early one, or shares most words with it
{
  const senses = new Map(); for (const row of db.prepare("select word, gloss from senses order by rowid").iterate()) if (spelled.get(row.word) > 1 && row.gloss) { const a = senses.get(row.word); if (a) a.push(row.gloss); else senses.set(row.word, [row.gloss]); }
  const plain = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(), best = new Map();
  for (const k of keys) {
    const r = recs.get(k); if (!r.hw || !(spelled.get(r.t) > 1)) continue;
    const g = plain(r.g), ws = new Set(g.split(" ").filter((w) => w.length > 3)), all = senses.get(r.t) || [];
    const mine = new Set([g, ...(r.sn || []).flatMap((s) => s[1]).map((x) => plain(Array.isArray(x) ? x[x.length - 1] : x))].filter(Boolean));   // the earliest of the record's meanings that is one of this entry's
    const at = mine.size ? all.findIndex((x) => { const a = plain(x); if (mine.has(a)) return true; const k = x.indexOf(": "); return k > 0 && mine.has(plain(x.slice(k + 2))); }) : -1;
    const score = at >= 0 ? 1000 - at : all.length ? plain(all[0]).split(" ").filter((w) => ws.has(w)).length : 0, b = best.get(r.t);
    if (!b || score > b[0] || (score === b[0] && k.localeCompare(b[1], "en", { numeric: true }) < 0)) best.set(r.t, [score, k]);
  }
  for (const [t, b] of best) owner.set(t, b[1]);
}
const written = new Map(); for (const r of recs.values()) if (r.cap && !written.has(r.t)) written.set(r.t, r.cap);   // america → America
const asWritten = (w) => (idx.has("English|" + w) && recs.get("English|" + w).cap) || written.get(w) || w;
const chunks = new Map(), entries = new Map();
const POS = { noun: "n.", verb: "v.", adj: "adj.", adv: "adv.", name: "name", pron: "pron.", prep: "prep.", conj: "conj.", intj: "interj.", det: "det.", article: "art.", num: "num.", particle: "particle", prefix: "prefix", suffix: "suffix", root: "root", phrase: "phrase", proverb: "proverb", prep_phrase: "phrase", contraction: "contr.", postp: "postp.", affix: "affix", infix: "infix", interfix: "interfix", combining_form: "comb. form", abbrev: "abbr." };
for (let i = 0; i < N; i++) {
  const r = recs.get(keys[i]);
  const d = {};
  if (r.hw) { const own = (owner.has(r.t) && owner.get(r.t) !== keys[i]) || (!firstDef.has(r.t) && !!r.g), g = own ? r.g : firstDef.get(r.t); if (g) d.sd = g; if (own) d.o = 1; }   // children, sawed: words/ has nothing for them, the point says what they are
  const pu = parent[i] >= 0 && (r.up || []).find((u) => idx.get(u[0]) === parent[i]);
  if (parent[i] >= 0 && doubtedBelow.has(i)) d.q = 1;
  if (parent[i] >= 0 && ((pu ? pu[4] : carriedQ[i]) || r.dq || (!r.hq && pu) && /^(?:(?:of|the|origin|etymology|is)\s+)*(?:unknown|uncertain|obscure|unclear|disputed|perhaps|possibly|probably|maybe|presumably|likely)\b/i.test(r.x || ""))) d.q = 1;   // the dictionary itself says "perhaps"
  if (parent[i] < 0 && (r.up || []).some((u) => u[4])) d.hq = 1;
  if (r.g && !r.hw) d.g = r.g;
  if (r.tr && !r.hw) d.tr = r.tr;
  if (r.up) { const u = r.up.filter((x) => idx.has(x[0])).map((x) => (x[3] ? [idx.get(x[0]), x[1], x[2] ? 1 : 0, x[3]] : x[2] ? [idx.get(x[0]), x[1], 1] : [idx.get(x[0]), x[1]])); if (u.length) d.up = u; }
  if (r.fold && r.fold.length) { const fu = r.fold.filter((k) => idx.has(k)).map((k) => idx.get(k)); if (fu.length) d.fu = fu; }
  if (r.ipa) d.ipa = r.ipa;
  if (r.lc && !r.hw && r.g) d.g = r.g;
  if (r.en) { d.en = r.en.map(asWritten); d.ne = r.ne; }
  if (r.dbl) d.dbl = r.dbl.map((x) => (x[1] && idx.has(x[1]) ? [asWritten(x[0]), idx.get(x[1])] : [asWritten(x[0])]));
  if (r.cog) d.cog = r.cog;
  // the whole entry, read when the card opens: every sense by part of speech, and the etymology text
  { const own = d.o || !r.hw || spelled.get(r.t) > 1, f = {}, many = own && r.sn && (r.sn.length > 1 || r.sn[0][1].length > 1 || Array.isArray(r.sn[0][1][0]));
    if (own && r.sn && (many || POS[r.sn[0][0]])) f.s = r.sn.map(([p, a]) => [POS[p] || "", a]);
    if (r.x) { const e = whole(unhalf(r.x), r.t); if (e) f.e = e; }
    if (f.s || f.e) { d.f = 1; const c = Math.floor(i / CHUNK); let m = entries.get(c); if (!m) entries.set(c, (m = {})); m[i] = f; } }
  if (!Object.keys(d).length) continue;
  const c = Math.floor(i / CHUNK);
  let m = chunks.get(c); if (!m) chunks.set(c, (m = {}));
  m[i] = d;
}
for (const [c, m] of chunks) fs.writeFileSync(path.join(OUT, "n", c + ".json"), JSON.stringify(m));
fs.mkdirSync(path.join(OUT, "f")); for (const [c, m] of entries) fs.writeFileSync(path.join(OUT, "f", c + ".json"), JSON.stringify(m));
// every doublet pair, by index: [a, b, via | -1] (for the doublets lens)
const pairs = []; const seenP = new Set();
for (let i = 0; i < N; i++) {
  const r = recs.get(keys[i]); if (!r.dbl) continue;
  for (const x of r.dbl) {
    const j = idx.get("English|" + x[0]); if (j == null) continue;
    const id = i < j ? i + "," + j : j + "," + i; if (seenP.has(id)) continue; seenP.add(id);
    pairs.push([i, j, x[1] && idx.has(x[1]) ? idx.get(x[1]) : -1]);
  }
}
fs.writeFileSync(path.join(OUT, "doublets.json"), JSON.stringify(pairs));
process.stderr.write(`${pairs.length} doublet pairs (${pairs.filter((p) => p[2] >= 0).length} with a split point)\n`);
let total = 0; const walk = (p) => { for (const f of fs.readdirSync(p)) { const q = path.join(p, f); const s = fs.statSync(q); if (s.isDirectory()) walk(q); else total += s.size; } };
walk(OUT);
process.stderr.write(`${chunks.size} detail chunks; graph/ = ${(total / 1048576).toFixed(1)} MB\nNext: build-map-geometry.js\n`);
