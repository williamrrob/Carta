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
  const K = window.Kit, { el, button } = K, RM = window.RootMap, SP = K.SP;
  const LANG = { fr: { name: "French", own: "Français" }, de: { name: "German", own: "Deutsch" } };
  const asking = new Set();   // requests not answered yet: "Try again" gives them up and asks anew
  const get = (p) => { const c = new AbortController(); asking.add(c); return fetch("reader/" + p + "?v=" + K.V.reader, { signal: c.signal }).then((r) => { if (!r.ok) throw new Error(p); return r.json(); }).finally(() => asking.delete(c)); };
  // ---- grammar (scripts/build-grammar.py, PLAN-GRAMMAR.md): the dictionary's readings of each form in Learn's
  // texts, and a lemma's own forms (article and plural, separable split, principal parts) ----
  const GR = {};
  const shardOf = (s) => { const k = s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss").replace(/œ/g, "oe").replace(/æ/g, "ae")[0] || ""; return k >= "a" && k <= "z" ? k : "_"; };
  function gram(l) {
    if (!GR[l]) GR[l] = { base: Promise.all([get(l + "/gram/tags.json"), get(l + "/gram/lemma.json")]).then(([t, m]) => ({ t, m })).catch(() => null), sh: {} };
    return GR[l];
  }
  function readingsOf(l, s, i) {
    const g = gram(l), k = shardOf(s), sh = g.sh[k] || (g.sh[k] = get(l + "/gram/" + k + ".json").catch(() => ({})));
    return Promise.all([g.base, sh]).then(([b, m]) => (b ? ((m[s] || {})[i] || []).map((r) => b.t.r[r].map((x) => b.t.t[x])) : []));
  }
  const lemmaOf = (l, i) => gram(l).base.then((b) => (b && b.m[i]) || null);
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
  function formLine(rs) {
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
          box.appendChild(document.createTextNode(SHOW[v] || v));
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

  const pref = (k, d) => { try { const v = localStorage.getItem("carta.read." + k); return v == null ? d : v; } catch (e) { return d; } };

  // ---- speech: only when you press Listen or tap a word (voices: kit.js) ----
  const BCP = { fr: "fr-FR", de: "de-DE" };
  const RATES = [1, 0.8, 0.6];
  let reading = false, utter = null, watch = 0;
  function stopSpeech() { clearTimeout(watch); if (SP && reading) SP.cancel(); reading = false; utter = null; if (page) page.querySelectorAll(".ln-reading").forEach((x) => x.classList.remove("ln-reading")); const b = page && page.querySelector(".ln-listen"); if (b) b.textContent = "Listen"; }
  // Safari (Mac above all) loses speech in three ways, each handled here: speak() straight after
  // cancel() is swallowed (so cancel only when something is playing, and then wait a moment); an
  // utterance nobody holds on to is collected before it sounds (so `utter` holds it); and some
  // listed voices are not installed and play silence (so if nothing has started after a moment,
  // say it again with the system's own voice for the language).
  function say(plain) {
    const v = plain ? null : K.voiceFor(lc), u = new SpeechSynthesisUtterance(cur.t);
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
  function sayWord(text) { if (reading) stopSpeech(); K.sayWord(text, lc, 0.5); }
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
  function works(l, slug) { const d = D[l]; d.works = d.works || {}; if (!d.works[slug]) d.works[slug] = get(l + "/works/" + slug + ".json").catch((e) => { delete d.works[slug]; throw e; }); return d.works[slug]; }   // no connection: an error, never "no more of this story"
  // paragraph k of a work, as an excerpt (a copy: the excerpt's words are converted in place later)
  function workPara(slug, list, id, k) {
    const w = list.find((x) => x.id === id); if (!w || k >= w.ps.length) return null;
    const p = w.ps[k];
    return Object.assign({}, p, { w: p.w.map((x) => x.slice()), wk: slug + "/" + id, wi: k, wn: w.ps.length, r: p.r + " · " + (k + 1) + " of " + w.ps.length });
  }
  function band(b) { const d = D[lc]; if (!d.bands.has(b)) d.bands.set(b, get(lc + "/q/" + b + ".json").catch((e) => { d.bands.delete(b); throw e; })); return d.bands.get(b); }   // no connection: an error, never an empty band

  // ---- progress (as the reader kept it) ----
  const SKEY = (lc) => "carta.read." + lc;
  const mem = {};   // no room left on this device: what couldn't be stored lasts while Carta is open
  function loadState(l) { if (mem[l]) return mem[l]; try { const s = JSON.parse(localStorage.getItem(SKEY(l))); if (s && s.v === 2) return s; } catch (e) {} return null; }
  // mt (and m on a word, a time on a word you know) let two devices' copies be merged: sync.js
  function store(l, s) { try { localStorage.setItem(SKEY(l), JSON.stringify(s)); delete mem[l]; full = false; } catch (e) { mem[l] = s; full = true; } sayFull(); return !full; }
  function save() { if (st) { st.mt = Date.now(); store(lc, st); if (window.CartaSync) CartaSync.touch(); } }
  function sayFull() { const f = page && page.querySelector(".ln-bottom > .foot"); if (!f) return; const n = page.querySelector(".ln-nospace"); if (!full) { if (n) n.remove(); } else if (!n) f.before(el("p", "note ln-nospace", "This device is out of storage: what you write is kept only until Carta closes.")); }
  let full = false, turns = 0, inWorks = false, openWork = null;   // full: this device has no room left, said on the page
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
  // written in your own English it counts twice: that is recall, not just reading past
  function held(w, x, now, typed) {
    x.s += typed ? 2 : 1; x.m = Date.now();
    if (x.s >= INT.length) { delete st.learn[w]; st.known[w] = Date.now(); st.grad = (st.grad || 0) + 1; }
    else { x.e = Math.min(1.6, (x.e || 1) + 0.04); x.due = now + INT[x.s] * (x.e || 1) * (0.85 + Math.random() * 0.3); }
  }
  function adapt(r, n) {
    if (r == null || n < 3) return;
    const h = (st.hist = (st.hist || []).concat([r]).slice(-8));
    if (h.length < 4) return;
    const avg = h.slice(-5).reduce((a, b) => a + b, 0) / Math.min(5, h.length);
    st.z0 = st.z0 || st.z;
    if (st.z > 70 && (avg >= 0.8 || st.n >= 40)) { st.z = st.z0 = 62; st.hist = []; return; }   // past the very start: the commonest little words count as known
    // about four words in five coming across is the right difficulty: well above it goes up, well below it comes down again
    if (avg >= 0.88 && st.z > 26) { st.z -= 2; st.hist = []; }
    else if (avg < 0.68 && st.z < Math.max(st.z0, 45) + 12) { st.z += 2; st.hist = []; }
  }
  function known(i) {
    const L = D[lc].lex[i]; if (!L) return false;
    const w = wk(L), x = lrn(w);
    if (x) return x.s >= 2;
    if (st.known[w]) return true;
    return L[3] >= st.z || (L[5] === 1 && L[3] >= 25);
  }
  // The list is for words worth your time, and no longer than reading can bring back: past LIST words, the ones worth least
  // (rare, missed once, not yet held) go back to being new. You meet them again when you meet them.
  const LIST = 300;
  function letGo(now) {
    const ix = keyIx(), lex = D[lc].lex, all = Object.keys(st.learn); if (all.length <= LIST) return;
    const worth = (w) => { const x = lrn(w), L = lex[ix.get(w)]; return (L ? L[3] : 0) + x.s * 15 + Math.min(x.n, 5) * 4 + (now - (x.m || 0) < 2 * DAY ? 10 : 0); };
    for (const w of all.sort((a, b) => worth(a) - worth(b)).slice(0, all.length - LIST)) delete st.learn[w];
  }
  const idOf = (x) => (Array.isArray(x) ? x[2] : x);
  const isName = (i) => i === -2 || (i >= 0 && D[lc].lex[i][7] & 1);
  const dueIn = (q) => { let n = 0; for (const y of q.w) { const i = idOf(y); if (i >= 0 && isDue(lrn(wk(D[lc].lex[i])))) n++; } return n; };
  const unknownIn = (q) => { const u = new Set(); let n = 0; for (const x of q.w) { const i = idOf(x); n++; if (isName(i)) continue; if (i < 0 || !known(i)) u.add(i < 0 ? "?" + n : i); } return u; };
  const keyOf = (q) => q.a + "|" + q.t.slice(0, 40);

  // a sentence break inside the excerpt: end punctuation, then (after a quote or dash) a capital
  const MULTI = /[.!?…»"”]\s+[«"“—–-]?\s*[A-ZÀ-ÖØ-Þ]/;
  // Words come back first: the most overdue of yours (the often missed and the commoner before the rare), each in an excerpt that has it and little
  // else new (reader/<lc>/where.json: the bands each word is in). Otherwise something new, from where you have got to: the
  // excerpts are in order of difficulty, st.b is the first band that still has enough you don't know, and it moves on as you do.
  function keyIx() { const d = D[lc]; if (!d.keyIx) { d.keyIx = new Map(); d.lex.forEach((L, i) => { if (L && !d.keyIx.has(wk(L))) d.keyIx.set(wk(L), i); }); } return d.keyIx; }
  const some = (a, n) => a[Math.floor(Math.random() * Math.min(a.length, n))];
  // the first level knows no words yet: short sentences of the commonest words and the ones you'd recognise from English
  function newcomer(q) { const lex = D[lc].lex; let c = q.w.length / 5; for (const i of unknownIn(q)) { const z = typeof i === "string" ? 0 : lex[i][3]; c += z >= 60 ? 0.25 : 1 + Math.max(0, 50 - z) / 8; } for (const y of q.w) if (isName(idOf(y))) c += 1.5; return c - (q.en ? 0.7 : 0) + (/^[›»–—]/.test(q.t) ? 0.5 : 0); }
  async function pick() {
    const d = D[lc], last = d.idx.bands.length - 1, now = Date.now(), oneOnly = levelOf(lc, st) === 0;   // the first level: one sentence at a time
    const open = (q) => !st.seen[keyOf(q)] && !(oneOnly && MULTI.test(q.t.trim()));
    const isNew = (i) => typeof i === "string" || !lrn(wk(d.lex[i]));
    letGo(now);
    // little new left in the band you are in: on to the next
    for (let k = 0; k < 3 && (st.b || 0) < last; k++) {
      let left = 0, fresh = 0; for (const q of await band(st.b || 0)) if (open(q)) { left++; for (const i of unknownIn(q)) if (isNew(i)) { fresh++; break; } }
      if (fresh >= Math.max(20, left * 0.45)) break; st.b = (st.b || 0) + 1;
    }
    const from = Math.min(st.b || 0, last);
    if (!d.where) d.where = await get(lc + "/where.json").catch(() => null);
    const where = d.where || {};
    const late = Object.keys(st.learn).map((k) => [k, lrn(k)]).filter(([k, x]) => isDue(x) && keyIx().has(k))
      .map(([k, x]) => [keyIx().get(k), Math.min(6, (now - x.due) / INT[Math.min(x.s, INT.length - 1)]) + Math.min(x.n, 6) / 2 + Math.max(0, d.lex[keyIx().get(k)][3] - 25) / 8]).sort((a, b) => b[1] - a[1]);
    if (late.length && Math.random() < 0.6 + late.length / 200) {   // the longer the list, the less is added to it
      const w = new Map(late), bands = new Set();
      for (const [i] of late.slice(0, 16)) { for (const b of (where[i] || []).slice().sort((x, y) => Math.abs(x - from) - Math.abs(y - from)).slice(0, 2)) if (bands.size < 10) bands.add(b); }
      const c = [];
      for (const b of bands) for (const q of await band(b).catch(() => [])) {
        if (!open(q)) continue;
        let v = 0; for (const i of new Set(q.w.map(idOf))) v += w.get(i) || 0; if (!v) continue;
        const u = unknownIn(q); let fresh = 0; for (const i of u) if (!w.has(i)) fresh++;
        if (fresh > (late.length > 60 ? 1 : 4) || u.size / q.w.length > 0.35) continue;
        c.push([v - fresh * (late.length > 40 ? 4 : 1.5) + (q.en ? 0.5 : 0), q]);
      }
      if (c.length) return some(c.sort((a, b) => b[0] - a[0]), 4)[1];
    }
    if (oneOnly && st.z > 70) {
      const c = [];
      for (let b = from; b <= last && (b < from + 2 || c.length < 40); b++) for (const q of await band(b)) if (open(q) && q.w.length > 2) c.push([newcomer(q), q]);
      if (c.length) return some(c.sort((a, b) => a[0] - b[0]), 12)[1];
    }
    const good = [], near = []; let fewest = null, fewestShare = 2;
    for (let b = from; b <= last; b++) {
      let qs; try { qs = await band(b); } catch (e) { if (good.length || near.length) break; throw e; }
      for (const q of qs) {
        if (!open(q)) continue;
        const u = unknownIn(q), n = u.size, cov = 1 - n / q.w.length; let nw = 0; for (const i of u) if (isNew(i)) nw++;
        if (nw && n <= 3 && cov >= 0.85) good.push(q); else if (n && n <= 6 && cov >= 0.7) near.push([n, q]);
        else if (n / q.w.length + Math.random() * 0.02 < fewestShare) { fewestShare = n / q.w.length; fewest = q; }
      }
      if (good.length >= 25 && b >= from + 2) break;
      if (b >= from + 12 && (good.length || near.length)) break;
    }
    // an excerpt the dictionary also gives in English comes first more often than not
    if (good.length) { const tr = good.filter((q) => q.en); return tr.length > 4 && Math.random() < 0.6 ? some(tr, 25) : some(good, 60); }
    if (near.length) { near.sort((a, b) => a[0] - b[0] || (b[1].en ? 1 : 0) - (a[1].en ? 1 : 0)); return some(near, 8)[1]; }
    if (!fewest && from) { st.b = 0; return fewestOf(open); }   // everything from here on read: whatever was passed over
    return fewest;
  }
  async function fewestOf(open) { for (let b = 0; b < D[lc].idx.bands.length; b++) { const q = (await band(b)).find(open); if (q) return q; } return null; }

  // ---- the meaning check: every content word's sense should turn up in your English (the comparing is check.js) ----
  const SKIP_POS = /^(article|det|pron|prep|postp|conj|particle|contraction|intj|interfix|punct|num)/i;
  const CHECK_MAX_Z = 62;
  let checker = null;   // { lc → CartaCheck }, with the English it knows (reader/en.json)
  function loadCheck() { return checker ? Promise.resolve() : get("en.json").catch((e) => { if (e && e.name === "AbortError") throw e; return null; }).then((en) => { checker = window.CartaCheck(en); }); }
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
      // it closes its clause, after the verb: "er stellt es vor.", not "es steht vor dem Haus"
      if (!/^\s*(?:$|[.,;:!?…»«„“”"'’)\]–—-]|(?:und|oder|aber|als|wie|sondern|denn|bis)(?![\p{L}]))/u.test(q.t.slice(p.e))) return;
      // with the nearest verb before it that is conjugated; infinitives and participles between are passed over
      for (let m = k - 1; m >= 0; m--) {
        const v = toks[m]; if (sent(v) !== sent(p)) break; if (v.i < 0) continue;
        const V = d.lex[v.i]; if (!V || !/verb/.test(V[2] || "") || /adverb/.test(V[2]) && !/(^|,)verb/.test(V[2])) continue;
        const j = d.titleIx.get(part + V[0]);
        if (j != null && /(^|,)verb/.test(d.lex[j][2] || "")) { out[k] = j; if (out[m] == null) out[m] = j; break; }
        if (!/(?:n|end|ende[mnrs]?)$/.test(q.t.slice(v.s, v.e))) break;
      }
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
  // avoir, haben and the like only mean something of their own when they aren't making a tense (il avait interrogé, ich habe gesehen)
  const HELP = { fr: new Set(["avoir", "être"]), de: new Set(["haben", "sein", "werden"]) };
  function helping(q, k, L) {
    if (!HELP[lc].has(L[0])) return false;
    for (let m = k + 1; m < q.w.length && m <= k + (lc === "fr" ? 5 : 14); m++) {
      if (/[.!?;:]/.test(q.t.slice(q.w[m - 1][1], q.w[m][0])) || (lc === "de" && /,/.test(q.t.slice(q.w[m - 1][1], q.w[m][0])))) return false;
      const M = D[lc].lex[idOf(q.w[m])], x = q.t.slice(q.w[m][0], q.w[m][1]).toLowerCase(); if (!M) continue;
      const verb = /verb/.test(M[2] || "") && !/^adv/.test(M[2]);
      if (lc === "fr") { if (verb && x !== M[0]) return /(?:é|i|is|it|u|û|us|ert|int|aint|eint|ort)(?:e|s|es)?$/.test(x); if (!/^(adv|pron|det)|,(adv|pron)/.test(M[2] || "") && !/^(pas|plus|jamais|rien|tout|bien|mal|déjà|encore|toujours|même|aussi)$/.test(x)) return false; }
      else if (verb && /^(?:.{0,8}ge.+|be.+|ver.+|er.+|ent.+|zer.+|emp.+|miss.+|.+iert)(?:t|en)$/.test(x) && (x !== M[0] || L[0] !== "sein")) return true;
    }
    return false;
  }
  function judge(q, text) {
    const d = D[lc], items = [], by = new Map(), at = {}, sep = sepVerbs(q), phr = phrasesIn(q);
    for (const [k, y] of q.w.entries()) {
      const i = idOf(y); if (!(i >= 0)) continue;
      const L = d.lex[i]; if (!L || !L[1] || L[7] & 9 || SKIP_POS.test(L[2] || "") || L[3] >= CHECK_MAX_Z) continue;
      let it = by.get(L[0]);
      if (!it) { if (helping(q, k, L)) continue; it = { id: L[0], L, senses: [L[1]], cog: L[5] === 1 ? L[4] : "", adj: /adj|adv/.test(L[2] || ""), noun: /^noun$/.test(L[2] || "") }; by.set(L[0], it); items.push(it); }
      at[i] = L[0];
      if (sep[k] != null) it.senses.push(d.lex[sep[k]][1] || "");   // weh (in "tut … weh"): "hurt" counts
      if (phr[k]) it.senses.push(phr[k].g);   // il y avait: "there was" counts for all three
      // the same spelling with another origin, and the other word it could be (lit: "bed" or "reads")
      for (const j of homsOf(i).concat(Array.isArray(y) && y[3] != null ? [y[3]] : [])) { const A = d.lex[j]; if (A && A[1]) { it.senses.push(A[1]); if (/adj|adv/.test(A[2] || "")) it.adj = true; if (/verb|intj/.test(A[2] || "")) it.noun = false; } }
    }
    const r = checker.judge(items, text, q.en || q.mt || ""), got = new Set(r.got), missed = new Set(r.missed), res = {};
    for (const i in at) if (got.has(at[i])) res[i] = true; else if (missed.has(at[i])) res[i] = false; else res[i] = null;
    return { got: r.got.map((t) => by.get(t).L), missed: r.missed.map((t) => by.get(t).L), res, mine: r.mine };
  }

  // ---- state of the division ----
  let page, scroll, lc = null, st = null, cur = null, view = "landing", tapped = null, inlayOpen = false, checked = null;
  let tappedHere = new Set(), draftT = 0;
  // on to another language: what you were writing is kept, and the old one's progress is let go before the new one's has loaded
  function setLang(l) { if (l !== lc) { if (st && lc && view === "tr") keepDraft(); st = null; cur = null; checked = null; tapped = null; } lc = l; }
  const keepDraft = () => { clearTimeout(draftT); if (st && st.cur && lc) store(lc, st); };
  const tapHere = (K) => { tappedHere.add(K); st.tap = [...tappedHere]; };
  addEventListener("pagehide", () => { if (view === "tr") keepDraft(); });
  const S = { get() { try { return JSON.parse(localStorage.getItem("carta.learn")) || {}; } catch (e) { return {}; } }, set(v) { try { localStorage.setItem("carta.learn", JSON.stringify(v)); } catch (e) {} } };
  function remember() { S.set({ view, lc }); }

  // ---- landing: one row per language ----
  function landing() {
    view = "landing"; remember(); closeInlay(); stopSpeech();
    page.classList.remove("ln-holed");
    scroll.innerHTML = "";
    const box = el("div", "block ln-landing");
    box.appendChild(window.CartaDiv.header("Learn"));
    const row = (name, sub, acts) => {
      const r = el("section", "lrow");
      const t = el("div", "lrow-top"); t.append(el("span", "lrow-name", name), el("i", "lrow-sub", sub || "")); r.appendChild(t);
      const a = el("div", "lrow-acts"); acts.forEach((x) => a.appendChild(x)); r.appendChild(a);
      box.appendChild(r);
    };
    const big = (label, sub, fn, off) => { const b = button("big", null, off ? null : fn); b.append(el("span", null, label)); if (sub) b.append(el("i", null, sub)); b.disabled = !!off; return b; };
    const nw = (n) => n + (n === 1 ? " word" : " words"), nEn = K.saved.en().length;
    row("English", "", [big("Quiz", nEn ? nw(nEn) + " saved" : "ten half-forgotten words", quizEn)]);
    for (const l of ["fr", "de"]) {
      const s = loadState(l), n = s ? Object.values(s.learn || {}).filter((x) => typeof x === "number" || isDue(x)).length : 0, any = s && Object.keys(s.learn || {}).length;
      const acts = [big("Translate", s && (s.cur && !s.cur.wk || (s.queue || []).some((x) => x.dr)) ? "continue" : s ? "a new excerpt" : "start here", () => translate(l)),
        big("Quiz", n ? nw(n) + " due" : any ? "nothing due yet" : "once you’ve met some words", () => quiz(l), !n)];
      for (const W of WORKS[l] || []) acts.push(big(W.name, s && s.work && s.work.slug === W.slug ? "continue" : "stories, in order", () => shelf(l, W)));
      row(LANG[l].own, s ? "Level " + levelOf(l, s) : "", acts);
    }
    scroll.appendChild(box);
    scroll.scrollTop = 0;
  }

  // ---- a shelf of works (Kafka): each piece, how far you are; tap one to read on from there ----
  async function shelf(l, W) {
    setLang(l); view = "shelf"; remember(); closeInlay(); stopSpeech();
    const turn = ++turns; waiting("Loading…", () => shelf(l, W));
    let list;
    try { await load(l); list = await works(l, W.slug); } catch (e) { list = []; }
    if (turn !== turns || view !== "shelf") return;   // closed while it loaded
    st = loadState(l);
    scroll.innerHTML = "";
    const box = el("div", "block ln-landing");
    const h = el("header", "phead"); h.appendChild(el("h1", "sc", W.name));
    h.appendChild(button("close", "×", landing, "Close"));
    box.appendChild(h);
    if (!list.length) { box.append(el("p", "note", "Couldn’t load the stories. Are you online?"), button("btn", "Try again", () => shelf(l, W))); scroll.appendChild(box); return; }
    box.appendChild(el("p", "note", W.author + ", a paragraph at a time, shortest stories first."));
    const wp = (st && st.wp) || {};
    for (const w of list) {
      const k = wp[W.slug + "/" + w.id] || 0, n = w.ps.length;
      const sub = k >= n ? "read" : k ? (k + 1) + " of " + n : n === 1 ? "one paragraph" : n + " paragraphs";
      const b = button("big"); b.append(el("span", null, w.t), el("i", null, sub));
      b.addEventListener("click", () => readWork(l, W, w.id, k >= n));
      box.appendChild(b);
    }
    scroll.appendChild(box);
    scroll.scrollTop = 0;
  }
  async function readWork(l, W, id, again) {
    setLang(l); view = "tr"; const turn = ++turns; waiting("Loading…", () => readWork(l, W, id, again));
    try { await load(l); } catch (e) { if (turn === turns && view === "tr") stuck(() => readWork(l, W, id, again)); return; }
    if (turn !== turns || view !== "tr") return;
    st = loadState(l);
    if (!st || st.reset) { await translate(l, true); if (view === "tr") then = () => readWork(l, W, id, again); return; }   // placement first, then the story you chose
    st.wp = st.wp || {};
    const key = W.slug + "/" + id;
    if (again) { st.wp[key] = 0; (st.wr = st.wr || {})[key] = Date.now(); if (st.wd) delete st.wd[key]; }   // wr: begun again then
    const same = st.work && st.work.slug === W.slug && st.work.id === id && st.cur && st.cur.wk === key;
    st.work = { slug: W.slug, id }; st.wm = Date.now();   // wm: when a story was last opened or left
    if (!same) park();
    save();
    translate(l, true);
  }

  // ---- placement: how much do you have (first time in a language) ----
  let then = null, asked = null;   // what waits on the level you pick; the example you asked for from a card
  function placement() {
    then = null;
    scroll.innerHTML = "";
    const box = el("div", "block");
    box.appendChild(header(false));
    box.appendChild(el("h2", "ln-h", "How much " + LANG[lc].name + " do you have?"));
    box.appendChild(el("p", "note", "Excerpts are picked so only one to three words are new. Write what each says in English; tap a word to see where it comes from."));
    for (const [, label, z, sub] of LEVELS[lc]) {
      const b = button("big ln-level"); b.append(el("span", null, label), el("i", null, sub));
      // a reset level keeps your words; only the stretch starts again
      b.addEventListener("click", () => { st = st ? Object.assign(st, { z, z0: z, hist: [], reset: 0, b: 0, bt: Date.now() }) : { v: 2, z, known: {}, learn: {}, seen: {}, author: null, n: 0 }; save(); const go = then; then = null; if (go) go(); else translate(lc); });
      box.appendChild(b);
    }
    scroll.appendChild(box);
  }
  function header(withListen) {
    const h = el("header", "phead");
    h.appendChild(el("h1", "sc", LANG[lc].own));
    /* shown even before the voice list arrives (Safari fills it late): the language alone is enough to speak */ if (withListen && SP) { const b = button("ln-listen sc", "Listen", listen); h.appendChild(b); }
    h.appendChild(button("close", "×", landing, "Close"));
    return h;
  }

  // on its way: always with a way out, and after a while another try
  let slow = 0;
  function waiting(t, again) {
    clearTimeout(slow); page.classList.remove("ln-holed"); scroll.innerHTML = ""; const b = el("div", "block"), turn = turns; b.append(header(false), el("p", "note", t)); scroll.appendChild(b);
    slow = setTimeout(() => { if (turn === turns && b.isConnected) b.append(el("p", "note", "This is taking a while. Are you online?"), button("btn", "Try again", () => afresh(again))); }, 12000);
  }
  function afresh(again) { ++turns; const old = [...asking]; asking.clear(); old.forEach((c) => c.abort()); setTimeout(again, 30); }   // the refusals land first, so nothing hangs on to the old request
  // nothing came: say so, with a way out and another try
  function stuck(again) {
    scroll.innerHTML = ""; const b = el("div", "block");
    b.append(header(false), el("p", "note", "Couldn’t load the excerpts. Are you online?"), button("btn", "Try again", again)); scroll.appendChild(b);
  }
  // English you went on mending after Check is the English that is kept with it
  function mend() { const x = st.fin && st.tx && st.tx[st.tx.length - 1]; if (x && st.cur && x.t === st.cur.t && (st.draft || "").trim() && x.you !== st.draft) { x.you = st.draft; x.m = Date.now(); } }
  // the paragraph on screen is behind you, unless the story has been begun again since it came up
  const stale = (c) => !!(c && c.wk && c.at && ((st.wr || {})[c.wk] || 0) > c.at);
  function past(c) { if (c.wk && !stale(c)) { st.wp = st.wp || {}; st.wp[c.wk] = Math.max(st.wp[c.wk] || 0, c.wi + 1); } }
  // leaving an excerpt you haven't finished: it waits with your English (a paragraph of a work at its place, any other at the head of the queue)
  function park() {
    const c = st.cur; if (!c || !c.t) return; mend(); const mine = { dr: st.draft || "", tp: st.tap || [] };
    if (c.wk) { if (st.fin) { past(c); if (st.wd) delete st.wd[c.wk]; } else if (mine.dr || mine.tp.length) (st.wd = st.wd || {})[c.wk] = Object.assign({ i: c.wi, at: c.at || 0 }, mine); }
    else if (st.fin) st.seen[keyOf(c)] = 1;
    else if (mine.dr || mine.tp.length) (st.queue = st.queue || []).unshift(Object.assign({}, c, mine));
    st.cur = null; st.draft = ""; st.tap = []; st.checked = null; st.fin = 0;
  }

  // ---- translate ----
  async function translate(l, inWork) {
    setLang(l); view = "tr"; remember();
    const turn = ++turns; waiting("Loading…", () => translate(l, inWork));
    try { await Promise.all([load(lc), loadCheck()]); } catch (e) { if (turn === turns && view === "tr") stuck(() => translate(l, inWork)); return; }
    if (turn !== turns || view !== "tr") return;   // you closed it, or asked for something else, while it loaded
    st = loadState(lc);
    if (!st || st.reset) return placement();
    inWorks = !!inWork && !!st.work; openWork = inWorks ? st.work : null;
    if (!inWork && st.work) { st.work = null; st.wm = Date.now(); if (st.cur && st.cur.wk) park(); save(); }
    if (asked && asked.lc === lc) { const q = asked.q; asked = null; if (st.cur && st.cur.t === q.t) {} else { park(); const kept = (st.queue || []).find((x) => x.t === q.t); st.queue = (st.queue || []).filter((x) => x.t !== q.t); st.queue.unshift(kept || q); } save(); }   // the example you tapped comes now, not after the one you were on
    // the marks belong to one excerpt: without this, a Check left every later excerpt "checked"
    // (taps did nothing, and Next stood where Check should be)
    checked = null; tapped = null; tappedHere = new Set(st.cur && st.tap || []);   // what you looked up or missed here still counts as that
    if (st.cur && stale(st.cur)) { if (st.wd) delete st.wd[st.cur.wk]; st.cur = null; st.draft = ""; st.tap = []; st.checked = null; st.fin = 0; save(); }   // begun again elsewhere: from the top
    if (st.cur && st.cur.t && !/^\s*Translation\s*:/.test(st.cur.t)) { cur = st.cur; render(); } else next();
  }
  async function next(commit) {
    if (commit === "read" && cur) {
      const now = Date.now();
      for (const y of cur.w) {
        const i = idOf(y); if (i < 0) continue;
        const w = wk(D[lc].lex[i]), x = lrn(w);
        if (x) { if (!tappedHere.has(w) && x.due <= now) held(w, x, now, checked && checked.res[i] === true); }
        else if (!known(i)) st.known[w] = 1;
      }
      st.days = st.days || {}; st.days[today()] = (st.days[today()] || 0) + 1;
      st.n++;
    }
    // skipped: it won't come round again, but nothing is learned from it: no word counts as read
    // done with before the wait below: closed meanwhile, it doesn't come back to be counted again; and a sync landing reads what's stored
    if (commit && cur) { mend(); st.seen[keyOf(cur)] = 1; past(cur); st.cur = null; st.draft = ""; st.tap = []; st.checked = null; st.fin = 0; save(); }
    const note = (t, again) => { scroll.innerHTML = ""; page.classList.remove("ln-holed"); const b = el("div", "block"); b.append(header(false), el("p", "note", t)); if (again) b.append(button("btn", "Try again", () => next())); scroll.appendChild(b); };
    const turn = ++turns; waiting("Finding an excerpt…", () => next());
    // an example queued from a word card comes first
    let q = null;
    if (inWorks && !st.work && openWork) st.work = openWork;   // another device's progress came in meanwhile
    if (st.work && inWorks) {   // reading a work: its next paragraph (Skip and Next both move on)
      const W = st.work, key = W.slug + "/" + W.id; let list;
      try { list = await works(lc, W.slug); } catch (e) { if (turn === turns && view === "tr") note("Couldn’t load the story. Are you online?", true); return; }
      if (turn !== turns || view !== "tr") return;
      st.wp = st.wp || {};
      // English you left half-written comes back with its paragraph, even if another device has read on since
      const d = st.wd && st.wd[key], back = d && (d.dr || "").trim() && d.i < (st.wp[key] || 0) && (!d.at || ((st.wr || {})[key] || 0) <= d.at);
      q = workPara(W.slug, list, W.id, back ? d.i : st.wp[key] || 0); if (q) q.at = Date.now();
      if (!q) { st.work = null; st.wm = Date.now(); openWork = null; st.cur = null; save(); return shelf(lc, (WORKS[lc] || []).find((x) => x.slug === W.slug)); }
    }
    if (!q && st.queue && st.queue.length) q = st.queue.shift();
    if (!q) try { q = await pick(); } catch (e) { if (turn === turns && view === "tr") { st.cur = null; save(); note("Couldn’t load the excerpts. Are you online?", true); } return; }
    if (turn !== turns || view !== "tr") return;   // you left, or asked again, while it loaded
    cur = q; tappedHere = new Set(); checked = null; tapped = null;
    if (q && !q.conv) { q.w = q.w.map((x) => [x[0], x[0] + x[1], x[2], x[3]]); q.conv = 1; }
    const kept = q && (q.wk ? (st.wd && st.wd[q.wk] && st.wd[q.wk].i === q.wi ? st.wd[q.wk] : null) : q.dr != null ? q : null);   // where you left it
    st.draft = (kept && kept.dr) || ""; st.tap = (kept && kept.tp) || []; tappedHere = new Set(st.tap);
    if (kept && q.wk) delete st.wd[q.wk]; if (q) { delete q.dr; delete q.tp; }
    st.cur = q; st.checked = null; st.fin = 0; save();
    if (!q) { scroll.innerHTML = ""; const b = el("div", "block"); b.append(header(false), el("p", "note", "Nothing left at this level.")); scroll.appendChild(b); return; }
    render();
  }

  function render() {
    closeInlay(); stopSpeech();
    page.classList.add("ln-holed");
    scroll.innerHTML = "";
    const q = cur;
    const top = el("div", "block ln-top");
    top.appendChild(header(true));
    const p = el("p", "ln-ex" + (q.t.length > 170 ? " ln-long" : "")); p.lang = lc;
    // while the keyboard is up a tap would first close it, the page would move, and the click would land on another word: take it as the finger lifts
    let down = null;
    let slid = 0; p.addEventListener("scroll", () => { slid = Date.now(); }, { passive: true, capture: true });   // a touch that stops a scroll is no tap
    p.addEventListener("touchstart", (e) => { const t = e.touches[0]; down = e.touches.length === 1 && Date.now() - slid > 90 ? { x: t.clientX, y: t.clientY, t: Date.now(), w: e.target.closest(".ln-w") } : null; }, { passive: true });
    p.addEventListener("touchend", (e) => { const t = e.changedTouches[0], d = down; down = null; if (!d || !d.w || !page.classList.contains("ln-typing") || Date.now() - d.t > 600 || Math.hypot(t.clientX - d.x, t.clientY - d.y) > 10 || String(window.getSelection() || "")) return; e.preventDefault(); d.w.click(); });
    p.addEventListener("mousedown", (e) => { if (page.classList.contains("ln-typing") && e.target.closest(".ln-w")) e.preventDefault(); });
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
    const full = button("ln-full", "⤢", () => toSwap(), "Full screen");
    const know = button("ln-know sc", "I know this", () => iKnow());
    const shut = button("ln-shut", "×", () => closeInlay(), "Close the map");
    fig.append(full, know, shut);
    const bottom = el("div", "block ln-bottom");
    const wrap = el("div", "ln-you-wrap");
    const ta = el("textarea", "ln-you"); ta.rows = 1; ta.lang = "en"; ta.placeholder = "Your English…";
    ta.setAttribute("aria-label", "Your English"); ta.setAttribute("autocapitalize", "sentences"); ta.spellcheck = true;
    ta.value = st.draft || "";
    wrap.dataset.v = ta.value;
    // kept as you type: closing Learn, or the phone closing Carta, loses nothing
    ta.addEventListener("input", () => { wrap.dataset.v = ta.value; st.draft = ta.value; clearTimeout(draftT); draftT = setTimeout(keepDraft, 300); foot(); });
    ta.addEventListener("blur", keepDraft);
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
    // a press on Check or Skip must not close the keyboard first: the page would grow back and the
    // button slide out from under the finger before the click lands
    const f = el("div", "foot"); bottom.appendChild(f);
    f.addEventListener("pointerdown", (e) => { if (document.activeElement === ta) e.preventDefault(); });
    f.addEventListener("mousedown", (e) => { if (document.activeElement === ta) e.preventDefault(); });
    f.addEventListener("touchend", (e) => { const b = e.target.closest("button"); if (b && !b.disabled && document.activeElement === ta) { e.preventDefault(); b.click(); } });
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
  let footOf = null, footAt = 0;
  function foot() {
    const f = page.querySelector(".foot"); if (!f) return;
    const now = (cur && cur.t) + (checked ? "|checked" : ""); if (now !== footOf) { footOf = now; footAt = Date.now(); }
    f.innerHTML = "";
    if (checked) {
      const leg = el("span", "ln-legend");
      leg.innerHTML = '<span class="ln-k ln-k-got">blue</span> you translated it · <span class="ln-k ln-k-miss">red</span> you missed it; you’ll see it again';
      const n = button("btn go", "Next"); n.addEventListener("click", () => { if (Date.now() - footAt < 700) return; stopSpeech(); next("read"); });   // it stands where Check was: a double click is not "next"
      f.append(leg, n);
    } else {
      sayFull(); const ta = page.querySelector(".ln-you");
      const sk = button("ln-skip sc", "Skip"); let sure = 0;
      sk.addEventListener("click", () => {   // what you wrote goes with the excerpt: say so first
        if (Date.now() - footAt < 700) return;
        if (sure && Date.now() - sure < 600) return;   // the second tap of a double tap is no answer
        if (!sure && ta && ta.value.trim()) { sure = Date.now(); sk.textContent = "Skip and drop your English?"; setTimeout(() => { sure = 0; sk.textContent = "Skip"; }, 4000); return; }
        stopSpeech(); next("skip"); });
      const c = button("btn go", "Check"); c.disabled = !(ta && ta.value.trim()); c.addEventListener("click", () => doCheck());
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
        tapHere(K);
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
    if (!L || !RM.loaded()) return -1;
    let n = L[6] >= 0 && RM.build() === D[lc].idx.build ? L[6] : RM.findIn(LANG[lc].name, L[0]);
    if (n < 0 && L[4]) n = RM.find(L[4]);
    return n;
  }
  // a German compound the dictionary lacks (Weinhandlung): two map words, the last a noun.
  // Same rule as compound_parts in scripts/reader_resolve.py. Returns [first, last] map indexes.
  const LINK = ["", "s", "es", "n", "en", "e", "er"];
  function compoundOf(word) {
    const rm = RM; if (lc !== "de" || !rm.loaded()) return null;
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
      Promise.all([lemmaOf(at, i), readingsOf(at, surface, i)]).then(([m, rs]) => {
        if (!co.isConnected || lc !== at) return;
        const f = lemmaForms(at, L[0], m);
        if (f) { hw.textContent = f.head; if (f.sub) hw.after(el("span", "ln-co-forms", f.sub)); }
        if (rs.length) { const line = el("span", "ln-co-c ln-co-f"); const s0 = el("i", null, surface); line.append(s0, document.createTextNode(": "), formLine(rs)); const g = co.querySelector(".ln-co-g"); (g || cw).after(line); }
      });
    }
    const cp = !L && i === -1 ? compoundOf(w.textContent) : null;
    if (cp) {
      // its parts, each with its sense once the map has it; the map shows the last part
      const g = el("span", "ln-co-g", RM.label(cp[0]) + " + " + RM.label(cp[1])); co.appendChild(g);
      Promise.all(cp.map((j) => RM.details(j))).then((ds) => {
        if (!g.isConnected) return;
        g.textContent = cp.map((j, k) => RM.label(j) + (ds[k] && ds[k].g ? " ‘" + ds[k].g.split(/[;,]/)[0].trim() + "’" : "")).join(" + ");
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
    if (n >= 0 && !cp && !(L && L[7] & 4)) RM.details(n).then((d) => { if (d && d.ipa && co.isConnected && tapped && tapped.n === n) cw.appendChild(el("span", "ln-co-say", d.ipa.replace(/^\/|\/$/g, ""))); });
    window.CartaDiv.placeMap();
    if (n >= 0) {
      const rm = RM;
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
    if (inlayOpen) { inlayOpen = false; RM.setMarks(null); window.CartaDiv.placeMap(); }
  }
  function iKnow() {
    if (!tapped) return;
    const L = tapped.i >= 0 ? D[lc].lex[tapped.i] : null;
    if (L) { const K = wk(L); delete st.learn[K]; tappedHere.delete(K); st.tap = [...tappedHere]; st.known[K] = Date.now(); st.undo = { k: K, d: Date.now() }; save(); tapped.w.classList.remove("ln-new"); }
    closeInlay();
    const ta = page.querySelector(".ln-you"); if (ta) ta.focus({ preventScroll: true }); // inside the tap, so iOS raises the keyboard
  }
  // ⤢: the map fills the screen; this page waits as the strip
  function toSwap() {
    if (!tapped || tapped.n < 0) return;
    const n = tapped.n;
    closeInlay();
    window.CartaDiv.swap(true, () => window.Carta.open(n));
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
    const plain = (x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'").toLowerCase();
    for (const part of text.split(/([A-Za-zÀ-ɏ]+(?:['’][A-Za-z]+)?)/)) {
      if (/^[A-Za-zÀ-ɏ]/.test(part) && r.mine.has(plain(part))) done.appendChild(el("span", "ln-got", part)); else done.appendChild(document.createTextNode(part));
    }
    done.addEventListener("click", () => { // back to writing: the marks go
      checked = null; st.checked = null; save(); done.remove(); ta.parentElement.hidden = false;
      page.querySelectorAll(".ln-ex .ln-w").forEach((w) => w.classList.remove("ln-got", "ln-miss"));
      page.querySelector(".ln-result").innerHTML = ""; foot(); ta.focus({ preventScroll: true });
    });
    ta.parentElement.hidden = true; ta.parentElement.after(done);
    const n = r.got.length + r.missed.length;
    const out = page.querySelector(".ln-result"); out.innerHTML = "";
    out.appendChild(el("span", "sc", !n ? "Nothing to check here" : (cur.en ? "Translation · " : cur.mt ? "" : "Word by word · ") + r.got.length + " of " + n));
    if (cur.en) out.appendChild(el("p", "ln-tr", cur.en));
    // a machine translation (made on the Mac, scripts/merge-machine-translations.py): shown, marked as such
    else if (cur.mt) { out.appendChild(el("span", "sc ln-mt-cap", "Machine translation")); out.appendChild(el("p", "ln-tr ln-mt", cur.mt)); }
    // word by word: what you missed first; the rest a tap away, or all of it when there is no translation to read
    const ul = el("ul", "ln-wbw"), rest = el("ul", "ln-wbw"), shown = new Set();
    for (const [k, y] of cur.w.entries()) {
      const i = idOf(y); if (!(i >= 0) || !(i in r.res)) continue;
      const L = D[lc].lex[i]; if (shown.has(L[0])) continue; shown.add(L[0]);
      const li = el("li", r.res[i] ? "ln-got-row" : r.res[i] === false ? "ln-miss-row" : ""); li.lang = lc;
      const other = homsOf(i).map((j) => D[lc].lex[j][1]).filter((g) => g && g !== L[1]);
      const sv = sepVerbs(cur)[k], S = sv != null && sv !== i ? D[lc].lex[sv] : null;
      const surface = cur.t.slice(y[0], y[1]), head = el("span", "ln-wbw-h"), lem = el("span", "ln-wbw-l", surface !== L[0] ? L[0] : "");
      head.append(el("b", null, surface), lem);
      li.append(head, el("span", "ln-wbw-g", L[1] + other.map((g) => " · or " + g).join("") + (S ? " · here part of " + S[0] + ": " + S[1] : "")));
      { const at = lc; Promise.all([lemmaOf(at, i), readingsOf(at, surface, i)]).then(([m, rs]) => {
          if (!li.isConnected && !rest.contains(li)) return;
          const f = lemmaForms(at, L[0], m); if (f) lem.textContent = f.head + (f.sub ? ", " + f.sub : "");
          if (rs.length) li.appendChild(formLine(rs));
        }); }
      (r.res[i] === false || !(cur.en || cur.mt) ? ul : rest).appendChild(li);
    }
    // the phrases in it, as phrases
    const seenPh = new Set();
    for (const ph of Object.values(phrasesIn(cur))) {
      if (seenPh.has(ph)) continue; seenPh.add(ph);
      const li = el("li", "ln-ph-row"); li.lang = lc;
      li.append(el("b", null, ph.t), document.createTextNode(" " + ph.g)); (cur.en || cur.mt ? rest : ul).appendChild(li);
    }
    if (ul.children.length) out.appendChild(ul);
    if (rest.children.length) { const more = button("ln-more sc", ul.children.length ? "The other words" : "Word by word", () => { more.replaceWith(rest); }); out.appendChild(more); }
    if (!restoring && !st.fin) {   // the first try is the one that counts: mending your English and checking again changes no score
      for (const L of r.missed) { // a word you didn't carry over joins your words, as if you'd tapped it
        const K = wk(L); if (tappedHere.has(K)) continue; tapHere(K);
        const x = lrn(K) || { n: 0, s: 0, due: 0, src: cur.a || "" };
        lapse(x); x.due = Date.now() + INT[0];
        const w = [...page.querySelectorAll(".ln-ex .ln-w")].find((s) => D[lc].lex[+s.dataset.i] === L); if (w) x.ctx = ctxOf(w);
        st.learn[K] = x; delete st.known[K];
      }
      for (const L of r.got) { const x = lrn(wk(L)); if (x) x.e = Math.min(1.6, (x.e || 1) + 0.08); }
      adapt(n ? r.got.length / n : null, n);
      (st.tx = st.tx || []).push({ a: cur.a || "", t: cur.t, you: text, got: r.got.length, n, d: Date.now() });
      if (st.tx.length > 300) st.tx.splice(0, st.tx.length - 300);
      st.fin = 1;
    } else if (!restoring && st.tx && st.tx.length && st.tx[st.tx.length - 1].t === cur.t && st.tx[st.tx.length - 1].you !== text) { st.tx[st.tx.length - 1].you = text; st.tx[st.tx.length - 1].m = Date.now(); }
    st.draft = text; st.checked = 1; save();
    foot();
  }

  // ---- quiz: the words you keep missing, in the sentence where you met them ----
  let quizWord = "";
  async function quiz(l) {
    setLang(l); view = "quiz"; remember(); closeInlay(); stopSpeech();
    ++turns; waiting("Loading…", () => quiz(l));
    try { await load(lc); } catch (e) { if (view === "quiz") stuck(() => quiz(l)); return; }
    if (view !== "quiz" || lc !== l) return;
    st = loadState(lc); if (!st) return landing();
    const byKey = new Map(); D[lc].lex.forEach((L, i) => { if (L && !byKey.has(wk(L))) byKey.set(wk(L), i); });
    // only what is due, the most-missed first
    const words = Object.keys(st.learn).map((k) => [k, lrn(k)]).filter(([k, x]) => byKey.has(k) && isDue(x))
      .sort((a, b) => (b[1].n - a[1].n) || (a[1].due - b[1].due)).slice(0, 5);
    if (!words.length) return landing();
    const items = words.map(([k, x]) => { const i = byKey.get(k), L = D[lc].lex[i]; return { word: L[0], lc, ctx: x.ctx, k, i }; });
    window.CartaQuiz.run(scroll, { cap: LANG[lc].own + " · Quiz", items, choices: (it) => choices(it.i), close: landing, onWord: (it) => { quizWord = it.word; toMap(mapIndex(D[lc].lex[it.i])); },
      answer(it, ok) {
        const now = Date.now(), x = lrn(it.k); if (!x) return;
        if (!ok) { lapse(x); x.due = now + INT[0]; } else if (x.due <= now) held(it.k, x, now); else { x.e = Math.min(1.6, (x.e || 1) + 0.04); x.m = now; }
        save();
      } });
  }
  function choices(i) {   // the right meaning and three of the same kind of word, about as common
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
  function toMap(i) { if (i >= 0) window.CartaDiv.swap(true, () => window.Carta.open(i)); }
  async function quizEn() {
    setLang(null); view = "quiz"; closeInlay(); stopSpeech(); page.classList.remove("ln-holed");
    scroll.innerHTML = '<div class="block"><p class="note">Finding ten words…</p></div>';
    const items = await window.CartaQuiz.english(); if (view !== "quiz" || lc) return;
    if (!items.length) { scroll.firstChild.firstChild.textContent = "Couldn’t load the words."; return; }
    window.CartaQuiz.run(scroll, { cap: "English · Quiz", items, choices: (it) => it.opts, close: landing, onWord: (it) => { quizWord = it.word; toMap(RM.find(it.word)); }, missed: "A word you save comes back until it holds.",
      answer: (it, ok) => { if (K.saved.has(it.word, "English")) window.CartaQuiz.answered(it.word, ok); } });
  }

  // ---- the division ----
  window.CartaDiv.define("Learn", {
    mount(p) {
      page = p; page.classList.add("ln-page");
      scroll = el("div", "scroll ln-scroll"); page.appendChild(scroll);
      // the window follows the page when it scrolls or the keyboard changes the layout
      const follow = () => { if (inlayOpen) window.CartaDiv.placeMap(); };
      scroll.addEventListener("scroll", follow, { passive: true });
      scroll.addEventListener("touchstart", () => { handAt = Date.now(); }, { passive: true });
      scroll.addEventListener("wheel", () => { handAt = Date.now(); }, { passive: true });
      // the map window answers the trackpad like the map itself (slide moves, pinch zooms)
      page.addEventListener("wheel", (e) => {
        if (!inlayOpen || !RM.wheel || e.target.closest(".ln-co, .ln-full, .ln-know")) return;
        const f = page.querySelector(".ln-inlay"), r = f && f.getBoundingClientRect();
        if (!r || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
        e.preventDefault(); RM.wheel(e);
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
    deep: () => view !== "landing",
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
      if (view === "quiz") return { cap: "Learn · Quiz", body: el("span", null, quizWord) };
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
  window.CartaLearn = {
    loadState,
    words(l) { const s = loadState(l); return s ? s.learn : {}; },
    lex(l) { return load(l).then(() => D[l].lex); },
    // "I know this" taken back: the word goes back on your pile
    undoKnow(l, k) { const s = loadState(l); if (!s) return; delete s.known[k]; s.learn[k] = { n: 1, s: 0, due: Date.now(), m: Date.now() }; s.undo = null; s.mt = Date.now(); store(l, s); if (st && lc === l) st = s; },
    // your unfinished English waits at the head of the queue; an open Learn goes back to its front page, and asks there how much you have
    resetLevel(l) { const open = lc === l && st && view !== "landing"; if (open && view === "tr") keepDraft(); const s = open ? st : loadState(l), was = st; if (!s) return; st = s; park(); st = was; s.reset = 1; s.mt = Date.now(); store(l, s); if (lc === l) st = s; if (open) { ++turns; closeInlay(); view = "landing"; remember(); } },
    open(l) { window.CartaDiv.go("Learn"); translate(l); },
    // a word card's example: it becomes your next excerpt
    queue(l, q) { asked = { lc: l, q: Object.assign({}, q) }; return true; },
  };
})();
