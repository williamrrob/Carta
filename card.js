// The word card: one layout for every point on the map, whichever language it is in.
//
//   headword · how it sounds · what it means (with synonyms)
//   Latin abbreviation   for e.g., cf., etc. and the like: the phrase, and the rest of the set
//   Where it came from   the line of descent, oldest first, one line per step; the dictionary's own
//                        etymology text folds under it
//   What came from it    its descendants in the four languages, then the older forms it became
//   Doublets             other words from the same source; tap one to draw the fork on the map
//   Examples             French and German excerpts you can translate in Learn
//   Usage                English: how often it was printed, 1500 to today
//
// Everything about history is read off the map (graph/), so card and map cannot disagree.
// CartaCard.build(i, go) → Promise<element>; go(j) opens another point.
(function () {
  "use strict";
  const K = window.Kit, { el, button, text, clip } = K;
  const RM = () => window.RootMap;

  // ---- how it sounds (English) ----------------------------------------------------------
  const IPA_KEY = {
    "ˈ": "main stress", "ˌ": "lighter stress",
    "ɑ": "ah, as in father", "æ": "a, as in cat", "ʌ": "u, as in cup", "ɔ": "aw, as in thought", "aʊ": "ow, as in now", "aɪ": "i, as in price",
    "ɛ": "e, as in dress", "ɝ": "ur, as in nurse", "ɚ": "er, as in letter", "eɪ": "ay, as in face", "ɪ": "i, as in kit", "i": "ee, as in fleece",
    "oʊ": "oh, as in goat", "əʊ": "oh, as in goat", "ɔɪ": "oy, as in choice", "ʊ": "oo, as in foot", "u": "oo, as in goose", "ə": "uh, as in about",
    "tʃ": "ch, as in church", "dʒ": "j, as in judge", "ð": "th, as in this", "θ": "th, as in thin", "ʃ": "sh, as in ship", "ʒ": "zh, as in measure",
    "ŋ": "ng, as in sing", "j": "y, as in yes", "ɹ": "r, as in red", "ɡ": "g, as in go", "iː": "ee, as in fleece", "uː": "oo, as in goose",
    "ɑː": "ah, as in father", "ɔː": "aw, as in thought", "ɜː": "ur, as in nurse", "ɛː": "air, as in square", "ɒ": "o, as in British lot", "ɜ": "ur, as in nurse",
    "ɐ": "uh, as in about", "ʉ": "oo with the lips forward", "ɨ": "between ee and uh", "ᵻ": "between ih and uh", "ɵ": "a rounded uh",
    "ɾ": "the quick tt in American butter", "ɫ": "the dark l in full", "ʔ": "the catch in uh-oh", "ʍ": "wh, breathed", "x": "ch, as in loch", "ç": "h, as in hue",
  };
  // the letters a reader can't guess; plain ones (b, d, f…) need no key
  function ipaKey(ipa) {
    const s = ipa.replace(/[/[\].‿()]/g, "").replace(/[̀-ͯʰʲˠˤ˥-˩ˑ]/g, ""), box = el("dl", "ipa-key"), seen = new Set();
    for (let i = 0; i < s.length;) {
      const two = s.substr(i, 2), k = IPA_KEY[two] ? two : s[i]; i += k.length;
      if (!IPA_KEY[k] || seen.has(k)) continue; seen.add(k);
      box.append(el("dt", null, k), el("dd", null, IPA_KEY[k]));
    }
    return box;
  }
  const RESP = [["tʃ", "ch"], ["dʒ", "j"], ["aʊ", "ow"], ["aɪ", "y"], ["eɪ", "ay"], ["oʊ", "oh"], ["əʊ", "oh"], ["ɔɪ", "oy"], ["ɪə", "eer"], ["eə", "air"], ["ɛə", "air"], ["ʊə", "oor"],
    ["ʃ", "sh"], ["ʒ", "zh"], ["θ", "th"], ["ð", "th"], ["ŋ", "ng"], ["ɡ", "g"], ["ɹ", "r"], ["ɚ", "ur"], ["ɝ", "ur"], ["ɜ", "ur"], ["ɑ", "ah"], ["æ", "a"], ["ʌ", "uh"], ["ɔ", "aw"], ["ɒ", "o"],
    ["ɛ", "eh"], ["ɪ", "ih"], ["i", "ee"], ["ʊ", "uu"], ["u", "oo"], ["ə", "uh"], ["y", "ee"], ["a", "ah"], ["e", "eh"], ["o", "oh"], ["j", "y"], ["x", "kh"], ["c", "k"], ["q", "k"]];
  // rough IPA → plain letters, the stressed syllable in capitals
  function respell(ipa) {
    if (!ipa) return "";
    let s = String(ipa).split(",")[0].trim(); const m = s.match(/[/[]([^/\]]+)[/\]]/); if (m) s = m[1];
    s = s.replace(/[()ː]/g, "").normalize("NFD").replace(/[̀-ͯ]/g, "");
    const sy = s.split(/(?=[ˈˌ])|\./).filter(Boolean), main = Math.max(0, sy.findIndex((x) => x[0] === "ˈ"));
    return sy.map((x, k) => {
      let out = ""; x = x.replace(/[ˈˌ]/g, "");
      for (let i = 0; i < x.length;) { const r = RESP.find((p) => x.startsWith(p[0], i)); if (r) { out += r[1]; i += r[0].length; } else { if (/[a-z]/.test(x[i])) out += x[i]; i++; } }
      return k === main ? out.toUpperCase() : out;
    }).filter(Boolean).join("-");
  }
  let audio = null;
  function listenTo(w, lc, rec) {
    if (!(rec && rec.au)) return K.sayWord(w, lc);
    try {   // a person's recording when there is one, else the device's voice
      audio = audio || new Audio(); audio.src = "https://upload.wikimedia.org/wikipedia/commons/transcoded/" + rec.au;
      const p = audio.play(); if (p && p.catch) p.catch(() => K.sayWord(w, lc));
    } catch (e) { K.sayWord(w, lc); }
  }

  // ---- a step in a line of descent --------------------------------------------------------
  const STEP = { inh: "inherited", bor: "borrowed", lbor: "borrowed by scholars", der: "became", via: "passed on", cal: "translated piece by piece", cmp: "built from", aff: "built from" };
  const PART = new Set(["cmp", "aff"]);
  const kindOf = (d, p) => { const u = (d.up || []).find((x) => x[0] === p); return u ? u[1] : "der"; };
  const year = (y) => (y >= 1700 ? "" : y > 0 ? "c. " + y : "c. " + -y + " BC");
  // a date from the etymology text, only where the text says it is the word's own date
  function firstUse(e) {
    const m = /(?:first (?:recorded|attested|used|known|appear\w*)|attested|recorded|dates? (?:from|back to)|(?:^|\. )(?:from|since) (?:circa |c\. ?|about )?(?=1\d{3}|the \d))[^.;(]{0,30}?\b(1[0-9]{3}s?|20[0-2][0-9]|\d{1,2}(?:st|nd|rd|th) century)/i.exec(e || "");
    return m ? m[1] : "";
  }
  const first = (g) => clip(String(g).split(/[;,](?![^(]*\))/)[0].trim(), 60);
  const glossOf = (i, d) => { const g = d.g || d.sd; return g ? "“" + first(g).replace(/\.$/, "") + "”" : ""; };

  function link(j, go, cls) {
    const inf = RM().info(j), b = button("lk" + (cls ? " " + cls : ""), inf.label, () => go(j));
    b.title = inf.lang; if (!inf.four) b.classList.add("old");
    return b;
  }
  const mark = (inf) => { const m = el("i", "mk mk" + inf.mark); if (inf.mark === 4) m.style.background = RM().colorOf(inf.idx); m.setAttribute("aria-hidden", "true"); return m; };

  let exP = null; const exFiles = () => (exP = exP || RM().fetchGraph("ex/all.json").then((r) => (r.ok ? r.json() : [])).catch(() => { exP = null; return []; }));   // which files of examples there are
  const nameKey = (j) => { const f = RM().info(j); return f.lang + "|" + f.label; };   // two roots of one spelling say nothing apart by name alone
  // the borrowing (if any) that brought a word into its language: "from French"
  async function donor(i) {
    let x = i, maybe = false; const stem = (n) => n.replace(/^(Old|Middle|Early Modern|Late|Medieval|New|Vulgar|Ecclesiastical|Renaissance|Anglo-|Old High|Middle High|Early New High) ?/, "");
    const mine = stem(RM().info(i).lang);
    for (const p of RM().lineage(i)) { const l = RM().info(p).lang; if (!/^Proto-/.test(l) && (await RM().details(x)).q) maybe = true; if (stem(l) !== mine) return /^Proto-/.test(l) ? "" : (maybe ? "perhaps from " : "from ") + l; x = p; if (x < 0) break; }
    return "";
  }

  const inf0 = (j) => RM().info(j).year;
  async function lineage(i, dOwn, rec, go) {
    const chain = [i].concat(RM().lineage(i)); if (chain.length < 2 && !(dOwn.up || []).length) return null;
    const ds = await Promise.all(chain.map((c, k) => (k ? RM().details(c) : dOwn)));
    // The dates are when each language was spoken. Where a line runs against them (Middle English from the later Middle French, a medieval
    // Latin word from Arabic) they say nothing true of this word, so none is shown; Old and Middle English are the word's own past and keep theirs.
    const ys = chain.map((c) => inf0(c)), own = (k) => /^(?:Old|Middle|Early Modern) English$/.test(RM().info(chain[k]).lang);
    const dated = (k) => own(k) || !(/^(?:Medieval|Late|New|Vulgar|Ecclesiastical|Renaissance) /.test(RM().info(chain[k]).lang) && ys[k] <= 0) && ys.every((y, j) => j === k || (j < k ? y >= ys[k] : y <= ys[k]));
    const box = el("ol", "line"), toldOf = new Set();   // what an older step was built from isn't said again of the next
    for (let k = chain.length - 1; k >= 0; k--) {
      const c = chain[k], p = chain[k + 1], d = ds[k], inf = RM().info(c), up = d.up || [];
      const kind = p != null ? kindOf(d, p) : "", maybe = d.q || (p == null && d.hq) ? "perhaps " : "", named = new Set((p != null ? [nameKey(p)] : []).concat([...toldOf])), rest = up.filter((u) => u[0] !== p && !chain.includes(u[0]) && !named.has(nameKey(u[0])) && named.add(nameKey(u[0])));   // a root the line reaches further on isn't named twice
      // of what else is said of it: no bare ending, nothing the line already names, nothing younger than the word or come from it (boss, Japanese ボス)
      const said = new Set(chain.map(nameKey)), later = chain.slice(0, k + 1);
      for (let n = rest.length - 1; n >= 0; n--) { const [j, how] = rest[n], f = RM().info(j); if (!PART.has(how) && (/^[-‐]|^\*?-/.test(f.label) || said.has(nameKey(j)) || (f.year && inf0(c) && f.year > inf0(c) + 60) || RM().lineage(j).some((q) => later.includes(q)))) rest.splice(n, 1); }
      for (const u of rest) toldOf.add(nameKey(u[0]));
      if (p != null || rest.length) {       // what happened on the way here
        const how = el("li", "how"), parts = rest.filter((u) => PART.has(u[1])), also = rest.filter((u) => !PART.has(u[1]));
        const list = (lead, us) => { how.append(text(lead)); us.forEach((u, n) => { if (n) how.append(text(" + ")); how.append(link(u[0], go)); }); };
        // the step above is the first part; only what was joined to it is named
        if (p == null) { if (parts.length) list(maybe + "built from ", parts); }
        else if (parts.length) list(maybe + (PART.has(kind) ? "built with " : (STEP[kind] || "became") + "; built from "), parts);
        else how.append(text(maybe + (PART.has(kind) ? "built on it" : STEP[kind] || "became")));
        // Irish clann, also from clann (Scottish Gaelic)
        if (also.length) { how.append(text(p != null || parts.length ? "; also from " : maybe + "from ")); also.forEach((u, n) => { if (n) how.append(text(", ")); how.append(link(u[0], go)); if (chain.some((x) => RM().info(x).label === RM().info(u[0]).label)) how.append(text(" (" + K.langName(RM().info(u[0]).lang) + ")")); }); }
        box.append(how);
      }
      const li = el("li", "step" + (k ? "" : " here")), t = k ? link(c, go, "term") : el("b", "term", inf.label);
      const when = k || !inf.four ? (dated(k) ? year(inf.year) : "") : firstUse(rec.e);
      li.append(mark(inf), t);
      const g = k ? glossOf(c, d) : ""; if (g) li.append(el("span", "gl", g));
      li.append(el("span", "sc at", K.langName(inf.lang) + (when ? " · " + when : "")));
      box.append(li);
    }
    return box;
  }

  // ---- a run of words, comma-separated, the first few shown -------------------------------
  function words(cap, list, go, more) {
    const p = el("p", "run"); if (cap) p.append(el("span", "sc run-cap", cap));
    const put = (from, to) => list.slice(from, to).forEach((x, n) => {
      if (from + n) p.append(text(", "));
      const j = typeof x === "string" ? RM().find(x) : x;
      if (j < 0) { p.append(text(x)); return; }
      p.append(link(j, go)); if (more && more.lang && !RM().info(j).four) p.append(el("span", "from", " " + RM().info(j).lang));
    });
    const N = 14; put(0, N);
    const total = (more && more.total) || list.length;
    if (list.length > N) { const b = button("lk all", "… all " + total, () => { b.remove(); put(N, list.length); if (total > list.length) p.append(text(" and " + (total - list.length) + " more")); }); p.append(text(" "), b); }
    else if (total > list.length) p.append(text(" and " + (total - list.length) + " more"));
    return p;
  }

  // ---- the Latin short forms of English prose: what each stands for, and the rest of the set ---------
  // [the phrase as the map spells it (| between words it only has singly), its sense, the word to open if the phrase is only a form of it]
  const LATIN = {
    "ad lib": ["ad libitum", "freely, at will"], ca: ["circa", "around, approximately"], cf: ["cōnfer", "compare", "cōnferō"], eg: ["exemplī grātiā", "for example"],
    "et al": ["et alii", "and others"], etc: ["et cētera", "and the rest"], ibid: ["ibīdem", "in the same place"], ie: ["id est", "that is"], nb: ["notā bene", "note well"],
    "op cit": ["opere citātō", "in the work cited"], ps: ["post scrīptum", "written after"], qv: ["quod|vidē", "which see"], sc: ["scīlicet", "namely"], viz: ["vidēlicet", "namely"], vs: ["versus", "against"],
  };
  const shortFor = (inf) => { const k = inf.isWord && (/^(NB|PS)$/.test(inf.label) ? inf.label.toLowerCase() : inf.label.replace(/\./g, "")); return k && Object.hasOwn(LATIN, k) ? k : ""; };
  function abbreviation(k, go) {
    const p = el("p", "sense"), [phrase, sense, base] = LATIN[k], rest = el("details", "etym"), ul = el("ul", "dbl");
    p.append(text("Short for ")); phrase.split("|").forEach((w, n) => { if (n) p.append(text(" ")); const j = RM().findIn("Latin", base || w); p.append(j >= 0 ? link(j, go, "old") : el("i", null, w)); }); p.append(text(", “" + sense + "”."));
    for (const x in LATIN) { const j = x === k ? -1 : RM().find(x); if (j < 0) continue; const li = el("li"); li.append(link(j, go), el("span", "gl", " " + LATIN[x][0].replace("|", " ") + ", “" + LATIN[x][1] + "”")); ul.append(li); }
    rest.append(el("summary", "sc", "The others"), ul);
    return section("Latin abbreviation", p, rest);
  }

  function section(cap, ...nodes) { const s = el("section", "sec"); s.append(el("h3", "sc", cap), ...nodes.filter(Boolean)); return s; }

  let pairsP = null;
  const pairs = () => (pairsP = pairsP || RM().fetchGraph("doublets.json").then((r) => r.json()).catch(() => []));

  // English in print: 21 quarter-centuries from 1500, each against the word's own peak
  function chart(series, go) {
    const box = el("div", "usage"), bars = el("div", "bars"), note = el("p", "note"), list = el("div");
    const peak = series.indexOf(Math.max(...series)), when = (i) => 1500 + i * 25;
    let open = -1;
    series.forEach((v, i) => {
      const b = button("bar" + (i === peak ? " peak" : ""), null, async () => {
        [...bars.children].forEach((x, k) => x.classList.toggle("on", k === i && open !== i)); list.textContent = "";
        if (open === i) { open = -1; return; } open = i;
        const eras = await (chart.eras = chart.eras || fetch("eras.json?v=" + K.V.words).then((r) => r.json()).catch(() => ({})));
        if (open === i && eras[i]) list.append(words("Words that peaked " + when(i) + "–" + (when(i) + 24), eras[i], go));
      }, when(i) + " to " + (when(i) + 24) + ": " + v + " percent of its peak");
      const f = el("i"); f.style.height = Math.max(1.5, v) + "%"; b.append(f); bars.append(b);
    });
    const axis = el("div", "axis sc"); for (const y of [1500, 1600, 1700, 1800, 1900, 2000]) axis.append(el("span", null, y));
    note.textContent = "Most printed " + when(peak) + "–" + (when(peak) + 24) + ". Tap a bar for the words of that time.";
    box.append(bars, axis, note, list); return box;
  }

  // ---- the headword, shared by the card and the callout -------------------------------------
  function say(i, d, rec, full) {
    const inf = RM().info(i), L = inf.four, all = (rec && rec.d) || [], other = d.ipa && ownSenses(rec, full)[0] !== all[0];   // the record's sound belongs to its first word (ai the sloth, not AI)
    const ipa = other ? d.ipa : (rec && rec.i) || d.ipa || "";
    return { ipa: ipa.split(",")[0].trim(), plain: L && L.lc === "en" ? (!other && rec && rec.rs) || respell(ipa).replace(/^[^-\s]+$/, (x) => x.toLowerCase()) : ""   /* capitals mark the stressed syllable of several */ };
  }

  // the word's record (words/), one per spelling: a word that only shares the spelling (d.o) keeps to its own meaning
  const record = async (inf, d) => (inf.isWord && !d.o ? K.word(inf.label) : null);

  // the whole entry of a word that has no record in words/ (graph/f/): every sense by part of speech, a sense under the one it belongs to
  function entrySenses(runs) {
    const box = document.createDocumentFragment();
    for (const [pos, list] of runs) {
      const ol = el("ol", "senses" + (list.length === 1 ? " one" : "")); let n = 0;
      for (const s of list) { const li = el("li"); if (!n++ && pos) li.append(el("i", "pos", pos + " ")); if (Array.isArray(s)) li.append(el("span", "over", s[0].replace(/[:.]?$/, ":") + " "), text(s[1])); else li.append(text(s)); ol.append(li); }
      box.append(ol);
    }
    return box;
  }

  // A record in words/ holds every word so spelled; where the map has several (the river's bank, the money's), a card shows
  // the meanings of its own, which the entry lists, in the record's words and with its examples.
  const LISTED = /^(?:Holonyms?|Meronyms?|Coordinate terms?|Synonyms?|Antonyms?|Hypernyms?|Hyponyms?|See also|Former names?|Alternative forms?|Abbreviations?|Pitch contour|Usage note)\s?:/;   // the source files these lists among its examples
  function ownSenses(rec, full) {
    const all = (rec && rec.d) || []; if (!all.length || !full || !full.s) return all;
    const flat = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(), own = new Set();
    for (const [, list] of full.s) for (const s of list) own.add(flat(Array.isArray(s) ? s.join(" ") : s)).add(flat(Array.isArray(s) ? s[s.length - 1] : s));
    const mine = all.filter((x) => own.has(flat(x.g)) || own.has(flat(x.g.slice(x.g.indexOf(": ") + 2))));
    return mine.length ? mine : all;
  }

  async function build(i, go, o) {
    const inf = RM().info(i), L = inf.four, d = await RM().details(i), [rec, full] = await Promise.all([record(inf, d), d.f ? RM().entry(i) : {}]);
    const card = el("article", "card"); card.lang = L ? L.lc : "";
    // headword
    const head = el("header", "chead"), top = el("div", "ctop");
    top.append(mark(inf), el("span", "sc", K.langName(inf.lang) + (L ? "" : year(inf.year) ? " · " + year(inf.year) : "")), K.starWord(inf.label, inf.lang));
    const pos = [...new Set(ownSenses(rec, full).map((s) => s.p).filter(Boolean))];
    const span = Math.max(...inf.label.split(/[\s-]+/).map((w) => w.length));
    head.append(top, el("h2", "cword" + (L ? "" : " old") + (span > 22 ? " xlong" : span > 15 ? " long" : ""), inf.label));
    const s = say(i, d, rec, full), sound = el("div", "csay"), key = el("div");
    if (d.tr) sound.append(el("span", "tr", d.tr));
    if (s.plain) sound.append(el("span", "plain", s.plain));
    if (s.ipa) {
      const b = L && L.lc === "en" ? button("ipa", s.ipa, () => { if (key.firstChild) key.textContent = ""; else key.append(ipaKey(s.ipa)); b.setAttribute("aria-expanded", String(!!key.firstChild)); }, "Pronunciation " + s.ipa + ". Show the key") : el("span", "ipa", s.ipa);
      sound.append(b);
    }
    if (L && L.bcp && (K.SP || (rec && rec.au))) sound.append(button("hear", "Listen", () => listenTo(inf.label, L.lc, rec), "Hear " + inf.label));
    if (sound.firstChild) head.append(sound, key);
    card.append(head);
    // meaning
    const ab = shortFor(inf), mine = ownSenses(rec, full), senses = mine.filter((x) => !(ab && /^Abbreviation of Latin /.test(x.g)));   // the section below says it
    if (ab) card.append(abbreviation(ab, go));
    const mean = el("section", "sec mean");
    if (senses.length) {
      const ol = el("ol", "senses");
      senses.forEach((x) => { const li = el("li"); if (pos.length > 1 || pos[0]) li.append(el("i", "pos", x.p + " ")); if (x.dom) li.append(el("span", "from", x.dom.replace(/-/g, " ") + " ")); li.append(text(x.g)); if (x.x && !LISTED.test(x.x)) li.append(el("span", "ex", " “" + x.x + "”")); ol.append(li); });
      if (senses.length === 1) ol.classList.add("one");
      mean.append(ol);
    } else if (full.s && !ab) mean.append(entrySenses(full.s));
    else if ((d.g || (d.o && d.sd)) && !ab) mean.append(el("p", "sense", d.g || d.sd));
    if (rec && rec.rel && rec.rel.l) { const j = RM().find(rec.rel.l), p = el("p", "run"); p.append(text((rec.rel.t || "from") + " "), j >= 0 ? link(j, go) : text(rec.rel.l)); mean.append(p); }
    if (rec && rec.s && rec.s.length && (!d.f || mine[0] === rec.d[0])) mean.append(words("Synonyms", rec.s, go));
    if (rec && rec.a && rec.a.length) mean.append(words("Opposites", rec.a, go));
    if (rec && rec.vars && rec.vars.length) mean.append(words("Also spelled", rec.vars, go));
    const twins = RM().spelledAlike(i).filter((j) => j !== i && RM().info(j).parent >= 0);
    if (twins.length) {
      const p = el("p", "run"); p.append(el("span", "sc run-cap", "Same spelling, other origin"));
      twins.slice(0, 5).forEach((j, n) => { if (n) p.append(text("; ")); const b = link(j, go); b.textContent = "from " + RM().info(RM().info(j).parent).label; p.append(b, el("span", "from", " " + RM().info(RM().info(j).parent).lang)); });
      mean.append(p);
    }
    if (mean.firstChild) card.append(mean);
    // where it came from
    // a point with an entry of its own (d.f) shows that entry's history or none: WASP isn't "from Old English wæsp"
    const own = d.f ? full.e : !d.o && rec && rec.e, line = await lineage(i, d, { e: own }, go), prose = own ? window.EtymParse.display(inf.label, own.replace(/ ?\[Term\?\]/g, "")) : "";   // full.e: of several words spelled alike, this one's own
    let more = null;
    if (prose) { more = el(line ? "details" : "div", "etym"); if (line) more.append(el("summary", "sc", "In the dictionary’s words")); {
      // some set out their cognates as a bulleted list, which arrives as one run of text with stars
      const bits = prose.split(/(?:^|\s)\*+:?\s(?=[\p{L}“‘"(*])/u); if (bits[0]) more.append(el("p", null, bits[0]));
      if (bits.length > 1) { const ul = el("ul", "etym-list"); bits.slice(1).forEach((b) => ul.append(el("li", null, b))); more.append(ul); }
    } }
    if (line || more) card.append(section("Where it came from", line, more));
    // what came from it
    const kids = RM().children(i).map((j) => RM().info(j)), out = [], en = d.en || [];
    if (en.length) out.push(words(L && L.lc === "en" ? "" : "English", en, go, { total: d.ne }));
    for (const M of K.LANGS.slice(1)) { const a = kids.filter((x) => x.four === M).sort((a, b) => b.under - a.under).map((x) => x.idx); if (a.length) out.push(words(M.own, a, go)); }
    const older = kids.filter((x) => !x.four).sort((a, b) => b.under - a.under).map((x) => x.idx); if (older.length) out.push(words("Older and other languages", older, go, { lang: 1 }));
    if (d.ux && d.ux.length) out.push(words("Used as it is in English", d.ux, go));
    if (out.length) card.append(section("What came from it", ...out));
    // doublets: this word's, or the pairs that part at this older form
    const dbl = d.dbl || [], split = inf.isWord || !d.en ? [] : (await pairs()).filter((p) => p[2] === i);
    if (dbl.length || split.length) {
      const ul = el("ul", "dbl");
      dbl.forEach((p) => { const li = el("li"), v = p[1] != null ? RM().info(p[1]) : null; li.append(button("lk", p[0], () => o.fork(i, [p]))); if (v) li.append(el("span", "gl", " parted at " + v.label), el("span", "from", " " + v.lang)); ul.append(li); });
      const put = (list) => list.forEach((p) => { const li = el("li"); li.append(link(p[0], go), text(" and "), link(p[1], go)); ul.append(li); });
      put(split.slice(0, 12)); if (split.length > 12) { const li = el("li"), b = button("lk all", "… all " + split.length, () => { li.remove(); put(split.slice(12)); }); li.append(b); ul.append(li); }
      card.append(section("Doublets", el("p", "note", split.length ? "These reached English from this one form by different roads." : "The same source, come into English by another road. Tap one to see the fork on the map."), ul));
    }
    // examples (French, German): easiest first; one can be your next excerpt in Learn
    if (L && (L.lc === "fr" || L.lc === "de")) {
      let rows = null; try { const c = Math.floor(i / 1024); if ((await exFiles()).includes(c)) rows = (await (await RM().fetchGraph("ex/" + c + ".json")).json())[i]; } catch (e) {}
      if (rows && rows.length) card.append(section("Examples", ...rows.map(([lc, t, a, band, k]) => {
        const r = el("div", "exrow"), p = el("p", "ex", "“" + t + "”"); p.lang = lc; if (a) p.append(el("span", "sc by", a));
        const q = () => fetch("reader/" + lc + "/q/" + band + ".json?v=" + K.V.reader).then((x) => x.json()).then((b) => b[k]);
        const acts = el("div", "exacts");
        acts.append(button("btn", "Translate", (e) => { const b = e.currentTarget; q().then((x) => { window.CartaLearn.queue(lc, x); window.CartaLearn.open(lc); }).catch(() => { b.textContent = "Couldn’t load it"; setTimeout(() => { b.textContent = "Translate"; }, 2500); }); }), K.star(() => K.excerpts.has(t), () => q().then((x) => K.excerpts.toggle(lc, x)).catch(() => K.excerpts.has(t))));
        r.append(p, acts); return r;
      })));
    }
    if (inf.isWord) { const u = await K.usage(inf.label); if (u && u.some((v) => v > 0)) card.append(section("In print", chart(u, go))); }
    return card;
  }

  // ---- the callout: the word pinned to its dot ------------------------------------------------
  async function callout(i, acts) {
    const inf = RM().info(i), d = await RM().details(i), [rec, full] = await Promise.all([record(inf, d), d.f ? RM().entry(i) : {}]), s = say(i, d, rec, full), box = document.createDocumentFragment();
    const top = el("div", "ctop"), from = await donor(i);
    top.append(mark(inf), el("span", "sc", K.langName(inf.lang) + (inf.four ? (from ? " · " + from : "") : year(inf.year) ? " · " + year(inf.year) : "")), K.starWord(inf.label, inf.lang));
    const h = el("div", "co-head"); h.append(el("span", "co-word" + (inf.four ? "" : " old"), inf.label));
    if (s.plain || s.ipa) h.append(el("span", "co-say", s.plain || s.ipa));
    box.append(top, h);
    const mine = ownSenses(rec, full), g = (mine[0] && mine[0].g) || d.g || d.sd || ""; if (g) box.append(el("p", "co-def", g));
    // the line of descent in brief: the oldest form, up to three stages, the word; a stage spelled like the one before it is dropped
    let chain = [i].concat(RM().lineage(i)).reverse().map((j) => RM().info(j)); chain = chain.filter((x, k) => !k || k === chain.length - 1 || x.label.toLowerCase() !== chain[k - 1].label.toLowerCase());
    if (chain.length > 5) chain = [chain[0], null, ...chain.slice(-3)];
    // an older form means little by itself: the familiar words that came from it
    const kin = inf.four ? [] : [...new Set([RM().nameOf(i), ...(d.en || []).slice(0, 12)].filter(Boolean))].filter((w, k, all) => !all.some((v, n) => n < k && (w === v + "s" || w === v + "es"))).slice(0, 4);
    if (kin.length) { const more = (d.ne || 0) - kin.length; box.append(el("p", "co-kin", "Gave us " + kin.join(", ") + (more > 0 ? " and " + more.toLocaleString("en") + " more" : ""))); }
    if (chain.length > 1) { const p = el("p", "co-chain"); chain.forEach((x, k) => { if (k) p.append(el("span", "arr", " → ")); p.append(x ? el(k === chain.length - 1 ? "b" : "i", null, x.label) : text("…")); }); box.append(p); }
    else if (d.ne && !kin.length) box.append(el("p", "co-chain", d.ne + (d.ne === 1 ? " English word comes" : " English words come") + " from this"));
    const a = el("div", "co-acts"); acts(d).forEach((b) => a.append(b)); box.append(a);
    return box;
  }

  // the caption while a line of descent is traced: one plain sentence a step
  const VERB = { inh: "Inherited into", bor: "Borrowed into", lbor: "Borrowed by scholars into", via: "Passed into", cal: "Translated piece by piece into", cmp: "Built into", aff: "Built into" };
  async function caption(j, parent) {
    const inf = RM().info(j), d = await RM().details(j), g = !inf.four && d.g ? " “" + first(d.g) + "”" : "", when = inf.four ? "" : year(inf.year);
    return { when, line: parent < 0 ? inf.lang + " " + inf.label + g + ": the oldest form on record" : RM().info(parent).lang === inf.lang ? "Became " + inf.label + g + ", still in " + inf.lang : (VERB[kindOf(d, parent)] || "Passed into") + " " + inf.lang + " as " + inf.label + g };
  }

  window.CartaCard = { build, callout, caption, respell, firstUse };
})();
