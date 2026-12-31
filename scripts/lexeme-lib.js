/*
 * lexeme-lib.js — reads the relation templates kept in slim records (scripts/extract-kaikki.js)
 * and turns them into plain relations. Shared by scripts/count-cited-langs.js and
 * scripts/build-lexeme-graph.js.
 *
 *   relations(rec) → [{ from: termRef, to: termRef, k: kind, src: "tpl"|"ety", inferred: bool }]
 *     termRef = { c: langCode, t: page title (identity), d?: display, g?: gloss, id?: target id }
 *     kind: inh | bor | lbor | der | cal | part | root
 *     `from` is the record itself (null) or an ancestor named inside the record (inferred = true).
 *
 * {{ety}}/{{etymon}} terms are parsed with a bracket-depth scanner: mods nest
 * (gmh:schade<ety:inh<goh:skado>>), and a regex would mangle them.
 */
"use strict";

const CHAIN = {
  inh: "inh", "inh-lite": "inh", inherited: "inh",
  bor: "bor", borrowed: "bor", ubor: "bor", obor: "bor", lbor: "lbor", slbor: "lbor", "learned borrowing": "lbor",
  der: "der", "der-lite": "der", derived: "der", uder: "der", from: "der",
  translit: "bor", transliteration: "bor",
  cal: "cal", calque: "cal", clq: "cal", pcal: "cal", sl: "cal", psm: "cal",
};
const PARTS = new Set(["af", "affix", "afeq", "compound", "com", "prefix", "pre", "suffix", "suf", "confix", "con", "surf",
  "surface analysis", "blend", "univ", "univerbation"]);
const ONE = new Set(["clipping", "clip", "back-formation", "bf", "backform", "deverbal", "abbrev", "ellipsis", "short",
  "nom", "nominalization", "denominal", "denom", "vrd", "abbr", "abbreviation", "ellip", "acro", "acronym", "init", "initialism", "sylabbr", "apheretic", "apheresis", "aphetic", "metathesis", "rdp", "redup", "reduplication"]);
const DOUBLET = new Set(["doublet", "dbt", "piecewise doublet"]);
const COG = new Set(["cog", "cognate", "ncog", "noncog"]);

// marks the dictionary's editors leave for each other, and markup that didn't resolve
const tidyText = (s) => String(s).replace(/\^?\s?\(\(?please verify\)\)?/gi, "").replace(/^Template:\S.*$/, "").replace(/\[\[:?(?:Unsupported titles\/)?(?!File:)/g, "").replace(/(^|[^\]\w])\]\](?!\])|([^\[\]]*)\]\](?=[\s.,)]|$)/g, (m, x, y) => (y !== undefined ? y : x)).replace(/\s*\[(?:script needed|Term\?)\](?=\s*[.,;)]|$)/g, "").replace(/\[(?:script needed|Term\?)\]\s*(?=\()/g, "").replace(/\[(?:script needed|Term\?)\]/g, "…").replace(/(?:Wikipedia){2,}/g, "").replace(/\[\[File:[^\]]*\]\]?/g, "").replace(/`?lsqb`?/g, "[").replace(/`?rsqb`?/g, "]").replace(/\{\{[^{}]*\}\}|\{\{|\}\}/g, "").replace(/\(This etymology is missing or incomplete\.[^)]*\)/g, "").replace(/[ \t]{2,}/g, " ").trim();
// split "head<a:b><c<d>>" into head and depth-0 mods
function scan(s) {
  s = String(s == null ? "" : s);
  let i = 0, head = "";
  while (i < s.length && s[i] !== "<") head += s[i++];
  const mods = [];
  while (i < s.length) {
    if (s[i] !== "<") { i++; continue; }
    let j = i + 1, d = 1;
    while (j < s.length && d) { if (s[j] === "<") d++; else if (s[j] === ">") d--; j++; }
    const body = s.slice(i + 1, d ? s.length : j - 1);
    const c = body.indexOf(":"), lt = body.indexOf("<");
    if (c > 0 && (lt < 0 || c < lt)) mods.push([body.slice(0, c), body.slice(c + 1)]);
    else mods.push([body, ""]);
    i = j;
  }
  return { head: head.trim(), mods };
}
const CODE = /^([a-z]{2,3}(?:-[A-Za-z]{2,4}){0,3}|[A-Z]L\.):([\s\S]+)$/;   // "goh:skado", "pt-BR:açaí", "NL.:chēmicus"
// not a word: empty, punctuation only ("+", "?"), a bare language code ("ine-pro:"), markup
const junk = (t) => !t || /^\*?[a-z]{1,2}-stem$|\||\(\(please/i.test(t) || !/\p{L}/u.test(t) || /^\*?\[|^⇒|^>|:\s|:$|https?:/.test(t) || /script needed|\[Term\?\]/.test(t) || /^(?:Borrowed|Inherited|Derived) from |^misspelling |^(?:the )?(?:forms?|words?) (?:themselves|itself)$/.test(t);
// several spellings cited at once ("silver,selver,sulver", "werre//wyrre", "tri- < trēs"): the first stands for them,
// without markup left at its end ("dúnn]")
const firstSpelling = (t) => { const x = String(t || "").split(/\/\/|,(?=\S)|\s*[<>]|\[\[|\s~\s/).map((s) => s.trim().replace(/^([^\[]*)\]+$/, "$1")).find((s) => !junk(s)); return alone(x || t); };
// "kostlich, kostelich", "con gái/cô gái", "고수(高手)", "proie oblique singular or", "Paderborn (at least since …)"
function alone(t) {
  t = String(t).replace(/\s+(?:oblique|nominative)\s+(?:singular|plural)\b.*$/, "").replace(/^(\p{Script=Hangul}+)\s?\(.*\)$/u, "$1").replace(/\s+\((?=[^)]*\s).*$/, "")
    .replace(/\s+(?:\(["“].*|[‘“].*)$/, "").replace(/^(?:[A-Za-z-]+\s+)+(\*\p{L}\S*)$/u, "$1") || t;   // "menuet ‘small’", "personal name *Sċeaft"
  const near = (ps) => ps.length > 1 && ps.every((p) => p && p.split(/\s+/).length <= 2 && p[0].toLowerCase() === ps[0][0].toLowerCase());
  const c = t.split(/,\s+/); if (near(c)) return c[0];
  if (!/[()]/.test(t)) { const s = t.split(/\s*\/\s*/); if (s.length > 1 && s.every((p) => p.length > 1)) return s[0]; }
  return t;
}
// what a link says beyond the word: an encyclopedia's prefix ("w:fr:Piret"), a section ("wyrt#Etymology_2")
const cited = (t) => String(t == null ? "" : t).replace(/\s*\n[\s\S]*$/, "").replace(/^w:(?:[a-z]{2,3}:)?(?=\S)/, "").replace(/(\S)#\p{Lu}[\p{L}]*(?:[_: ].*)?$/u, "$1");
// the dictionary's older codes for the ages of Latin
const LATIN_AGE = { __proto__: null, "NL.": "la-new", "LL.": "la-lat", "ML.": "la-med", "VL.": "la-vul", "EL.": "la-ecc", "CL.": "la-cla", "RL.": "la-ren" };

// the link of one Latin word under the name of another ("evolutio" shown as ēxecūtiō): what is shown is meant
const slip = (t, d) => { const [a, b] = [t, d].map((s) => String(s).normalize("NFD").replace(/[\u0300-\u036f*()\-]/g, "").toLowerCase()); return a.length > 5 && b.length > 5 && !/\s/.test(b) && a.slice(0, 2) !== b.slice(0, 2) && a.slice(0, 1) + b.slice(0, 1) !== "hh" && a.replace(/^h/, "").slice(0, 2) !== b.replace(/^h/, "").slice(0, 2) && a.slice(-3) === b.slice(-3); };
// one ety term → { c, t, g?, id?, alt?, ety?: "kw<term>…" }
function etyTerm(s, defLang) {
  const { head, mods } = scan(s);
  let c = defLang, t = head;
  const m = head.match(CODE);
  if (m && /^\S/.test(m[2])) { c = LATIN_AGE[m[1]] || m[1]; t = m[2]; }
  const lone = /^([a-z]{2,3}(?:-[A-Za-z]{2,4}){0,3}|[A-Z]L\.):$/.exec(head); if (lone) { c = LATIN_AGE[lone[1]] || lone[1]; t = ""; }   // "ine-pro:<alt:*món-tis>": the language, and the word only as it is shown
  const o = { c, t: cited(uncoded(t.trim(), c)) };
  for (const [k, v] of mods) {
    if ((k === "t" || k === "gloss") && !o.g) o.g = v;
    else if (k === "id" && !o.id) o.id = v;
    else if (k === "alt" && !o.alt) o.alt = v;
    else if (k === "ety" && !o.ety) o.ety = v;
  }
  if (LATIN_AGE[o.t]) { o.c = LATIN_AGE[o.t]; o.t = ""; }                 // "la:NL.<alt:allīterātiō>": the age stands where the word should
  if (o.alt && /^la\b/.test(o.c) && slip(o.t, o.alt)) o.t = o.alt;
  if (!o.t && o.alt) { const a = o.alt.match(CODE); o.t = a ? a[2] : o.alt; }
  return o;
}
// "kw<term><term>:kw2<term>" → [{kw, terms:[str]}]
function etyGroups(body) {
  const groups = []; let cur = null, i = 0, word = "";
  while (i < body.length) {
    if (body[i] === "<") {
      let j = i + 1, d = 1;
      while (j < body.length && d) { if (body[j] === "<") d++; else if (body[j] === ">") d--; j++; }
      const kw = word.trim().replace(/^:/, "");
      if (kw) { cur = { kw, terms: [] }; groups.push(cur); word = ""; }
      if (!cur) { cur = { kw: "from", terms: [] }; groups.push(cur); }
      cur.terms.push(body.slice(i + 1, d ? body.length : j - 1));
      i = j;
    } else word += body[i++];
  }
  return groups;
}
function kindOf(kw) {
  kw = kw.replace(/\+$/, "").replace(/^(?:sa-|vrd-)?af\b.*$/, "af");   // "af DER > 1. λεπτός": a reference that ran into the word
  if (CHAIN[kw]) return CHAIN[kw];
  if (PARTS.has(kw)) return "part";
  if (ONE.has(kw)) return "der";
  return null;
}
// a title that repeats its language code ("fr:sous-vide" cited as French) → the title
const uncoded = (t, c) => { const m = String(t).match(CODE); return m && c && m[1].split("-")[0] === String(c).split("-")[0] ? m[2] : t; };
// prefix/suffix templates mark parts implicitly; a reconstructed ending keeps its asterisk in front (*-tis)
const suffixed = (t) => (/^\*?-/.test(t) ? t : t[0] === "*" ? "*-" + t.slice(1) : "-" + t);
function markAffixes(name, parts) {
  if (name === "prefix" || name === "pre") return parts.map((p, j) => (j < parts.length - 1 && !/-$/.test(p.t) ? { ...p, t: p.t + "-" } : p));
  if (name === "suffix" || name === "suf") return parts.map((p, j) => (j > 0 ? { ...p, t: suffixed(p.t) } : p));
  if (name === "confix" || name === "con") return parts.map((p, j) => (j === 0 && !/-$/.test(p.t) ? { ...p, t: p.t + "-" } : j === parts.length - 1 ? { ...p, t: suffixed(p.t) } : p));
  return parts;
}

const PLACING = /^(?:a|ab|abs|ad|de|e|ex|in|con|cum|per|pro|prae|contra|super|sub|inter|trans|ob|post|ante|extra|ultra|par|pour|sur|sous|en|al|alla)$/;
const plainOf = (s) => String(s).normalize("NFD").replace(/[\p{M}*\-‐()]/gu, "").toLowerCase();
function relations(rec) {
  const out = [];
  const self = null;
  const L = rec.l;
  const TONGUE = /^(?:(?:Low|High|Middle|Old|Upper|Central|East|West|North|South|Swiss|Austrian|Vulgar|Late|Medieval|Classical|New|Ecclesiastical|Ancient|Modern)\s+)+(?:German|Latin|French|English|Dutch|Norse|Greek|Italian|Franconian|Saxon|Frisian)$|^(?:Bavarian|Alemannic|Swabian|Rotwelsch|Yiddish)$/;
  const add = (from, to, k, src, inferred) => {
    if (to && to.c === L && /^(?:en|fr|de)$/.test(L) && /[āēīōū]/.test(to.t) && rec.x && new RegExp("Latin (?:\\w+ )?" + to.t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u").test(rec.x)) to.c = "la";
    if (to && to.c === L && /^(?:it|es|pt|fro|frm|en|fr|de)$/.test(L) && rec.x && /^\p{L}{4,}$/u.test(to.t)) { const at = rec.x.split(to.t); if (at.length === 2 && /\bLatin $/.test(at[0]) && !/^\p{L}/u.test(at[1]) && !new RegExp("\\bfrom (?:\\w+ )?Latin $").test(at[0])) to.c = "la"; }   // "From dis- + Latin astrum"   // "From Latin alphabēticus + -al", its parts tagged as English
    if (to && !junk(to.t) && !(TONGUE.test(String(to.d || to.t)) && to.c !== "en")) out.push({ from, to, k, src, inferred: !!inferred }); };
  // walk one ety group set for `owner` (null = the record)
  const walkEty = (owner, groups, defLang, depth) => {
    if (depth > 10) return;
    for (const g of groups) {
      const k = kindOf(g.kw); if (!k) continue;
      if (owner === null && /<unc/.test(g.raw || "") && rec.x && !g.terms.some((q) => plainOf(rec.x).includes(plainOf(q.replace(/^[a-z-]+:/, "").replace(/<[^>]*>/g, ""))))) continue;   // θεράπων, marked as uncertainly from *treb-, where the text says a Pre-Greek root
      const ts = g.terms.filter((x) => !/<unc:1>\s*$/.test(x) || !/^[a-z]{2,3}(?:-[a-z]+)*:/.test(x) || /^ine-pro:/.test(x)).map((x) => etyTerm(x, defLang)).filter((x) => !junk(x.t));   // a loan the page itself marks as uncertain (penny: Latin panna?); an uncertain root stands, and the card says perhaps
      // a phrase shown without a page of its own (strāta, short for via strāta) still says where its word comes from
      for (const q of g.terms) if (/^(?:[a-z-]+:)?(?:<alt:|-<ety:)/.test(q)) { const x = etyTerm(q, defLang); if (x.ety) walkEty(owner, etyGroups(x.ety), x.c || defLang, depth + 1); }
      for (const x of ts) {
        if (/\s/.test(x.t) && x.ety && x.t === x.alt) continue;
        const ref = { c: x.c, t: x.t }; if (x.g) ref.g = x.g; if (x.id) ref.id = x.id;
        add(owner, ref, k, "ety", owner !== null);
        if (x.ety) walkEty(ref, etyGroups(x.ety), x.c, depth + 1);
      }
    }
  };
  // classic chain, honouring connectors: "from A, from B" = rec→A, A→B; "+ C" = co-component; "and D" = parallel source
  let cur = self, child = undefined, curRef = null, plus = null, lastAff = null, copied = false;
  const firstSteps = [];
  // "American English. First recorded … probably a variant of Middle English hey": the first source, though a sentence stands before it
  const said1 = (tp) => { const w = cited(String((tp.a || [])[3] || (tp.a || [])[2] || "")), at = rec.x && w ? rec.x.indexOf(w) : -1; return at > 0 && !out.length && !/\b(?:unknown|uncertain|obscure|unclear|disputed)\b/i.test(rec.x.split(/\.(?:\s|$)/)[0]) && /\b(?:from|variant of|alteration of|variation of|borrowing of) (?:an? |the )?(?:[A-Z][\p{L}-]+ ){1,3}$/u.test(rec.x.slice(0, at)); };
  const instead = (a, b) => { const p = rec.x.indexOf(cited(a.d || a.t)), q = p < 0 ? -1 : rec.x.indexOf(cited(b.d || b.t), p + 1); return q > 0 && q - p < 260 && /\b(?:instead|alternatively|or else|or (?:possibly|perhaps|directly|less likely|more likely)) (?:\w+ )?(?:\w+ )?from (?:an? |the )?(?:[A-Z][\p{L}-]+ ){1,3}\*?$/u.test(rec.x.slice(p, q)); };
  // "Compare Albanian lag from Proto-Albanian *lauga": that is where the kin comes from
  const ofKin = (k, b) => { const w = cited(String(k[2] || "")) || cited(String(k[1] || "")), p = w ? rec.x.indexOf(w) : -1, q = p < 0 ? -1 : rec.x.indexOf(cited(b.d || b.t), p + 1); return q > 0 && q - p < 90 && /\b(?:[Cc]ompare|[Cc]f\.?|[Cc]ognates?|[Aa]kin|[Rr]elated)\b[^.;]{0,40}$/.test(rec.x.slice(0, p)) && /^(?:\s*\([^()]*\))? from (?:an? |the )?(?:[A-Z][\p{L}-]+ ){1,3}\*?$/u.test(rec.x.slice(p + w.length, q)); };
  const besides = (a, w) => { const p = rec.x.indexOf(cited(a.d || a.t)), q = p < 0 || !w ? -1 : rec.x.indexOf(w, p + 1); return q > 0 && !/\bfrom\b|;|\. /.test(rec.x.slice(p, q).replace(/\([^()]*\)/g, "")); };
  const orFrom = (a, b) => { const p = rec.x.indexOf(cited(a.d || a.t)), q = p < 0 ? -1 : rec.x.indexOf(cited(b.d || b.t), p + 1); return q > 0 && q - p < 200 && /\bor (?:\w+ )?from (?:an? |the )?(?:[A-Z][\p{L}-]+ ){1,3}\*?$/u.test(rec.x.slice(p, q)); };
  let dead = false, tree = false, kin = null, at = -1, empty = false;
  for (const tp of rec.et || []) {
    at++; const afterTree = tree, kin0 = kin, blank = empty; empty = !!CHAIN[tp.n] && /^-?$/.test(String((tp.a || [])[2] || "")) && /^-?$/.test(String((tp.a || [])[3] || "")) && tp.j !== "&" && tp.j !== "+"; tree = !!tp.tree; kin = COG.has(tp.n) ? (tp.a || []) : null;
    const n = tp.n, a = tp.a || [];
    if (n === "ety" || n === "etymon") {
      if (a[0] !== L) continue;
      const groups = []; let g = null;
      for (let i = 1; i < a.length; i++) {
        const v = String(a[i] || "").trim(); if (!v) continue;
        if (v.startsWith(":")) { g = { kw: scan(v.slice(1)).head, raw: v, terms: [] }; groups.push(g); continue; }
        if (!g) { g = { kw: "from", terms: [] }; groups.push(g); }
        if (/^(?:en|enm|ang|fr|frm|fro|xno|de|gmh|goh|nl|dum|la|la-med|es|it|pt|sv|da|ja|ru|ar|grc|el)$/.test(v) && v !== L && /^(?:bor|lbor|inh|der|ubor|cal|calque)$/.test(g.kw) && !g.terms.length && /^[^:-][^:]*$/.test(String(a[i + 1] || "")) && !String(a[i + 2] || "").match(/^[^:]/)) { g.terms.push(v + ":" + String(a[++i]).trim()); continue; }   // ety|en|:bor|de|Enzym
        g.terms.push(v);
      }
      walkEty(self, groups, L, 0);
      continue;
    }
    if (CHAIN[n]) {
      // a new sentence that doesn't continue the line ("… Compare Old Norse X"): the rest of the
      // classic chain is not read as steps back
      if ((tp.j === "." && !((afterTree || said1(tp)) && cur === self)) || (tp.j === "~" && cur !== self)) dead = true;   // the full stop before the first source is only the end of the diagram above it
      if (dead) continue;
      const c = LATIN_AGE[a[1]] || a[1], disp = a[3] ? scan(a[3]).head.replace(/^.*\/\//, "") : "", kept = /^(\S+)\s+\[[^\]]+\]$/.exec(a[3] || "");   // rupta [via]: the word is rupta
      if (/^\([^()]*\)$/.test((a[3] || "").trim())) continue;   // "from French (auteur) classique": left out of the word
      let shown = 0, term = LATIN_AGE[scan(a[2]).head] ? "" : cited(uncoded(scan(a[2]).head, c));   // "NL." where the word should be
      if (/^(?:fro|frm|xno|fro-nor|la|enm|ang|goh|gmh|gmq|osx|odt|dum|grc)$/.test(term) && !junk(disp) && disp !== term && /^(?:xno|fro|frm|enm|la)/.test(c || "")) term = disp;   // der|en|xno|fro|vikare: the parent language's code stands before the word
      if (kept && /\s/.test(term)) term = cited(kept[1]);
      if (junk(term) && /^[^*].*[^\s-]-$/.test(disp) && !/-pro$/.test(c || "") && n !== "affix" && n !== "prefix") continue;   // cheriss-, "extended stem of cherir": a stem, no word and no prefix
      if (junk(term) && !junk(disp) && !/\s\S+\s/.test(disp)) { term = cited(firstSpelling(disp)); shown = 1; }   // named only by the way it is shown (it has no page of its own)

      if (/^la\b/.test(c || "") && !junk(disp) && slip(term, disp)) term = disp;
      if (!c || junk(term)) continue;
      const ref = { c, t: term }; if (shown) ref.shown = 1; if (disp && disp !== term && !junk(disp)) ref.d = disp; if (tp.t) ref.g = tp.t; if (tp.id) ref.id = tp.id;
      const id2 = scan(a[2]).mods.find((m) => m[0] === "id"); if (id2 && !ref.id) ref.id = id2[1];
      const isAff = /^\*?-|-$/.test(term);
      // "from Latin cum + battuō", the second only written, not linked
      const beside = !isAff && rec.x && PLACING.test(plainOf(term)) && /^(?:la|fro|frm|xno|fr|it|es)/.test(c) ? (() => { const w = cited(ref.d || ref.t), re = new RegExp("(?<![\\p{L}\\p{M}-])" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?: \\([^()]*\\))? \\+ (?:[A-Z][\\p{L}-]+ ){0,2}(\\*?[\\p{L}\\p{M}]{3,})(?![\\p{L}\\p{M}-])", "u"), m = re.exec(rec.x), nt = rec.et[at + 1]; return m && !(nt && nt.j === "+") ? m[1] : null; })() : null;
      if (beside && !junk(beside)) { const two = { c, t: beside }; add(cur, ref, "part", "tpl", cur !== self); add(cur, two, "part", "tpl", cur !== self); if (cur === self) firstSteps.push(two); child = cur; cur = two; curRef = two; plus = two; continue; }
      if (kin0 && rec.x && ofKin(kin0, ref)) { kin = [c, term]; continue; }
      // "from Latin dē + līberō": the first of the two is no more the source than the second
      const nx = rec.et[at + 1], pair = !isAff && tp.j !== "+" && nx && nx.j === "+" && CHAIN[nx.n] && rec.x && besides(ref, cited(scan((nx.a || [])[3] || "").head) || cited(scan((nx.a || [])[2] || "").head)) && !/^\*?[-‐]|[-‐]$/.test(cited(scan((nx.a || [])[2] || "").head) || cited(scan((nx.a || [])[3] || "").head) || "-");
      if (cur === self && !out.length && rec.x) { const q = rec.x.indexOf(cited(ref.d || ref.t)); if (q > 0 && /\binfluenced by\b(?:(?!\b(?:of|from)\b)[^.;])*$/.test(rec.x.slice(0, q))) continue; }   // customs, "plural of custom. Perhaps influenced by …"
      if (lastAff && rec.x) { const p = rec.x.indexOf(cited(lastAff.d || lastAff.t)), q = p < 0 ? -1 : rec.x.indexOf(cited(ref.d || ref.t), p + 1), mid = q > 0 ? rec.x.slice(p, q) : ""; const was = lastAff; if (/\([^()]*$/.test(mid.replace(/\([^()]*\)/g, "")) && !/\+/.test(mid)) { add(was, ref, CHAIN[n], "tpl", true); continue; } lastAff = null; }   // "from dis- (from *dwís) + regō"
      if (isAff) lastAff = ref;
      if (cur !== self && rec.x) { const p = rec.x.indexOf(cited(cur.d || cur.t)), q = p < 0 ? -1 : rec.x.indexOf(cited(ref.d || ref.t), p + 1); if (q > 0 && /[\p{L}]-\s*(?:\([^()]*\)\s*)?\(from [^()]*$/u.test(rec.x.slice(p, q))) continue; }   // the same where the prefix is only named, not linked
      if (!tp.j && cur !== self && rec.x && instead(cur, ref)) { add(child, ref, "der", "tpl", child !== null); continue; }
      if (tp.j === "&" && blank && cur !== self && child !== undefined && !(rec.x && /\b(?:via|but)\b/.test(rec.x.slice(Math.max(0, rec.x.indexOf(cited(cur.d || cur.t))), Math.max(0, rec.x.indexOf(cited(ref.d || ref.t))))))) { add(cur, ref, CHAIN[n], "tpl", true); child = cur; cur = curRef = ref; continue; }
      if ((tp.j === "+" || tp.j === "&") && child !== undefined) { add(child, ref, tp.j === "+" ? "part" : CHAIN[n], "tpl", child !== null); if (tp.j === "+" && !isAff) plus = ref; else if (tp.j === "&" && !isAff && cur !== self && rec.x && orFrom(cur, ref)) cur = curRef = ref; continue; }   // "from saray or from serrāculum, from serāre": serāre is behind the second
      if (plus) { if (!isAff) { add(plus, ref, CHAIN[n], "tpl", true); plus = ref; } continue; }   // contrā + rotulus, rotula: the line goes on from the last part
      // an affix is a part of the form before it, never the next step back: "from A + -is, from B"
      // is A ← B, so the line stays on A
      if (isAff && child !== undefined && cur !== self) { add(child, ref, "part", "tpl", child !== null); continue; }
      if (isAff) { add(cur, ref, "part", "tpl", cur !== self); continue; }
      // "from A, via B": B is the stage between, so the word is from B and B from A
      if (tp.j === "v" && cur !== self) {
        const was = out.findIndex((r) => r.from === child && r.to === cur);
        if (was >= 0) { const e = out[was]; out.splice(was, 1, { ...e, to: ref, k: CHAIN[n] }, { ...e, from: ref, to: cur, inferred: true }); if (child === self) { firstSteps.splice(firstSteps.indexOf(cur), 1, ref); } child = ref; continue; }
      }
      // back at the language the line began with ("… from Latin recuperāre. The noun is from Middle English recover"): another word's line
      if (cur !== self && CHAIN[n] === "inh" && firstSteps.length && c === firstSteps[0].c && c !== cur.c && c !== L) { dead = true; continue; }
      if (copied && c === L) continue;   // mjukvara, "calque of English software, from mjuk": software isn't from mjuk
      add(cur, ref, pair ? "part" : CHAIN[n], "tpl", cur !== self); copied = CHAIN[n] === "cal";
      if (cur === self) firstSteps.push(ref);
      child = cur; cur = ref; curRef = ref;
      continue;
    }
    if (PARTS.has(n)) {
      // "from Arabic سُعُودِيّ, from سُعُود + ـِيّ": what the step before is made of
      if (a[0] !== L && cur !== self && !dead && cur.c === a[0] && tp.j !== "." && tp.j !== "~") { const ps = markAffixes(n, a.slice(1).map((v) => etyTerm(v, a[0]))).filter((x) => !junk(x.t)); const w0 = ps.find((x) => !/^\*?[-ـ]|[-ـ]$/.test(x.t)), p0 = rec.x ? rec.x.indexOf(cited(cur.d || cur.t)) : -1, p1 = p0 < 0 || !w0 ? -1 : rec.x.indexOf(cited(w0.alt || w0.t), p0 + 1);
        if (ps.filter((x) => !/^\*?[-ـ]|[-ـ]$/.test(x.t)).length === 1 && p1 > 0 && p1 - p0 < 140 && !/participle|supine|infinitive|\bsee\b|\. /.test(rec.x.slice(p0, p1))) for (const x of ps) { const ref = { c: x.c, t: x.t }; if (x.g) ref.g = x.g; if (x.id) ref.id = x.id; add(cur, ref, "part", "tpl", true); } continue; }
      if (a[0] !== L) continue;
      const parts = markAffixes(n, a.slice(1).map((v) => etyTerm(v, L))).filter((x) => !junk(x.t));   // marked first: "suffix||*raz" leaves the base out, and *-raz is still an ending
      for (const x of parts) { const ref = { c: x.c, t: x.t }; if (x.g) ref.g = x.g; if (x.id) ref.id = x.id; add(self, ref, "part", "tpl"); }
      continue;
    }
    if (ONE.has(n)) {
      if (a[0] !== L) continue;
      const x = etyTerm(a[1], L); add(self, { c: x.c, t: x.t }, "der", "tpl");
      continue;
    }
    if (n === "root") {
      const c = a[1];
      const inText = (v) => rec.x && plainOf(rec.x).includes(plainOf(scan(v).head)), some = a.slice(2).some(inText);
      a.slice(2).forEach((v, k) => { if (some && a.length > 3 && !inText(v)) return;   // Ἄτλας is tagged *sem- and *telh₂-; its text speaks of *telh₂-
        const s = scan(v), x = s.head, m = s.mods.find((m) => m[0] === "id"), id = m ? m[1] : k === 0 ? tp.id : null; if (c && x) add(self, id ? { c, t: x, id } : { c, t: x }, "root", "tpl"); });   // *kap- "seize", not *kap- "head"
    }
  }
  // {{ety}} is the complete statement of the entry's own sources: where it gave any, the classic
  // templates' direct edges are dropped (they often describe an intermediate form's parts) and only
  // the further steps they infer, plus {{root}}, are kept
  const etyDirect = out.filter((r) => r.src === "ety" && r.from === null);
  if (etyDirect.length) {
    // the classic chain's deeper steps hang from its first step; where {{ety}} names the first step in the
    // same language under another spelling (Middle English speculation / speculacioun), continue from that
    for (const f of firstSteps) {
      const same = etyDirect.filter((r) => r.to.c === f.c);
      if (same.length === 1) for (const r of out) if (r.from === f) r.from = same[0].to;
    }
    return out.filter((r) => r.src === "ety" || r.from !== null || r.k === "root");
  }
  return out;
}
function doublets(rec) {
  const out = [];
  for (const tp of rec.et || []) if (DOUBLET.has(tp.n) && tp.a[0] === rec.l) for (const v of tp.a.slice(1)) { const x = scan(v).head; if (x && x !== rec.w) out.push(x); }
  return out;
}
function cognates(rec) {
  const out = [];
  for (const tp of rec.et || []) if (COG.has(tp.n)) { const c = tp.a[0], x = scan(tp.a[1]).head; if (c && x && c !== rec.l) out.push(tp.t ? [c, x, tp.t] : [c, x]); }
  return out;
}

module.exports = { tidyText, junk, firstSpelling, cited, scan, etyTerm, etyGroups, relations, doublets, cognates, CHAIN, PARTS };
