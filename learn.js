// Learn (one of the four divisions; divisions.js). French and German excerpts pitched just past
// what you know; you write the English under them; Check marks it. Tap a word and the map opens
// in a window between the excerpt and your English. Quiz brings back the words you keep missing.
//
// Data: reader/<fr|de>/ (scripts/build-reader.py). Progress lives on this device
// (localStorage "carta.read.<lc>", v2), keyed by dictionary entry, as the reader kept it, so
// nothing learned before is lost. The current excerpt and your half-written English are saved as
// you go (iOS closes home-screen apps in the background).
(function () {
  "use strict";
  const LANG = { fr: { name: "French", own: "Français" }, de: { name: "German", own: "Deutsch" } };
  const V = "13"; // reader/ files (bump when reader/ is rebuilt)
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const button = (cls, txt, label) => { const b = el("button", cls, txt); b.type = "button"; if (label) b.setAttribute("aria-label", label); return b; };
  const get = (p) => fetch("reader/" + p + "?v=" + V).then((r) => { if (!r.ok) throw new Error(p); return r.json(); });
  const RM = () => window.RootMap;
  // ---- grammar (scripts/build-grammar.py, PLAN-GRAMMAR.md): the dictionary's readings of each form in Learn's
  // texts, a lemma's own forms (article and plural, separable split, principal parts), and the term cards ----
  const GR = {};
  const shardOf = (s) => { const k = s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss").replace(/œ/g, "oe").replace(/æ/g, "ae")[0] || ""; return k >= "a" && k <= "z" ? k : "_"; };
  function gram(l) {
    if (!GR[l]) GR[l] = { base: Promise.all([get(l + "/gram/tags.json"), get(l + "/gram/lemma.json")]).then(([t, m]) => ({ t, m })).catch(() => null), sh: {} };
    return GR[l];
  }
  let TERMS = null;
  const terms = () => TERMS || (TERMS = get("grammar/terms.json").then((a) => Object.fromEntries(a.map((c) => [c.t, c]))).catch(() => ({})));
  function readingsOf(l, s, i) {
    const g = gram(l), k = shardOf(s), sh = g.sh[k] || (g.sh[k] = get(l + "/gram/" + k + ".json").catch(() => ({})));
    return Promise.all([g.base, sh]).then(([b, m]) => (b ? ((m[s] || {})[i] || []).map((r) => b.t.r[r].map((x) => b.t.t[x])) : []));
  }
  const lemmaOf = (l, i) => gram(l).base.then((b) => (b && b.m[i]) || null);
  // tag → the term whose card it opens (same table as TERM in scripts/build-grammar.py)
  const TERM_OF = { "first-person": "first person", "second-person": "second person", "third-person": "third person",
    "subjunctive-i": "subjunctive", "subjunctive-ii": "subjunctive", historic: "past historic" };
  const SHOW = { "subjunctive-i": "subjunctive I", "subjunctive-ii": "subjunctive II", historic: "past historic", "first-person": "first", "second-person": "second", "third-person": "third" };
  const CAT = [["person", /-person$/], ["case", /^(nominative|accusative|dative|genitive|vocative|ablative|locative)$/], ["number", /^(singular|plural)$/],
    ["gender", /^(masculine|feminine|neuter)$/], ["tense", /^(present|past|preterite|imperfect|perfect|pluperfect|future|historic)$/],
    ["mood", /^(indicative|subjunctive|subjunctive-i|subjunctive-ii|imperative|conditional)$/], ["form", /^(infinitive|participle|gerund|supine)$/],
    ["voice", /^(active|passive|reflexive)$/], ["degree", /^(comparative|superlative)$/], ["decl", /^(strong|weak|mixed)$/], ["use", /^(predicative|attributive)$/]];
  const ORDER = ["first-person", "second-person", "third-person", "nominative", "accusative", "dative", "genitive", "vocative", "ablative", "locative",
    "singular", "plural", "masculine", "feminine", "neuter", "present", "preterite", "past", "imperfect", "perfect", "pluperfect", "future", "historic",
    "indicative", "subjunctive", "subjunctive-i", "subjunctive-ii", "conditional", "imperative"];
  // readings that differ in one respect only are said once ("nominative, accusative or dative singular"); every reading
  // the dictionary lists is kept: the sentence decides which one it is, the app does not guess
  function groupReadings(rs) {
    const R = rs.map((tags) => {
      const t = new Set(tags);
      if (t.has("subjunctive-i") || t.has("subjunctive-ii")) t.delete("subjunctive");
      if (t.has("historic")) t.delete("past");
      const o = {}; for (const x of t) { const c = CAT.find(([, re]) => re.test(x)); if (c) (o[c[0]] = o[c[0]] || new Set()).add(x); }
      return o;
    }).filter((o) => Object.keys(o).length);
    const same = (x, y) => x && y && x.size === y.size && [...x].every((v) => y.has(v));
    // a reading another one already contains says nothing more (Türhüter: "plural" beside "nominative plural")
    const inside = (A, B) => Object.keys(A).every((c) => B[c] && [...A[c]].every((v) => B[c].has(v)));
    for (let a = R.length - 1; a >= 0; a--) if (R.some((B, b) => b !== a && inside(R[a], B) && !(inside(B, R[a]) && b > a))) R.splice(a, 1);
    // merge along one respect at a time, case first: each number gets one list of cases
    for (const cat of ["case", "gender", "person", "mood", "tense", "number", "form", "voice", "degree", "decl", "use"]) {
      for (let again = true; again;) {
        again = false;
        outer: for (let a = 0; a < R.length; a++) for (let b = a + 1; b < R.length; b++) {
          const A = R[a], B = R[b]; let ok = !!(A[cat] && B[cat]);
          for (const c of new Set([...Object.keys(A), ...Object.keys(B)])) if (ok && c !== cat && !same(A[c], B[c])) ok = false;
          if (ok) { for (const v of B[cat]) A[cat].add(v); R.splice(b, 1); again = true; break outer; }
        }
      }
    }
    const rank = (o) => CAT.map(([c]) => (o[c] ? Math.min(...[...o[c]].map((v) => { const k = ORDER.indexOf(v); return k < 0 ? 99 : k; })) : 99));
    return R.sort((a, b) => { const x = rank(a), y = rank(b); for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return x[k] - y[k]; return 0; });
  }
  function formLine(rs, known) {
    const box = el("span", "ln-form");
    groupReadings(rs).forEach((o, k) => {
      if (k) box.appendChild(document.createTextNode("; or "));
      let first = true;
      for (const [c] of CAT) {
        const vs = o[c]; if (!vs) continue;
        const list = [...vs].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
        if (!first) box.appendChild(document.createTextNode(list.length > 1 ? ", " : " "));
        list.forEach((v, j) => {
          if (j) box.appendChild(document.createTextNode(j === list.length - 1 ? " or " : ", "));
          const term = TERM_OF[v] || v, label = SHOW[v] || v;
          if (known[term]) { const b = button("ln-term", label); b.dataset.term = term; b.addEventListener("click", (e) => { e.stopPropagation(); openTerm(term); }); box.appendChild(b); } else box.appendChild(document.createTextNode(label));
        });
        if (c === "person") box.appendChild(document.createTextNode(" person"));
        first = false;
      }
    });
    return box;
  }
  // a lemma's own forms: das Gesetz · die Gesetze; aussprechen (aus … sprechen) · sprach aus, ausgesprochen
  const VOWEL = /^[aeiouyàâäéèêëîïôöùûüœæh]/i;
  function lemmaForms(l, title, m) {
    if (!m) return null;
    if (m.sp || m.pp) return { head: m.sp ? title + " (" + m.sp.replace(".", " … ") + ")" : title, sub: (m.pp || []).filter(Boolean).join(", ") };
    if (!m.g && !m.po) return null;
    const pl = (m.pl || [])[0];
    if (l === "de") {
      if (m.po) return { head: "die " + title, sub: "" };
      const A = { m: "der", f: "die", n: "das" }, arts = [...new Set(m.g.split("").map((g) => A[g]).filter(Boolean))];
      return { head: arts.join(" or ") + " " + title, sub: pl ? "die " + pl : "" };
    }
    if (m.po) return { head: (VOWEL.test(title) ? "des " : "les ") + title, sub: "" };
    const v = VOWEL.test(title), A = v ? { m: "un", f: "une" } : { m: "le", f: "la" };
    const arts = [...new Set(m.g.split("").map((g) => A[g]).filter(Boolean))];
    return { head: arts.join(" or ") + " " + title, sub: pl ? (v ? "des " : "les ") + pl : "" };
  }
  function openTerm(t) { if (window.CartaGrammar) window.CartaGrammar.open(t, lc); }

  const pref = (k, d) => { try { const v = localStorage.getItem("carta.read." + k); return v == null ? d : v; } catch (e) { return d; } };

  // ---- speech: the device's own voices, touched only when you press Listen (iOS: waking the
  // speech engine pauses the music you're playing) ----
  const SP = window.speechSynthesis || null;
  const BCP = { fr: "fr-FR", de: "de-DE" };
  const RATES = [1, 0.8, 0.6];
  function voiceFor(lc) {
    if (!SP) return null;
    const vs = SP.getVoices().filter((v) => v.lang && v.lang.replace("_", "-").toLowerCase().startsWith(lc));
    if (!vs.length) return null;
    // the Mac lists a row of novelty and synthesizer voices under every language (Eddy, Flo, Grandma…,
    // Bells, Zarvox…): they come last. The language's own named voices and the system default come first.
    const NOVEL = /^(Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley|Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Junior|Kathy|Ralph)\b/i;
    const OWN = { de: /^(Anna|Petra|Markus|Viktor|Yannick|Helena|Martin)\b/i, fr: /^(Thomas|Amélie|Amelie|Audrey|Aurélie|Aurelie|Marie|Jacques|Daniel)\b/i };
    const best = (v) => (NOVEL.test(v.name) ? -8 : 0) + (v.lang.replace("_", "-") === BCP[lc] ? 4 : 0) + (/premium|enhanced|natural|neural|siri/i.test(v.name) ? 2 : 0) + (OWN[lc].test(v.name) ? 2 : 0) + (v.default ? 1 : 0) + (v.localService ? 1 : 0);
    return vs.sort((a, b) => best(b) - best(a))[0];
  }
  let reading = false, utter = null, watch = 0;
  function stopSpeech() { clearTimeout(watch); if (SP && reading) SP.cancel(); reading = false; utter = null; if (page) page.querySelectorAll(".ln-reading").forEach((x) => x.classList.remove("ln-reading")); const b = page && page.querySelector(".ln-listen"); if (b) b.textContent = "Listen"; }
  // Safari (Mac above all) loses speech in three ways, each handled here: speak() straight after
  // cancel() is swallowed (so cancel only when something is playing, and then wait a moment); an
  // utterance nobody holds on to is collected before it sounds (so `utter` holds it); and some
  // listed voices are not installed and play silence (so if nothing has started after a moment,
  // say it again with the system's own voice for the language).
  function say(plain) {
    const v = plain ? null : voiceFor(lc), u = new SpeechSynthesisUtterance(cur.t);
    u.lang = v ? v.lang : BCP[lc]; if (v) u.voice = v;
    u.rate = RATES[+pref("rate", "0") || 0] * 0.95;
    const spans = [...page.querySelectorAll(".ln-ex .ln-w")];
    let started = false;
    u.onstart = () => { started = true; };
    u.onboundary = (e) => { started = true; if (e.name === "word" || e.name == null) spans.forEach((x) => x.classList.toggle("ln-reading", +x.dataset.s <= e.charIndex && e.charIndex < +x.dataset.e)); };
    u.onend = () => { if (utter === u) stopSpeech(); };
    const retry = () => { if (u.again) return; u.again = 1; SP.cancel(); setTimeout(() => { if (utter === u) say(true); }, 120); };
    u.onerror = () => { if (utter !== u || u.again) return; if (!started && !plain) retry(); else stopSpeech(); };
    utter = u; reading = true;
    if (SP.paused) SP.resume();
    SP.speak(u);
    clearTimeout(watch);
    if (!plain) watch = setTimeout(() => { if (utter === u && !started) retry(); }, 1800);
  }
  // a tapped word, said once, slowly (inside the tap, so iOS allows it)
  let wordU = null;
  function sayWord(text) {
    if (!SP || !text) return;
    if (reading) stopSpeech();
    const v = voiceFor(lc), u = new SpeechSynthesisUtterance(text);
    u.lang = v ? v.lang : BCP[lc]; if (v) u.voice = v;
    u.rate = 0.5;
    wordU = u;   // held, or Safari collects it before it sounds
    u.onend = u.onerror = () => { if (wordU === u) wordU = null; };
    const go = () => { if (wordU === u) { if (SP.paused) SP.resume(); SP.speak(u); } };
    if (SP.speaking || SP.pending) { SP.cancel(); setTimeout(go, 120); } else go();
  }
  function listen() {
    if (!SP || !cur) return;
    if (reading) { stopSpeech(); return; }
    page.querySelector(".ln-listen").textContent = "Stop";
    if (SP.speaking || SP.pending) { SP.cancel(); reading = true; setTimeout(() => { if (reading && !utter) say(false); }, 120); }
    else say(false);
  }

  // ---- data ----
  const D = {};
  function load(lc) {
    if (D[lc]) return D[lc].ready;
    const d = (D[lc] = { bands: new Map() });
    d.ready = Promise.all([get(lc + "/index.json"), get(lc + "/lex.json"), get(lc + "/phrases.json").catch(() => [])])
      .then(([idx, lex, ph]) => { d.idx = idx; d.lex = lex; d.ph = ph || []; });
    d.ready.catch(() => { delete D[lc]; });
    return d.ready;
  }
  // whole works read in order (scripts/build-works.py): reader/<lc>/works/<slug>.json = [{id, t, ps: [excerpt…]}]
  const WORKS = { de: [{ slug: "kafka", name: "Kafka", author: "Franz Kafka" }] };
  function works(l, slug) { const d = D[l]; d.works = d.works || {}; if (!d.works[slug]) d.works[slug] = get(l + "/works/" + slug + ".json").catch(() => { delete d.works[slug]; return []; }); return d.works[slug]; }
  // paragraph k of a work, as an excerpt (a copy: the excerpt's words are converted in place later)
  function workPara(slug, list, id, k) {
    const w = list.find((x) => x.id === id); if (!w || k >= w.ps.length) return null;
    const p = w.ps[k];
    return Object.assign({}, p, { w: p.w.map((x) => x.slice()), wk: slug + "/" + id, wi: k, wn: w.ps.length, r: p.r + " · " + (k + 1) + " of " + w.ps.length });
  }
  function band(b) { const d = D[lc]; if (!d.bands.has(b)) d.bands.set(b, get(lc + "/q/" + b + ".json").catch(() => [])); return d.bands.get(b); }

  // ---- progress (as the reader kept it) ----
  const SKEY = (lc) => "carta.read." + lc;
  function loadState(l) { try { const s = JSON.parse(localStorage.getItem(SKEY(l))); if (s && s.v === 2) return s; } catch (e) {} return null; }
  // mt (and m on a word, a time on a word you know) let two devices' copies be merged: sync.js
  function save() { if (st) { st.mt = Date.now(); try { localStorage.setItem(SKEY(lc), JSON.stringify(st)); } catch (e) {} if (window.CartaSync) CartaSync.touch(); } }
  const LEVELS = { fr: [[0, "None yet", 999, "Mostly cognates to start"], [1, "A little", 55, "The few hundred commonest words"], [2, "Some", 45, "Can read simple sentences"], [3, "Plenty", 38, "Reads with a dictionary"]],
    de: [[0, "None yet", 999, "Mostly cognates to start"], [1, "High school, rusty", 52, "The commonest words come back fast"], [2, "Some", 45, "Can read simple sentences"], [3, "Plenty", 38, "Reads with a dictionary"]] };
  const levelOf = (l, s) => Math.max(0, LEVELS[l].filter((x) => s.z <= x[2]).length - 1);
  const DAY = 864e5, INT = [8 * 6e4, DAY, 3 * DAY, 8 * DAY, 21 * DAY];
  const today = () => { const d = new Date(); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); };
  const wk = (L) => (L[8] ? L[0] + "#" + L[8] : L[0]);
  function lrn(w) { const x = st.learn[w]; if (x == null) return null; if (typeof x === "number") st.learn[w] = { n: x, s: 0, due: 0 }; return st.learn[w]; }
  const isDue = (x) => x && x.due <= Date.now();
  function lapse(x) { if (x.s > 0 || x.n > 0) x.e = Math.max(0.55, (x.e || 1) - (x.s > 0 ? 0.2 : 0.1)); x.n++; x.s = 0; x.m = Date.now(); }
  // read past it (or picked it in the quiz) once it had faded a little: it held
  function held(w, x, now) {
    x.s++; x.m = Date.now();
    if (x.s >= INT.length) { delete st.learn[w]; st.known[w] = Date.now(); st.grad = (st.grad || 0) + 1; }
    else { x.e = Math.min(1.6, (x.e || 1) + 0.04); x.due = now + INT[x.s] * (x.e || 1) * (0.85 + Math.random() * 0.3); }
  }
  function adapt(r, n) {
    if (r == null || n < 3) return;
    const h = (st.hist = (st.hist || []).concat([r]).slice(-8));
    if (h.length < 4) return;
    const avg = h.slice(-5).reduce((a, b) => a + b, 0) / Math.min(5, h.length);
    st.z0 = st.z0 || st.z;
    if (avg >= 0.85 && st.z > 26) { st.z = st.z > 70 ? 62 : st.z - 2; st.hist = []; }
    else if (avg < 0.5 && st.z < st.z0 + 8) { st.z += 2; st.hist = []; }
  }
  function known(i) {
    const L = D[lc].lex[i]; if (!L) return false;
    const w = wk(L), x = lrn(w);
    if (x) return x.s >= 2;
    if (st.known[w]) return true;
    return L[3] >= st.z || (L[5] === 1 && L[3] >= 25);
  }
  const idOf = (x) => (Array.isArray(x) ? x[2] : x);
  const isName = (i) => i === -2 || (i >= 0 && D[lc].lex[i][7] & 1);
  const dueIn = (q) => { let n = 0; for (const y of q.w) { const i = idOf(y); if (i >= 0 && isDue(lrn(wk(D[lc].lex[i])))) n++; } return n; };
  const unknownIn = (q) => { const u = new Set(); let n = 0; for (const x of q.w) { const i = idOf(x); n++; if (isName(i)) continue; if (i < 0 || !known(i)) u.add(i < 0 ? "?" + n : i); } return u; };
  const keyOf = (q) => q.a + "|" + q.t.slice(0, 40);

  // a sentence break inside the excerpt: end punctuation, then (after a quote or dash) a capital
  const MULTI = /[.!?…»"”]\s+[«"“—–-]?\s*[A-ZÀ-ÖØ-Þ]/;
  async function pick() {
    const d = D[lc], ids = [...Array(d.idx.bands.length).keys()];
    const good = [], near = []; let fewest = null, fewestShare = 2;
    const oneOnly = levelOf(lc, st) === 0;   // the first level: one sentence at a time
    for (const b of ids) {
      for (const q of await band(b)) {
        if (st.seen[keyOf(q)]) continue;
        if (oneOnly && MULTI.test(q.t.trim())) continue;
        if (st.queue && st.queue.length) break;
        const u = unknownIn(q).size, cov = 1 - u / q.w.length;
        if (u >= 1 && u <= 3 && cov >= 0.85) good.push(q); else if (u <= 6 && cov >= 0.7) near.push([u, q]);
        else if (u / q.w.length + Math.random() * 0.02 < fewestShare) { fewestShare = u / q.w.length; fewest = q; }
      }
      if (good.length >= 25 && (!Object.keys(st.learn).length || good.some((q) => dueIn(q) > 0) || b > ids[0] + 12)) break;
    }
    if (good.length) {
      // an excerpt the dictionary also gives in English comes first, so Check can show it
      const tr = good.filter((q) => q.en); if (tr.length) good.splice(0, good.length, ...tr);
      const due = good.filter((q) => dueIn(q) > 0);
      if (due.length && Math.random() < 0.75) return due[Math.floor(Math.random() * Math.min(due.length, 12))];
      return good[Math.floor(Math.random() * Math.min(good.length, 25))];
    }
    near.sort((a, b) => a[0] - b[0] || (b[1].en ? 1 : 0) - (a[1].en ? 1 : 0));
    return near.length ? near[Math.floor(Math.random() * Math.min(near.length, 8))][1] : fewest;
  }

  // ---- the meaning check: every content word's dictionary sense should turn up in your English ----
  const STOP = new Set("the a an of to in on at by for from with and or as be is are was were it its this that these those one someone something someplace sth sb used form not no very more most also".split(" "));
  const SKIP_POS = /^(article|det|pron|prep|postp|conj|particle|contraction|intj|interfix|punct|num)/i;
  const CHECK_MAX_Z = 62;
  const stem = (w) => w.toLowerCase().replace(/(ing|ed|es|s|ly)$/, "").slice(0, 5);
  function senseStems(g) {
    const out = new Set();
    for (const part of g.split(/[;,/]|\bor\b/)) for (const m of part.toLowerCase().replace(/\([^)]*\)/g, " ").match(/[a-z]+/g) || []) { if (m.length >= 3 && !STOP.has(m)) out.add(stem(m)); }
    return out;
  }
  const near = (m, g) => m === g || (g.length >= 4 && m.length >= 4 && (m.startsWith(g.slice(0, 4)) || g.startsWith(m.slice(0, 4))));
  // the same spelling with another origin (Weide 1 "pasture", Weide 2 "willow"): which one an
  // excerpt means isn't in the data, so the card shows them all and Check accepts any of them
  function homsOf(i) {
    const d = D[lc]; if (!d.homs) { d.homs = new Map(); d.lex.forEach((L, j) => { if (L[8]) { const a = d.homs.get(L[0]) || []; a.push(j); d.homs.set(L[0], a); } }); }
    const L = d.lex[i]; return L ? (d.homs.get(L[0]) || []).filter((j) => j !== i) : [];
  }
  // German separable verbs come apart in a main clause: "tut mir … weh" is wehtun "to hurt",
  // not tun "to do" + weh "sore". For each word, the particle + verb entry it forms with a verb
  // in the same sentence, if the dictionary has one: { [token k]: lex index of the whole verb }.
  function sepVerbs(q) {
    if (lc !== "de") return {};
    const d = D[lc];
    if (!d.titleIx) { d.titleIx = new Map(); d.lex.forEach((L, j) => { if (!d.titleIx.has(L[0])) d.titleIx.set(L[0], j); }); }
    const out = {}, toks = q.w.map((y) => ({ s: y[0], e: y[1], i: idOf(y) }));
    const sent = (t) => q.t.slice(0, t.s).split(/[.!?;:]/).length;   // which sentence a token is in
    toks.forEach((p, k) => {
      const part = q.t.slice(p.s, p.e).toLowerCase(); if (part.length < 2) return;
      toks.forEach((v, m) => {
        if (m === k || v.i < 0 || out[k] != null || sent(v) !== sent(p)) return;
        const V = d.lex[v.i]; if (!V || !/verb/.test(V[2] || "")) return;
        const j = d.titleIx.get(part + V[0]);
        if (j != null && /verb/.test(d.lex[j][2] || "")) { out[k] = j; if (out[m] == null) out[m] = j; }
      });
    });
    return out;
  }
  // phrases the dictionary has (il y a "there is", es gibt, faire attention), set in the excerpt
  // by scripts/build-phrases.py as q.p = [[phrase id, word k, word k, …]]: { [word k]: phrase }
  function phrasesIn(q) {
    const out = {}, P = D[lc].ph || [];
    for (const x of q.p || []) { const ph = P[x[0]]; if (!ph) continue; const o = { t: ph[0], g: ph[1], ks: x.slice(1) }; for (const k of o.ks) out[k] = o; }
    return out;
  }
  function judge(q, text) {
    const mine = (text.match(/[A-Za-z]+/g) || []).map((w) => [w, stem(w)]);
    const got = [], missed = [], hitStems = new Set(), byTitle = new Map(), res = {}, sep = sepVerbs(q), phr = phrasesIn(q);
    for (const [k, y] of q.w.entries()) {
      const i = idOf(y); if (!(i >= 0)) continue;
      const L = D[lc].lex[i]; if (!L || !L[1] || L[7] & 9 || SKIP_POS.test(L[2] || "") || L[3] >= CHECK_MAX_Z) continue;
      if (byTitle.has(L[0])) { res[i] = byTitle.get(L[0]); continue; }
      const gs = senseStems(L[1]); if (!gs.size) continue;
      if (sep[k] != null) senseStems(D[lc].lex[sep[k]][1] || "").forEach((g) => gs.add(g));
      if (phr[k]) senseStems(phr[k].g).forEach((g) => gs.add(g));   // il y avait: "there was" counts for all three   // weh (in "tut … weh"): "hurt" counts
      for (const j of homsOf(i).concat(Array.isArray(y) && y[3] != null ? [y[3]] : [])) { const A = D[lc].lex[j]; if (A && A[0] === L[0] && A[1]) senseStems(A[1]).forEach((g) => gs.add(g)); }
      let hit = null;
      for (const g of gs) for (const [, m] of mine) if (near(m, g)) { hit = m; break; }
      if (!hit && L[4]) { const c = stem(L[4]); for (const [, m] of mine) if (m.length >= 4 && m.startsWith(c.slice(0, 4))) hit = m; }
      if (hit) hitStems.add(hit);
      res[i] = !!hit; byTitle.set(L[0], !!hit);
      (hit ? got : missed).push(L);
    }
    return { got, missed, res, hitStems };
  }

  // ---- state of the division ----
  let page, scroll, lc = null, st = null, cur = null, view = "landing", tapped = null, inlayOpen = false, checked = null;
  let tappedHere = new Set();
  const S = { get() { try { return JSON.parse(localStorage.getItem("carta.learn")) || {}; } catch (e) { return {}; } }, set(v) { try { localStorage.setItem("carta.learn", JSON.stringify(v)); } catch (e) {} } };
  function remember() { S.set({ view, lc }); }

  // ---- landing: one row per language ----
  function landing() {
    view = "landing"; remember(); closeInlay(); stopSpeech();
    page.classList.remove("ln-holed");
    scroll.innerHTML = "";
    const box = el("div", "ln-block ln-landing");
    const head = el("header", "dv-head"); head.appendChild(el("span", "sc", "Learn")); box.appendChild(head);
    const row = (name, sub, acts) => {
      const r = el("section", "ln-row");
      const t = el("div", "ln-row-top"); t.append(el("span", "ln-row-name", name), el("i", "ln-row-sub", sub || "")); r.appendChild(t);
      const a = el("div", "ln-row-acts"); acts.forEach((x) => a.appendChild(x)); r.appendChild(a);
      box.appendChild(r);
    };
    const big = (label, sub, fn, off) => {
      const b = button("ln-big"); b.append(el("span", null, label), el("i", null, sub || "")); if (off) b.disabled = true; else b.addEventListener("click", fn); return b;
    };
    const nEn = window.Carta && Carta.savedEn ? Carta.savedEn().length : 0;
    row("English", "", [big("Quiz", nEn ? nEn + (nEn === 1 ? " word" : " words") : "today's words", () => { if (window.Carta && Carta.quiz) Carta.quiz(); })]);
    for (const l of ["fr", "de"]) {
      const s = loadState(l), n = s ? Object.keys(s.learn || {}).length : 0;
      const acts = [
        big("Translate", s && s.cur && !s.cur.wk ? "continue" : "", () => translate(l)),
        big("Quiz", n ? n + (n === 1 ? " word" : " words") : "", () => quiz(l), !n),
      ];
      for (const W of WORKS[l] || []) acts.push(big(W.name, s && s.work && s.work.slug === W.slug ? "continue" : "stories, in order", () => shelf(l, W)));
      row(LANG[l].own, s ? "Level " + levelOf(l, s) : "", acts);
    }
    scroll.appendChild(box);
    scroll.scrollTop = 0;
  }

  // ---- a shelf of works (Kafka): each piece, how far you are; tap one to read on from there ----
  async function shelf(l, W) {
    view = "shelf"; lc = l; remember(); closeInlay(); stopSpeech();
    page.classList.remove("ln-holed");
    scroll.innerHTML = '<div class="ln-block"><p class="ln-note">Loading…</p></div>';
    let list;
    try { await load(l); list = await works(l, W.slug); } catch (e) { list = []; }
    st = loadState(l);
    scroll.innerHTML = "";
    const box = el("div", "ln-block ln-landing");
    const h = el("header", "dv-head ln-head"); h.appendChild(el("span", "sc", W.name));
    const x = button("ln-close", "×", "Close"); x.addEventListener("click", landing); h.appendChild(x);
    box.appendChild(h);
    if (!list.length) { box.appendChild(el("p", "ln-note", "Couldn’t load the stories.")); scroll.appendChild(box); return; }
    box.appendChild(el("p", "ln-note", W.author + ", a paragraph at a time, shortest stories first."));
    const wp = (st && st.wp) || {};
    for (const w of list) {
      const k = wp[W.slug + "/" + w.id] || 0, n = w.ps.length;
      const sub = k >= n ? "read" : k ? (k + 1) + " of " + n : n === 1 ? "one paragraph" : n + " paragraphs";
      const b = button("ln-big"); b.append(el("span", null, w.t), el("i", null, sub));
      b.addEventListener("click", () => readWork(l, W, w.id, k >= n));
      box.appendChild(b);
    }
    scroll.appendChild(box);
    scroll.scrollTop = 0;
  }
  async function readWork(l, W, id, again) {
    lc = l; await load(l);
    st = loadState(l);
    if (!st || st.reset) { await translate(l, true); return; }   // placement first; the work waits on the shelf
    st.wp = st.wp || {};
    const key = W.slug + "/" + id;
    if (again) st.wp[key] = 0;
    const same = st.work && st.work.slug === W.slug && st.work.id === id && st.cur && st.cur.wk === key;
    st.work = { slug: W.slug, id };
    if (!same) st.cur = null;
    save();
    translate(l, true);
  }

  // ---- placement: how much do you have (first time in a language) ----
  function placement() {
    scroll.innerHTML = "";
    const box = el("div", "ln-block");
    box.appendChild(header(false));
    box.appendChild(el("h2", "ln-h", "How much " + LANG[lc].name + " do you have?"));
    box.appendChild(el("p", "ln-note", "Excerpts are picked so only one to three words are new. Write what each says in English; tap a word to see where it comes from."));
    for (const [, label, z, sub] of LEVELS[lc]) {
      const b = button("ln-big ln-level"); b.append(el("span", null, label), el("i", null, sub));
      // a reset level keeps your words; only the stretch starts again
      b.addEventListener("click", () => { st = st ? Object.assign(st, { z, z0: z, hist: [], reset: 0 }) : { v: 2, z, known: {}, learn: {}, seen: {}, author: null, n: 0 }; save(); next(false); });
      box.appendChild(b);
    }
    scroll.appendChild(box);
  }
  function header(withListen) {
    const h = el("header", "dv-head ln-head");
    h.appendChild(el("span", "sc", LANG[lc].own));
    /* shown even before the voice list arrives (Safari fills it late): the language alone is enough to speak */ if (withListen && SP) { const b = button("ln-listen sc", "Listen"); b.addEventListener("click", listen); h.appendChild(b); }
    const x = button("ln-close", "×", "Close"); x.addEventListener("click", landing); h.appendChild(x);
    return h;
  }

  // ---- translate ----
  async function translate(l, inWork) {
    view = "tr"; lc = l; remember();
    scroll.innerHTML = '<div class="ln-block"><p class="ln-note">Loading…</p></div>';
    try { await load(lc); } catch (e) { scroll.innerHTML = '<div class="ln-block"><p class="ln-note">Couldn’t load the excerpts.</p></div>'; return; }
    st = loadState(lc);
    if (!st || st.reset) return placement();
    if (!inWork && st.work) { st.work = null; if (st.cur && st.cur.wk) st.cur = null; save(); }
    // the marks belong to one excerpt: without this, a Check left every later excerpt "checked"
    // (taps did nothing, and Next stood where Check should be)
    checked = null; tapped = null;
    if (st.cur && st.cur.t && !/^\s*Translation\s*:/.test(st.cur.t)) { cur = st.cur; render(); } else next(false);
  }
  async function next(commit) {
    if (commit && cur) {
      const now = Date.now();
      for (const y of cur.w) {
        const i = idOf(y); if (i < 0) continue;
        const w = wk(D[lc].lex[i]), x = lrn(w);
        if (x) { if (!tappedHere.has(w) && x.due <= now) held(w, x, now); }
        else if (!known(i)) st.known[w] = 1;
      }
      st.days = st.days || {}; st.days[today()] = (st.days[today()] || 0) + 1;
      st.seen[keyOf(cur)] = 1; st.n++;
      save();   // before the wait below: a sync landing meanwhile reads what's stored
    }
    scroll.innerHTML = '<div class="ln-block">' + '<p class="ln-note">Finding an excerpt…</p></div>';
    // an example queued from a word card comes first
    let q = null;
    if (st.work) {   // reading a work: its next paragraph (Skip and Next both move on)
      const W = st.work, list = await works(lc, W.slug), key = W.slug + "/" + W.id;
      st.wp = st.wp || {};
      if (commit && cur && cur.wk === key) st.wp[key] = Math.max(st.wp[key] || 0, cur.wi + 1);
      q = workPara(W.slug, list, W.id, st.wp[key] || 0);
      if (!q) { st.work = null; st.cur = null; save(); return shelf(lc, (WORKS[lc] || []).find((x) => x.slug === W.slug)); }
    }
    if (!q && st.queue && st.queue.length) q = st.queue.shift();
    if (!q) q = await pick();
    cur = q; tappedHere = new Set(); checked = null; tapped = null;
    if (q && !q.conv) { q.w = q.w.map((x) => [x[0], x[0] + x[1], x[2], x[3]]); q.conv = 1; }
    st.cur = q; st.draft = ""; st.checked = null; save();
    if (!q) { scroll.innerHTML = ""; const b = el("div", "ln-block"); b.append(header(false), el("p", "ln-note", "Nothing left at this level.")); scroll.appendChild(b); return; }
    render();
  }

  function render() {
    closeInlay(); stopSpeech();
    page.classList.add("ln-holed");
    scroll.innerHTML = "";
    const q = cur;
    const top = el("div", "ln-block ln-top");
    top.appendChild(header(true));
    const p = el("p", "ln-ex"); p.lang = lc;
    let at = 0;
    q.w.forEach(([s, e, i, alt], k) => {
      if (s > at) p.appendChild(document.createTextNode(q.t.slice(at, s)));
      const w = el("span", "ln-w", q.t.slice(s, e));
      if (!isName(i) && (i < 0 || !known(i) || lrn(wk(D[lc].lex[i])))) w.classList.add("ln-new");   // dotted: new to you
      w.dataset.i = i; w.dataset.s = s; w.dataset.e = e; w.dataset.k = k; if (alt != null) w.dataset.alt = alt;
      w.addEventListener("click", () => tapWord(w, +w.dataset.i));
      p.appendChild(w); at = e;
    });
    if (at < q.t.length) p.appendChild(document.createTextNode(q.t.slice(at)));
    top.appendChild(p);
    if (q.r || q.a) top.appendChild(el("p", "ln-src sc", (q.r || q.a).replace(/,?\s*→ISBN\b[^,]*/g, "").replace(/[:,]\s*$/, "")));
    // the window onto the map: empty space in the page, with the map behind it
    const fig = el("figure", "ln-inlay"); fig.hidden = true;
    fig.innerHTML = '<div class="ln-co"></div>';
    const full = button("ln-full", "⤢", "Full screen"); full.addEventListener("click", () => toSwap());
    const know = button("ln-know sc", "I know this"); know.addEventListener("click", () => iKnow());
    fig.append(full, know);
    const bottom = el("div", "ln-block ln-bottom");
    const wrap = el("div", "ln-you-wrap");
    const ta = el("textarea", "ln-you"); ta.rows = 1; ta.lang = "en"; ta.placeholder = "Your English…";
    ta.setAttribute("aria-label", "Your English"); ta.setAttribute("autocapitalize", "sentences"); ta.spellcheck = true;
    ta.value = st.checked && st.draft ? st.draft : "";
    wrap.dataset.v = ta.value;
    ta.addEventListener("input", () => { wrap.dataset.v = ta.value; foot(); });
    // the keyboard must not push the excerpt off the top: the first tap focuses without
    // scrolling, the page shrinks to sit above the keyboard (ln-typing, --kb) and stays at the top.
    // An open map window stays open while you type.
    ta.addEventListener("touchstart", (e) => { if (document.activeElement !== ta) { e.preventDefault(); ta.focus({ preventScroll: true }); } }, { passive: false });
    ta.addEventListener("focus", () => { page.classList.add("ln-typing"); pin(); });
    ta.addEventListener("blur", () => { page.classList.remove("ln-typing"); });
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); doCheck(); } });
    wrap.appendChild(ta);
    bottom.appendChild(wrap);
    bottom.appendChild(el("div", "ln-result"));
    const f = el("div", "ln-foot"); bottom.appendChild(f);
    scroll.append(top, fig, bottom);
    if (st.checked) doCheck(true); else foot();
  }
  // the last time a finger moved the page: from then on the page is where you put it
  let handAt = 0;
  function pin() {
    const t0 = Date.now();
    const go = () => {
      if (!page.classList.contains("ln-typing") || handAt > t0) return;
      if (window.scrollY || (window.visualViewport && window.visualViewport.offsetTop)) window.scrollTo(0, 0);
      if (!inlayOpen) { scroll.scrollTop = 0; return; }
      // with the map window open there may not be room for all three: keep your English in view, the rest above it
      const ta = page.querySelector(".ln-you"); if (!ta) return;
      const over = ta.getBoundingClientRect().bottom - scroll.getBoundingClientRect().bottom + 12;
      if (over > 0) scroll.scrollTop += over;
      window.CartaDiv.placeMap();
    };
    go(); requestAnimationFrame(go); setTimeout(go, 120); setTimeout(go, 350); setTimeout(go, 700);
  }
  function foot() {
    const f = page.querySelector(".ln-foot"); if (!f) return;
    f.innerHTML = "";
    if (checked) {
      const leg = el("span", "ln-legend");
      leg.innerHTML = '<span class="ln-k ln-k-got">blue</span> you translated it · <span class="ln-k ln-k-miss">red</span> you missed it; you’ll see it again';
      const n = button("ln-go", "Next"); n.addEventListener("click", () => { stopSpeech(); next(true); });
      f.append(leg, n);
    } else {
      const ta = page.querySelector(".ln-you");
      const sk = button("ln-skip sc", "Skip"); sk.addEventListener("click", () => { stopSpeech(); next(true); });
      const c = button("ln-go", "Check"); c.disabled = !(ta && ta.value.trim()); c.addEventListener("click", () => doCheck());
      f.append(sk, c);
    }
  }

  // ---- tap a word: the keyboard drops, the map opens between the excerpt and your English ----
  function tapWord(w, i) {
    // the same word again hides the map window
    if (inlayOpen && tapped && tapped.w === w) { closeInlay(); return; }
    const ta = page.querySelector(".ln-you"); if (ta) ta.blur();
    page.querySelectorAll(".ln-w.ln-sel, .ln-w.ln-phsel").forEach((x) => x.classList.remove("ln-sel", "ln-phsel"));
    w.classList.add("ln-sel");
    { const ph = phrasesIn(cur)[+w.dataset.k]; if (ph) for (const k of ph.ks) { const o = page.querySelector('.ln-ex .ln-w[data-k="' + k + '"]'); if (o && o !== w) o.classList.add("ln-phsel"); } }
    const L = i >= 0 ? D[lc].lex[i] : null;
    tapped = { w, i, surface: w.textContent };
    // after Check a tap is just a look: the check already put your misses on your words
    if (L && !(L[7] & 1) && !checked) {
      // a tap means "show me": the word joins your words unless you say you know it
      const K = wk(L);
      if (!tappedHere.has(K)) {
        tappedHere.add(K);
        const x = lrn(K) || { n: 0, s: 0, due: 0, src: cur.a || "" };
        lapse(x); x.due = Date.now() + INT[0]; x.ctx = ctxOf(w);
        st.learn[K] = x; delete st.known[K]; save();
      }
      w.classList.add("ln-new");
    }
    openInlay(L, i, w);
    sayWord(w.textContent);
  }
  // the sentence around a word, kept with it so the quiz can show where you met it
  function ctxOf(w) {
    const t = cur.t, s = +w.dataset.s, e = +w.dataset.e;
    let a = Math.max(t.lastIndexOf(". ", s), t.lastIndexOf("! ", s), t.lastIndexOf("? ", s), -1) + 1;
    let b = t.slice(e).search(/[.!?…](\s|$)/); b = b < 0 ? t.length : e + b + 1;
    if (b - a > 160) { a = Math.max(a, s - 70); b = Math.min(b, e + 70); }
    return { t: t.slice(a, b).trim(), s: w.textContent, a: cur.a || "" };
  }
  function mapIndex(L) {
    if (!L || !RM() || !RM().loaded()) return -1;
    let n = L[6] >= 0 && RM().build && RM().build() === D[lc].idx.build ? L[6] : RM().findIn(LANG[lc].name, L[0]);
    if (n < 0 && L[4]) n = RM().find(L[4]);
    return n;
  }
  // a German compound the dictionary lacks (Weinhandlung): two map words, the last a noun.
  // Same rule as compound_parts in scripts/reader_resolve.py. Returns [first, last] map indexes.
  const LINK = ["", "s", "es", "n", "en", "e", "er"];
  function compoundOf(word) {
    const rm = RM(); if (lc !== "de" || !rm || !rm.loaded()) return null;
    const find = (t) => rm.findIn(LANG.de.name, t);
    for (let k = 3; k < word.length - 3; k++) {
      const h = word.slice(0, k), t = word.slice(k), T = t[0].toUpperCase() + t.slice(1), last = find(T);
      if (last < 0) continue;
      for (const cut of LINK) {
        if (cut && !h.toLowerCase().endsWith(cut)) continue;
        const hh = cut ? h.slice(0, h.length - cut.length) : h; if (hh.length < 3) continue;
        let first = find(hh[0].toUpperCase() + hh.slice(1)); if (first < 0) first = find(hh.toLowerCase());
        if (first >= 0) return [first, last];
      }
    }
    return null;
  }
  function openInlay(L, i, w) {
    const fig = page.querySelector(".ln-inlay"); if (!fig) return;
    const co = fig.querySelector(".ln-co"); co.innerHTML = "";
    const cw = el("span", "ln-co-top"), hw = el("b", "ln-co-w", L ? L[0] : w.textContent); cw.appendChild(hw); co.appendChild(cw);
    if (L && i >= 0) {
      const at = lc, surface = w.textContent;
      Promise.all([lemmaOf(at, i), readingsOf(at, surface, i), terms()]).then(([m, rs, known]) => {
        if (!co.isConnected || lc !== at) return;
        const f = lemmaForms(at, L[0], m);
        if (f) { hw.textContent = f.head; if (f.sub) hw.after(el("span", "ln-co-forms", f.sub)); }
        if (rs.length) { const line = el("span", "ln-co-c ln-co-f"); const s0 = el("i", null, surface); line.append(s0, document.createTextNode(": "), formLine(rs, known)); const g = co.querySelector(".ln-co-g"); (g || cw).after(line); }
      });
    }
    const cp = !L && i === -1 ? compoundOf(w.textContent) : null;
    if (cp) {
      // its parts, each with its sense once the map has it; the map shows the last part
      const g = el("span", "ln-co-g", RM().label(cp[0]) + " + " + RM().label(cp[1])); co.appendChild(g);
      Promise.all(cp.map((j) => RM().details(j))).then((ds) => {
        if (!g.isConnected) return;
        g.textContent = cp.map((j, k) => RM().label(j) + (ds[k] && ds[k].g ? " ‘" + ds[k].g.split(/[;,]/)[0].trim() + "’" : "")).join(" + ");
      });
    } else co.appendChild(el("span", "ln-co-g", L ? L[1] || "—" : i === -2 ? "A name." : "Not in the dictionary yet."));
    if (L && L[4]) co.appendChild(el("i", "ln-co-c", (L[5] ? "≈ English " : "cousin of English ") + L[4]));
    // from the German edition (scripts/add-dewiktionary.py): its parts, unless the gloss already is them; a German definition says so
    if (L && L[9] && !L[1].startsWith(L[9].split(" + ")[0] + " ‘")) co.appendChild(el("i", "ln-co-c", "from " + L[9]));
    if (L && L[7] & 8) co.appendChild(el("i", "ln-co-c", "German definition"));
    { const ph = phrasesIn(cur)[+w.dataset.k]; if (ph) co.appendChild(el("i", "ln-co-c ln-co-ph", "in the phrase " + ph.t + ": " + ph.g)); }
    { const k = cur.w.findIndex((y) => y[0] === +w.dataset.s), sv = k >= 0 ? sepVerbs(cur)[k] : null;
      if (sv != null && sv !== i) co.appendChild(el("i", "ln-co-c", "here part of " + D[lc].lex[sv][0] + ": " + D[lc].lex[sv][1])); }
    const ai = w.dataset.alt != null ? +w.dataset.alt : -1;
    const alts = [...new Set((ai >= 0 ? [ai] : []).concat(i >= 0 ? homsOf(i) : []))];
    for (const j of alts) {
      const A = D[lc].lex[j];
      if (A && A[0] && (A[0] !== (L && L[0]) || A[1] !== (L && L[1]))) co.appendChild(el("i", "ln-co-c", "or " + A[0] + (A[1] ? ": " + A[1] : "")));
    }
    fig.querySelector(".ln-know").hidden = !L || !!(L[7] & 1);
    const n = cp ? cp[1] : mapIndex(L);
    fig.querySelector(".ln-full").hidden = n < 0;
    fig.hidden = false; inlayOpen = true; page.classList.add("ln-inlay-open");
    // keep the tapped line and the window both in view
    const wr = w.getBoundingClientRect(), sr = scroll.getBoundingClientRect();
    if (wr.top < sr.top + 8 || fig.getBoundingClientRect().bottom > sr.bottom) scroll.scrollTop += Math.min(fig.getBoundingClientRect().bottom - sr.bottom + 12, wr.top - sr.top - 60);
    tapped.n = n;
    if (n >= 0 && !cp && !(L && L[7] & 4)) RM().details(n).then((d) => { if (d && d.ipa && co.isConnected && tapped && tapped.n === n) cw.appendChild(el("span", "ln-co-say", d.ipa.replace(/^\/|\/$/g, ""))); });
    window.CartaDiv.placeMap();
    if (n >= 0) {
      const rm = RM();
      rm.focus(n, { fly: false });
      const line = [n].concat(rm.lineage(n).slice(0, 5));
      // other words of this excerpt from the same family stay marked
      const tree = rm.treeOf(n), fam = [];
      for (const y of cur.w) { const j = idOf(y); if (j >= 0 && j !== i) { const m = mapIndex(D[lc].lex[j]); if (m >= 0 && m !== n && rm.treeOf(m) === tree) fam.push(m); } }
      rm.setMarks(cp ? [cp[0]].concat(fam) : fam.length ? fam : null);
      rm.fit(line, 700);
    }
  }
  function closeInlay() {
    if (!page) return;
    const fig = page.querySelector(".ln-inlay");
    if (fig) fig.hidden = true;
    page.classList.remove("ln-inlay-open");
    page.querySelectorAll(".ln-w.ln-sel, .ln-w.ln-phsel").forEach((x) => x.classList.remove("ln-sel", "ln-phsel"));
    if (inlayOpen) { inlayOpen = false; if (RM() && RM().setMarks) RM().setMarks(null); window.CartaDiv.placeMap(); }
  }
  function iKnow() {
    if (!tapped) return;
    const L = tapped.i >= 0 ? D[lc].lex[tapped.i] : null;
    if (L) { const K = wk(L); delete st.learn[K]; tappedHere.delete(K); st.known[K] = Date.now(); st.undo = { k: K, d: Date.now() }; save(); tapped.w.classList.remove("ln-new"); }
    closeInlay();
    const ta = page.querySelector(".ln-you"); if (ta) ta.focus({ preventScroll: true }); // inside the tap, so iOS raises the keyboard
  }
  // ⤢: the map fills the screen; this page waits as the strip
  function toSwap() {
    if (!tapped || tapped.n < 0) return;
    const n = tapped.n;
    closeInlay();
    // the word's own point opens, its card shows, and the map centres on it (not on its whole line)
    window.CartaDiv.swap(true, () => {
      const inf = RM().info(n);
      Promise.resolve(inf && inf.isWord ? Carta.run(inf.label) : Carta.openNode(n, true))
        .then(() => { const rm = RM(); if (rm && rm.focus) rm.focus(n, { fly: true, dur: 600 }); });
    });
  }

  // ---- check ----
  function doCheck(restoring) {
    const ta = page.querySelector(".ln-you"); if (!ta) return;
    const text = ta.value.trim(); if (!text) return;
    closeInlay();
    ta.blur();
    const r = judge(cur, text);
    checked = r;
    // marks in place: on the excerpt, and on the words of yours that carried a meaning across
    page.querySelectorAll(".ln-ex .ln-w").forEach((w) => { const v = r.res[+w.dataset.i]; w.classList.remove("ln-sel"); if (v === true) w.classList.add("ln-got"); else if (v === false) w.classList.add("ln-miss"); });
    const done = el("div", "ln-you-done"); done.lang = "en";
    for (const part of text.split(/([A-Za-z]+)/)) {
      if (/^[A-Za-z]+$/.test(part) && r.hitStems.has(stem(part))) done.appendChild(el("span", "ln-got", part)); else done.appendChild(document.createTextNode(part));
    }
    done.addEventListener("click", () => { // back to writing: the marks go
      checked = null; st.checked = null; save(); done.remove(); ta.parentElement.hidden = false;
      page.querySelectorAll(".ln-ex .ln-w").forEach((w) => w.classList.remove("ln-got", "ln-miss"));
      page.querySelector(".ln-result").innerHTML = ""; foot(); ta.focus({ preventScroll: true });
    });
    ta.parentElement.hidden = true; ta.parentElement.after(done);
    const n = r.got.length + r.missed.length;
    const out = page.querySelector(".ln-result"); out.innerHTML = "";
    out.appendChild(el("span", "sc", !n ? "Nothing to check here" : (cur.en ? "Translation · " : "Word by word · ") + r.got.length + " of " + n));
    if (cur.en) out.appendChild(el("p", "ln-tr", cur.en));
    else {
      // a machine translation (made on the Mac, scripts/merge-machine-translations.py): shown, marked as such, above the words
      if (cur.mt) { out.appendChild(el("span", "sc ln-mt-cap", "Machine translation")); out.appendChild(el("p", "ln-tr ln-mt", cur.mt)); } // no published translation with this excerpt: each word's sense, in the order they come
      const ul = el("ul", "ln-wbw"), shown = new Set();
      for (const y of cur.w) {
        const i = idOf(y); if (!(i >= 0) || !(i in r.res)) continue;
        const L = D[lc].lex[i]; if (shown.has(L[0])) continue; shown.add(L[0]);
        const li = el("li", r.res[i] ? "ln-got-row" : "ln-miss-row"); li.lang = lc;
        const other = homsOf(i).map((j) => D[lc].lex[j][1]).filter((g) => g && g !== L[1]);
        const k = cur.w.indexOf(y), sv = sepVerbs(cur)[k], S = sv != null && sv !== i ? D[lc].lex[sv] : null;
        const surface = cur.t.slice(y[0], y[1]), head = el("span", "ln-wbw-h"), lem = el("span", "ln-wbw-l", surface !== L[0] ? L[0] : "");
        head.append(el("b", null, surface), lem);
        li.append(head, el("span", "ln-wbw-g", L[1] + other.map((g) => " · or " + g).join("") + (S ? " · here part of " + S[0] + ": " + S[1] : "")));
        { const at = lc; Promise.all([lemmaOf(at, i), readingsOf(at, surface, i), terms()]).then(([m, rs, known]) => {
            if (!li.isConnected) return;
            const f = lemmaForms(at, L[0], m); if (f) lem.textContent = f.head + (f.sub ? ", " + f.sub : "");
            if (rs.length) li.appendChild(formLine(rs, known));
          }); }
        ul.appendChild(li);
      }
      // the phrases in it, as phrases
      const seen = new Set();
      for (const ph of Object.values(phrasesIn(cur))) {
        if (seen.has(ph)) continue; seen.add(ph);
        const li = el("li", "ln-ph-row"); li.lang = lc;
        li.append(el("b", null, ph.t), document.createTextNode(" " + ph.g)); ul.appendChild(li);
      }
      out.appendChild(ul);
    }
    if (!restoring) {
      for (const L of r.missed) { // a word you didn't carry over joins your words, as if you'd tapped it
        const K = wk(L); if (tappedHere.has(K)) continue; tappedHere.add(K);
        const x = lrn(K) || { n: 0, s: 0, due: 0, src: cur.a || "" };
        lapse(x); x.due = Date.now() + INT[0];
        const w = [...page.querySelectorAll(".ln-ex .ln-w")].find((s) => D[lc].lex[+s.dataset.i] === L); if (w) x.ctx = ctxOf(w);
        st.learn[K] = x; delete st.known[K];
      }
      for (const L of r.got) { const x = lrn(wk(L)); if (x) x.e = Math.min(1.6, (x.e || 1) + 0.08); }
      adapt(n ? r.got.length / n : null, n);
      (st.tx = st.tx || []).push({ a: cur.a || "", t: cur.t, you: text, got: r.got.length, n, d: Date.now() });
      if (st.tx.length > 300) st.tx.splice(0, st.tx.length - 300);
    }
    st.draft = text; st.checked = 1; save();
    foot();
  }

  // ---- quiz: the words you keep missing, in the sentence where you met them ----
  let qz = null;
  async function quiz(l) {
    view = "quiz"; lc = l; remember(); closeInlay(); stopSpeech();
    page.classList.remove("ln-holed");
    scroll.innerHTML = '<div class="ln-block"><p class="ln-note">Loading…</p></div>';
    try { await load(lc); } catch (e) { return; }
    st = loadState(lc); if (!st) return landing();
    const byKey = new Map(); D[lc].lex.forEach((L, i) => { if (L && !byKey.has(wk(L))) byKey.set(wk(L), i); });
    // most-missed first, then the ones due soonest
    const words = Object.keys(st.learn).map((k) => [k, lrn(k)]).filter(([k]) => byKey.has(k))
      .sort((a, b) => (isDue(b[1]) - isDue(a[1])) || (b[1].n - a[1].n) || (a[1].due - b[1].due)).slice(0, 5);
    if (!words.length) return landing();
    qz = { items: words.map(([k, x]) => ({ k, x, i: byKey.get(k) })), at: 0, right: 0 };
    ask();
  }
  function choices(i) {
    const lex = D[lc].lex, L = lex[i], pos = (L[2] || "").split(",")[0], out = [L[1]];
    const pool = [];
    for (let t = 0; t < 6000 && pool.length < 40; t++) {
      const j = Math.floor(Math.random() * lex.length), M = lex[j];
      const loose = t > 2500; // a rare part of speech: any word of about the same frequency will do
      if (!M || j === i || !M[1] || M[7] & 1 || (!loose && (M[2] || "").split(",")[0] !== pos) || Math.abs(M[3] - L[3]) > (loose ? 20 : 12)) continue;
      if (M[1] === L[1] || pool.includes(M[1])) continue;
      pool.push(M[1]);
    }
    while (out.length < 4 && pool.length) // three wrong ones beside the right one
      out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    return out.sort(() => Math.random() - 0.5).map((g) => [g, g === L[1]]);   // long definitions wrap
  }
  function ask() {
    scroll.innerHTML = "";
    const it = qz.items[qz.at];
    const box = el("div", "ln-block ln-quiz");
    const h = el("header", "dv-head");
    h.appendChild(el("span", "sc", LANG[lc].own + " · Quiz · " + (qz.at + 1) + " of " + qz.items.length));
    const x = button("ln-close", "×", "Close"); x.addEventListener("click", landing); h.appendChild(x);
    box.appendChild(h);
    const L = D[lc].lex[it.i];
    box.appendChild(el("b", "ln-qw", L[0]));
    if (it.x.ctx && it.x.ctx.t) {
      const p = el("p", "ln-qctx"); p.lang = lc;
      const t = it.x.ctx.t, s = t.indexOf(it.x.ctx.s);
      if (s >= 0) { p.append(document.createTextNode(t.slice(0, s)), el("b", null, it.x.ctx.s), document.createTextNode(t.slice(s + it.x.ctx.s.length))); } else p.textContent = t;
      if (it.x.ctx.a) p.appendChild(document.createTextNode(" — " + it.x.ctx.a));
      box.appendChild(p);
    }
    const opts = el("div", "ln-opts");
    for (const [g, right] of choices(it.i)) {
      const b = button("ln-opt", g);
      b.addEventListener("click", () => {
        if (opts.dataset.done) return; opts.dataset.done = 1;
        const now = Date.now();
        if (right) { qz.right++; if (it.x.due <= now) held(it.k, it.x, now); else { it.x.e = Math.min(1.6, (it.x.e || 1) + 0.04); it.x.m = now; } }
        else { lapse(it.x); it.x.due = now + INT[0]; }
        save();
        opts.querySelectorAll(".ln-opt").forEach((o) => { if (o.textContent === b.textContent) o.classList.add(right ? "ln-right" : "ln-wrong"); });
        if (!right) [...opts.children].find((o) => o.dataset.r === "1").classList.add("ln-right");
        const go = button("ln-go", qz.at + 1 < qz.items.length ? "Next" : "Done");
        go.addEventListener("click", () => { qz.at++; if (qz.at < qz.items.length) ask(); else qdone(); });
        box.appendChild(el("div", "ln-foot")).appendChild(go);
      });
      if (right) b.dataset.r = "1";
      opts.appendChild(b);
    }
    box.appendChild(opts);
    scroll.appendChild(box);
  }
  function qdone() {
    scroll.innerHTML = "";
    const box = el("div", "ln-block ln-quiz");
    const h = el("header", "dv-head"); h.appendChild(el("span", "sc", LANG[lc].own + " · Quiz")); box.appendChild(h);
    box.appendChild(el("b", "ln-qw", qz.right + " of " + qz.items.length));
    box.appendChild(el("p", "ln-note", "The ones you missed come back sooner, in new excerpts too."));
    const f = el("div", "ln-foot"), d = button("ln-go", "Done"); d.addEventListener("click", landing); f.appendChild(d); box.appendChild(f);
    scroll.appendChild(box);
  }

  // ---- the division ----
  window.CartaDiv.define("Learn", {
    mount(p) {
      page = p; page.classList.add("ln-page");
      scroll = el("div", "dv-scroll ln-scroll"); page.appendChild(scroll);
      // the window follows the page when it scrolls or the keyboard changes the layout
      const follow = () => { if (inlayOpen) window.CartaDiv.placeMap(); };
      scroll.addEventListener("scroll", follow, { passive: true });
      scroll.addEventListener("touchstart", () => { handAt = Date.now(); }, { passive: true });
      scroll.addEventListener("wheel", () => { handAt = Date.now(); }, { passive: true });
      // the map window answers the trackpad like the map itself (slide moves, pinch zooms)
      page.addEventListener("wheel", (e) => {
        if (!inlayOpen || !RM() || !RM().wheel || e.target.closest(".ln-co, .ln-full, .ln-know")) return;
        const f = page.querySelector(".ln-inlay"), r = f && f.getBoundingClientRect();
        if (!r || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
        e.preventDefault(); RM().wheel(e);
      }, { passive: false });
      if (window.visualViewport) window.visualViewport.addEventListener("resize", follow);
      // iOS slides the whole window when the keyboard comes up; put it back, but not while a finger is on the page
      if (window.visualViewport) window.visualViewport.addEventListener("scroll", () => { if (page.classList.contains("ln-typing") && window.visualViewport.offsetTop > 0 && Date.now() - handAt > 800) window.scrollTo(0, 0); });
    },
    enter() {
      const s = S.get();
      if (view === "landing" && s.view === "tr" && s.lc) translate(s.lc, true);
      else if (view === "landing") landing();
    },
    again() { landing(); },
    leave() { stopSpeech(); closeInlay(); },
    back() { // the strip tapped: back on the page with the map window as it was
      if (view === "tr" && tapped && tapped.w && tapped.w.isConnected) { const t = tapped; setTimeout(() => { if (!window.CartaDiv.swapped()) { t.w.classList.add("ln-sel"); tapped = t; openInlay(t.i >= 0 ? D[lc].lex[t.i] : null, t.i, t.w); } }, 340); }
    },
    window() {
      if (!inlayOpen || !page) return null;
      const f = page.querySelector(".ln-inlay"), r = f.getBoundingClientRect(), cs = getComputedStyle(f);
      return { top: r.top + 1, bottom: r.bottom - 1, left: r.left + parseFloat(cs.borderLeftWidth) + 1, right: r.right - parseFloat(cs.borderRightWidth) - 1 };
    },
    strip() {
      const b = el("span", "ln-strip");
      if (cur && tapped) {
        const s = +tapped.w.dataset.s, e = +tapped.w.dataset.e, t = cur.t;
        const a = Math.max(0, t.lastIndexOf(" ", Math.max(0, s - 50))), z = t.indexOf(" ", Math.min(t.length, e + 30));
        const line = el("span", "ln-strip-ex"); line.lang = lc;
        line.append(document.createTextNode((a > 0 ? "… " : "") + t.slice(a, s).trimStart()), el("b", null, t.slice(s, e)), document.createTextNode(t.slice(e, z < 0 ? t.length : z) + (z < 0 ? "" : " …")));
        b.appendChild(line);
        const ta = page.querySelector(".ln-you");
        if (ta && ta.value.trim()) b.appendChild(el("i", "ln-strip-you", ta.value.length > 90 ? "… " + ta.value.slice(-88) : ta.value));
      }
      return { cap: "Learn · " + (lc ? LANG[lc].own : ""), body: b };
    },
  });
  // another device's progress arrived (sync.js merged it into what's stored): carry on from it.
  // The excerpt on screen and your half-written English are this device's own and stay.
  window.addEventListener("carta-sync", () => {
    if (lc && st) { const s = loadState(lc); if (s) st = s; }
    if (page && view === "landing" && !page.hidden) landing();
  });
  // older entry points (map menu) land here now
  window.CartaReader = { open(l) { window.CartaDiv.go("Learn"); translate(l); }, close() {} };
  window.CartaLearn = {
    LANG, loadState, wk,
    words(l) { const s = loadState(l); return s ? s.learn : {}; },
    lex(l) { return load(l).then(() => D[l].lex); },
    // "I know this" taken back: the word goes back on your pile
    undoKnow(l, k) { const s = loadState(l); if (!s) return; delete s.known[k]; s.learn[k] = { n: 1, s: 0, due: Date.now(), m: Date.now() }; s.undo = null; s.mt = Date.now(); try { localStorage.setItem(SKEY(l), JSON.stringify(s)); } catch (e) {} if (st && lc === l) st = s; },
    resetLevel(l) { const s = loadState(l); if (!s) return; s.reset = 1; s.cur = null; try { localStorage.setItem(SKEY(l), JSON.stringify(s)); } catch (e) {} if (lc === l) st = s; },
    open(l) { window.CartaDiv.go("Learn"); translate(l); },
    // a word card's example: it becomes your next excerpt
    queue(l, q) {
      const s = loadState(l); if (!s) return false; (s.queue = s.queue || []).unshift(q); try { localStorage.setItem(SKEY(l), JSON.stringify(s)); } catch (e) {}
      if (st && lc === l && st !== s) (st.queue = st.queue || []).unshift(q);   // Learn open on this language: its copy too, or the next save drops it
      return true;
    },
  };
})();
