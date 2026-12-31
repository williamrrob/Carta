// The pages over the map: Learn · Search · Saved, chosen from the hand; Explore is the map itself.
//
// One map serves them all. It never moves or resizes: a page lies over it, and a page that wants the
// map either opens a window in itself (RootMap.setViewport; Learn does) or *swaps*: the page slides
// away, the map fills the screen, and the page waits as a strip at the bottom (tap it to come back).
// Each page keeps its own place on the map: camera, lit word and marks are saved when you leave it.
//
// A page registers with CartaDiv.define(name, {mount(page), enter(), again(), leave(), back(), strip(), window()}).
// Search and Saved live here; Learn is learn.js.
(function () {
  "use strict";
  const K = window.Kit, { el, button, store } = K, RM = window.RootMap, Carta = window.Carta;
  const NAMES = ["Explore", "Learn", "Search", "Saved"];
  const app = document.querySelector(".app"), pages = {}, mods = {}, scenes = {};   // scenes: page → { map, at }
  let cur = "Explore", swapped = false, started = false, strip, bar, bBack, bFwd, bOut;

  // ---- the shell ------------------------------------------------------------------------
  function header(title) { const h = el("header", "phead"); h.append(el("h1", "sc", title), button("close", "×", () => go("Explore"), "Close, back to the map")); return h; }
  function build() {
    for (const n of NAMES.slice(1)) {
      const p = el("section", "page"); p.dataset.div = n; p.hidden = true; p.setAttribute("aria-label", n);
      if (n !== "Learn") p.append(header(n));       // Learn's screens carry their own
      p.addEventListener("transitionend", (e) => { if (e.target === p) placeMap(); });   // a window measured mid-slide is measured again once the page settles
      app.append(p); pages[n] = p;
    }
    strip = button("strip", null, () => swap(false), "Back to the page"); strip.hidden = true;
    bar = document.getElementById("nav");
    bBack = button("sq", "←", Carta.back, "Back"); bFwd = button("sq", "→", Carta.fwd, "Forward"); bOut = button("sq", "⤢", Carta.out, "Step out");
    bar.append(bBack, bFwd, bOut); app.append(strip);
    Carta.on(() => { bBack.disabled = !Carta.canBack(); bFwd.disabled = !Carta.canFwd(); bOut.disabled = !Carta.canOut(); });
    explore.build();
    window.addEventListener("resize", () => { if (started) placeMap(); });
  }
  // the height the row of buttons takes at the bottom, and the strip's while a page is swapped away
  const ROW = 78;
  function floor() {
    if (!started || (cur !== "Explore" && !swapped)) return 0;   // the window can resize before the page is built
    const safe = parseFloat(getComputedStyle(bar).marginBottom) || 0;
    return ROW + safe + (swapped && !strip.hidden ? strip.offsetHeight + 10 : 0);
  }
  // where the map may show for the current state
  function placeMap() {
    app.style.setProperty("--floor", floor() + "px");
    if (cur === "Explore" || swapped) { RM.setViewport(null); Carta.reframe(); return; }
    const r = app.getBoundingClientRect(), w = mods[cur] && mods[cur].window ? mods[cur].window() : null;
    RM.setViewport(w ? { top: w.top, bottom: r.height - w.bottom, left: w.left, right: r.width - w.right } : { top: r.height, bottom: 0 });
  }
  function render() {
    app.dataset.div = cur; app.dataset.swap = swapped ? "1" : "";
    for (const n in pages) pages[n].hidden = n !== cur;
    strip.hidden = !swapped;
    if (swapped) { const s = mods[cur].strip(); strip.textContent = ""; strip.append(el("span", "sc", s.cap)); if (s.body) strip.append(s.body); }
    bOut.hidden = cur !== "Explore";
    explore.show(cur === "Explore");
    placeMap();
  }

  const save = (k) => { if (RM.loaded()) scenes[k] = { whole: Carta.at() < 0 && RM.whole(), map: RM.scene(), at: Carta.at() }; };
  // put a page's map back as it was, with its word and callout
  async function restore(k) {
    const sc = scenes[k]; if (!sc) { if (k === "Explore") Carta.home(); return; }
    if (sc.at !== Carta.at()) { if (sc.at >= 0) await Carta.open(sc.at, { keep: 1, sheet: "callout", still: 1 }); else Carta.home(); }
    if (sc.whole) RM.overview(0); else RM.setScene(sc.map, 0);   // the phone may have turned meanwhile: the whole chart is fitted again
  }
  function go(n) {
    if (!NAMES.includes(n)) return;
    if (n === cur) { if (swapped) swap(false); else if (n === "Explore") Carta.home(); else if (mods[n].again) mods[n].again(); return; }
    if (cur === "Explore") save("Explore"); else if (swapped) save(cur);
    if (mods[cur] && mods[cur].leave) mods[cur].leave();
    cur = n; swapped = false; store.set("carta.div", { cur: n });
    mount(n); render();
    if (n === "Explore") restore("Explore");
    if (mods[n] && mods[n].enter) mods[n].enter();
  }
  function mount(n) { const m = mods[n]; if (m && !m.mounted && m.mount) { m.mounted = true; m.mount(pages[n]); } }
  // the map fills the screen and the page waits as the strip; then() says where to go on it
  function swap(want, then) {
    if (cur === "Explore" || want === swapped) { if (then) then(); return; }
    if (!want) save(cur);
    swapped = want; render();
    if (want) { if (then) then(); else restore(cur); }
    else if (mods[cur].back) mods[cur].back();
  }

  // ---- a word in a list: the word, its language, its meaning -----------------------------------
  function row(i, o) {
    const inf = RM.info(i), b = button("res", null, o.go), h = el("span", "res-head"), g = el("i", "res-g");
    h.append(el("span", "res-w", inf.label), el("span", "sc", K.langName(inf.lang))); b.append(h, g);
    const say = (t) => { g.textContent = [t && K.clip(t, 90), o.note].filter(Boolean).join(" · "); };
    RM.details(i).then((d) => { const t = d.g || d.sd; if (t || !inf.isWord) say(t); else K.word(inf.label).then((r) => say(r && r.d && r.d[0] ? r.d[0].g : "")); });
    return b;
  }

  // ---- Search: words in all four languages, inflected forms understood; then the older forms and other languages ----
  const search = (function () {
    let input, count, list, sorted = null, sortedP = null, token = 0, results = [], total = 0, q0 = "", near = false;
    const forms = new Map();
    const loadSorted = () => (sortedP = sortedP || RM.ready.then(() => RM.fetchGraph("sorted4.bin")).then((r) => r.arrayBuffer()).then((b) => (sorted = new Uint32Array(b))).catch((e) => { sortedP = null; throw e; }));
    function formShard(lc, k) { const key = lc + "-" + k; if (!forms.has(key)) forms.set(key, RM.fetchGraph("forms/" + key + ".json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}))); return forms.get(key); }
    const file = (name) => { if (!forms.has(name)) forms.set(name, RM.fetchGraph("forms/" + name + ".json").then((r) => (r.ok ? r.json() : null)).catch(() => { forms.delete(name); return null; })); return forms.get(name); };
    function lower(q) { let lo = 0, hi = sorted.length; while (lo < hi) { const m = (lo + hi) >> 1; if (K.fold(RM.label(sorted[m])) < q) lo = m + 1; else hi = m; } return lo; }   // first index whose folded label is ≥ q
    // a word you are likely to mean: one with descendants, near the length you typed, of the four languages themselves
    function likely(i, n) { const f = RM.info(i); return Math.log2(1 + f.under) * 1.6 - (f.label.length - n) * 0.7 + (f.lang === (f.four && f.four.name) ? 2 : 0) + (f.four && f.four.lc !== "la" ? 4 : 0) - (/^[-*]|[- ]/.test(f.label) ? 3 : 0) - (/^\p{Lu}/u.test(f.label) && f.lang !== "German" ? 1.5 : 0); }
    const split = new Map(), has = (sets, k, e) => { let s = split.get(k); if (!s) split.set(k, (s = new Set(sets[k].split(" ")))); return s.has(e); }, one = (o, k) => (o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null);   // "constructor" is a word, not a property
    // little words of French and German that English only has as oddities (et "ate", ou a bird); forms/theirs.json has the rest (suis, kam)
    const THEIRS = new Set("et ou un une la le les des du au aux en il elle ils elles je tu qui que ne est sont mais dans sur avec vous nous moi toi es er sie ich du wir ihr ist und oder der das den dem ein eine nicht mit auf für von zu".split(" "));
    const HOME = { der: "de", est: "FR" };   // der is also a clipped French dernier; est is a form of être long before it is the east
    const OWN = new Set("them him her us me his its my your our their whom whose this these those she he they we".split(" "));   // forms that are words in their own right
    // what a shortened form is made of: we're, wasn't, 'tis
    const SHORT = { "won't": "will not", "can't": "can not", "shan't": "shall not", "ain't": "be not", "'tis": "it be", "'twas": "it be", "'twere": "it be", "'twill": "it will", "w/o": "without" }, NTH = "zeroth first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth".split(" "), TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" "), AFTER = { re: "be", ve: "have", ll: "will", d: "would", m: "be", s: "be" };
    function shortened(q) {
      if (SHORT[q]) return SHORT[q].split(" "); let m = /^(\d{1,2}|100|1000)(?:st|nd|rd|th)$/.exec(q); if (m) { const k = +m[1], t = TENS[Math.floor(k / 10) - 2]; return k === 100 ? ["hundredth"] : k === 1000 ? ["thousandth"] : NTH[k] ? [NTH[k]] : k % 10 ? [t + "-" + NTH[k % 10], NTH[k % 10]] : [t.replace(/y$/, "ieth")]; } m = /^(\w+)n't$/.exec(q); if (m) return [({ was: "be", were: "be", is: "be", are: "be", has: "have", had: "have", does: "do", did: "do" })[m[1]] || m[1], "not"];
      m = /^(\w+)'(re|ve|ll|d|m|s)$/.exec(q); return m && (m[2] !== "s" || /^(?:he|she|it|that|there|here|where|what|who|how|let)$/.test(m[1])) ? [m[1], m[1] === "let" ? "us" : AFTER[m[2]]] : [];
    }
    // nothing by that spelling (recieve, definately): the words a slip or two away, those you are likeliest to mean first
    async function slips(q, t) {   // in short stretches, so that typing goes on meanwhile
      const max = q.length >= 7 ? 2 : 1, n = q.length, found = [];
      const d = Array.from({ length: n + 1 }, (_, i) => new Uint8Array(n + max + 2).fill(99)); for (let i = 0; i <= n; i++) d[i][0] = i; for (let j = 0; j < n + max + 2; j++) d[0][j] = j;
      let since = performance.now(); const q0 = q.charCodeAt(0), q1 = q.charCodeAt(1);
      for (let at = 0; at < sorted.length; at++) {
        if (!(at & 2047) && performance.now() - since > 24) { await new Promise((r) => setTimeout(r)); if (t !== token) return []; since = performance.now(); }
        const i = sorted[at], raw = RM.label(i); if (Math.abs(raw.length - n) > max + 1) continue;
        const c0 = raw.charCodeAt(0) | 32, c1 = raw.charCodeAt(1) | 32; if (c0 > 96 && c0 < 123 && c1 > 96 && c1 < 123 && c0 !== q0 && c1 !== q1 && c1 !== q0) continue;   // most need no closer look
        const w = K.fold(raw), m = w.length; if (Math.abs(m - n) > max || !m || w[0] !== q[0] && w[1] !== q[1] && w[1] !== q[0]) continue;
        let ok = true; for (let a = 1; a <= n && ok; a++) { let least = 99; for (let b = 1; b <= m; b++) { let v = Math.min(d[a - 1][b] + 1, d[a][b - 1] + 1, d[a - 1][b - 1] + (q[a - 1] === w[b - 1] ? 0 : 1)); if (a > 1 && b > 1 && q[a - 1] === w[b - 2] && q[a - 2] === w[b - 1]) v = Math.min(v, d[a - 2][b - 2] + 1); d[a][b] = v; if (v < least) least = v; } ok = least <= max; }
        if (ok && d[n][m] <= max) found.push([i, likely(i, n) - 5 * d[n][m] + ([...w].sort().join("") === [...q].sort().join("") ? 3 : 0)]);
      }
      const once = new Set(); return found.sort((a, b) => b[1] - a[1]).map((x) => x[0]).filter((i) => { const k = RM.info(i).lang + RM.label(i); return !once.has(k) && once.add(k); }).slice(0, 8);
    }
    async function find(raw) {
      // "water!", “water”, ﬁsh: the marks round a word and joined letters aren't part of it
      const typed = raw.normalize("NFKC").trim().replace(/^[^\p{L}\p{N}*'-]+|[^\p{L}\p{N}.'-]+$/gu, "");
      const q = K.fold(typed), t = ++token; q0 = raw.trim();
      near = false; if (!q) { results = []; total = 0; draw(); return; }
      try { await loadSorted(); } catch (e) { if (t === token) count.textContent = "Couldn’t load the index"; return; }
      if (t !== token) return;
      const exact = [], pre = [];
      for (let k = lower(q); k < sorted.length; k++) { const f = K.fold(RM.label(sorted[k])); if (!f.startsWith(q)) break; (f === q ? exact : pre).push(sorted[k]); }
      const bare = q.replace(/\./g, "");            // e.g., et al.: the entries have no full stops
      if (bare && bare !== q) for (let k = lower(bare); k < sorted.length && K.fold(RM.label(sorted[k])) === bare; k++) exact.push(sorted[k]);
      const at = (w, ok) => { const a = []; for (let k = lower(w); k < sorted.length && K.fold(RM.label(sorted[k])) === w; k++) if (ok(RM.info(sorted[k]))) a.push(sorted[k]); return a; };
      let elided = "";   // l'amour is amour, m'appelle is appelle, lorsqu'il is lorsque and il
      { const m = !exact.length && /^(l|d|j|m|t|s|n|c|qu|lorsqu|puisqu|quoiqu|jusqu)'(\p{L}{2}.*)$/u.exec(q), fr = (f) => f.four && f.four.lc === "fr"; if (m) { elided = m[2]; for (const w of [m[2], ...(m[1].length > 2 ? [m[1] + "e"] : [])]) for (const i of at(w, fr)) exact.push(i); } }
      // written with a space or a hyphen the entry hasn't (good bye, ice-cream, vis a vis), or a plural inside (mothers-in-law)
      let inner = []; if (!exact.length && /[-\s]/.test(q)) { const ways2 = (w) => ["", "-", " "].map((x) => w.replace(/[-\s]+/g, x)); for (const w of ways2(q)) if (w !== q) for (const i of at(w, (f) => f.four)) if (!exact.includes(i)) exact.push(i); const one1 = q.replace(/^(\p{L}{3,})s(?=[-\s])/u, "$1"); if (!exact.length && one1 !== q) for (const w of ways2(one1)) for (const i of at(w, (f) => f.isWord)) if (!inner.includes(i)) inner.push(i); }
      // we're: we and be
      const parts = exact.length ? [] : shortened(q), within = parts.flatMap((w) => at(w, (f) => f.isWord).sort((a, b) => RM.chief(b) - RM.chief(a) || RM.under(b) - RM.under(a)).slice(0, 1));
      if (!exact.length && !pre.length && !inner.length && !within.length && /[-\s/]/.test(q)) for (const w of q.split(/[-\s/]+/)) if (w) for (const i of at(w, (f) => f.four).sort((a, b) => RM.info(b).isWord - RM.info(a).isWord || RM.chief(b) - RM.chief(a) || RM.under(b) - RM.under(a))) exact.push(i);   // es-tu: es and tu
      const F = window.CartaForms, ways = F.respelled(q);
      for (const [lang, w] of ways) for (const i of at(w, (f) => f.four && f.four.name === lang)) if (!exact.includes(i)) exact.push(i);   // maedchen, uinum
      const rank = new Map(pre.map((i) => [i, likely(i, q.length)])); pre.sort((a, b) => rank.get(b) - rank.get(a));
      const bit = (i) => { const f = RM.info(i).four; return f ? K.LANGS.indexOf(f) : 9; };
      const main = (i) => RM.info(i).isWord && RM.find(RM.label(i)) === i;   // un- "not" before un- "the digit one"
      const bared = (w) => w.replace(/\./g, ""), same = (i) => bared(RM.label(i)) === bared(q0) ? 2 : bared(RM.label(i)).toLowerCase() === bared(q0).toLowerCase() ? 1 : 0; exact.sort((a, b) => same(b) - same(a) || RM.chief(b) - RM.chief(a) || bit(a) - bit(b) || main(b) - main(a) || RM.under(b) - RM.under(a));
      let byForm = [], only = 0, home = "";   // home: the language this spelling is much commoner in than in English
      if (q.length >= 2) { const k = /^[a-z]/.test(q) ? q[0] : "_", spelt = [q, ...ways.filter((x) => x[0] === "Latin").map((x) => x[1])];
        const [fr, de, far, en, sets, ...la] = await Promise.all([formShard("fr", k), formShard("de", k), file("theirs"), file("en"), file("la-sets"), ...spelt.map((w) => (/^[a-z]/.test(w) ? file("la-" + w[0]) : null))]); if (t !== token) return;
        const from = (a, b) => RM.lineage(a).includes(b), first = (a) => a && [...a].sort((x, y) => (from(x, y) ? 1 : from(y, x) ? -1 : 0));   // Fuß before Fuss, which is only another way to write it
        const isEn = (f) => f.isWord, add = (a) => { for (const i of a || []) if (!exact.includes(i) && !byForm.includes(i)) byForm.push(i); };
        home = HOME[typed.toLowerCase()] || one(far, typed.toLowerCase()) || ""; const own = /ß/.test(typed) ? null : one(en, q); if (own) { add(own.filter((i) => i >= 0)); if (own.includes(-1)) only = 1; }   // mice is a form of mouse even where mice has an entry of its own; -1: that entry says no more than whose form it is
        add(inner); if (!byForm.length && !within.length && !exact.some((i) => RM.info(i).isWord) && !exact.some((i) => ways.some(([l, w]) => l === "German" && K.fold(RM.label(i)) === w))) add(F.regular(q).flatMap((w) => at(w, isEn)).sort((a, b) => RM.under(b) - RM.under(a)));   // biggest: big before bigg
        if (elided) add(one(await formShard("fr", /^[a-z]/.test(elided) ? elided[0] : "_"), elided)); if (t !== token) return;
        for (const [l, w] of ways) if (l === "German") add(first(one(de, w))); if (/[äöüß]/i.test(typed)) add(first(one(de, q))); add(first(one(fr, q))); add(first(one(de, q)));   // Füße is German before it is the French fusse
        // a Latin form is a stem and one of the endings its word takes
        if (sets) spelt.forEach((w, n) => { const sh = la[n] || {}; for (let c = w.length; c > 0; c--) { const a = one(sh, w.slice(0, c)); if (a) for (let x = 0; x < a.length; x += 2) if (has(sets, a[x + 1], w.slice(c))) add([a[x]]); } });
      }
      // the older forms and other languages, as spelled or in Latin letters (ὕδωρ, hudor, wed-)
      const old = [], oldPre = [], qx = q.replace(/^\*/, "");
      if (qx.length >= 2) {
        const rows = ((await file("x-all")) || []).includes(F.shardOf(qx)) ? (await file("x-" + F.shardOf(qx))) || [] : []; if (t !== token) return;
        let lo = 0, hi = rows.length; while (lo < hi) { const m = (lo + hi) >> 1; if (rows[m][0] < qx) lo = m + 1; else hi = m; }
        for (; lo < rows.length && rows[lo][0].startsWith(qx); lo++) (rows[lo][0] === qx || rows[lo][0] === qx + "-" ? old : oldPre).push(...rows[lo].slice(1));
        const by = (a, b) => RM.under(b) - RM.under(a); old.sort(by); oldPre.sort(by);
      }
      // one line per English spelling (the card tells its histories apart); other languages' namesakes differ in meaning
      const seen = new Set(), all = [];
      // the word as you spelled it, then the words it is a form of, then its namesakes; a rare namesake of a common word's form (mice "to be distracted", Goes) comes after that word; Füße is a form of Fuß before it is anything spelled fusse
      const marks = /[^\x00-\x7f]/.test(typed), lit = (i) => !marks || RM.label(i).toLowerCase() === typed.toLowerCase(), at0 = only ? -1 : exact.findIndex(lit), lead = at0 >= 0 && RM.info(exact[at0]).isWord && !(typed !== typed.toLowerCase() && RM.label(exact[at0]) === typed) ? exact.findIndex((i) => lit(i) && RM.info(i).isWord && RM.chief(i) && (RM.label(i) === typed || !/^\p{Lu}{2,}$/u.test(RM.label(i)))) : -1, first0 = lead >= 0 ? lead : at0, little = (i) => RM.info(i).isWord && byForm.length && !RM.chief(i) && RM.under(i) < 10 && !OWN.has(q) && byForm.some((j) => RM.info(j).isWord && RM.under(j) * 0.5 > RM.under(i)), theirs = !!home || THEIRS.has(typed.toLowerCase()), first = first0 >= 0 && (little(exact[first0]) || theirs && (RM.info(exact[first0]).isWord || RM.label(exact[first0]).toLowerCase() !== typed.toLowerCase() || (RM.info(exact[first0]).four || {}).lc !== "la")) ? -1 : first0, top = first < 0 ? [] : [exact[first]], rest = exact.filter((i) => !top.includes(i));
      // the word itself in a living language comes before what it could be a form of there (schon before schonen), and Latin forms come last
      const spelledSo = marks ? exact.filter((i) => /[äöüß]/i.test(typed) && (RM.info(i).four || {}).lc === "de" && RM.label(i)[0] === typed[0].normalize("NFD")[0] && !lit(i)) : [];
      const tongue = (i) => (RM.info(i).four || {}).lc, alive = (i) => tongue(i) === "fr" || tongue(i) === "de", itself0 = rest.filter((i) => alive(i) && lit(i)), asTyped = itself0.filter((i) => RM.label(i).toLowerCase() === typed.toLowerCase()), itself = asTyped.slice().sort((a, b) => home.toLowerCase().includes(tongue(b)) - home.toLowerCase().includes(tongue(a))), undotted = itself0.filter((i) => !asTyped.includes(i)), athome = byForm.filter((i) => alive(i) && home.toLowerCase().includes(tongue(i))), ofIt = itself.filter((i) => athome.some((j) => tongue(i) === tongue(j) && home.includes(tongue(i).toUpperCase()))),   // wurde is of werden before it is Würde without its dots
        F1 = (a) => a.map((i) => [i, 1]), F0 = (a) => a.map((i) => [i, 0]);
      for (const [i, form] of [...F0(top), ...F0(within), ...(theirs ? [...F0(itself.filter((i) => !ofIt.includes(i))), ...F1(athome), ...F0(ofIt)] : []), ...(marks && !top.length ? F0(spelledSo) : []), ...F1(byForm.filter((i) => RM.info(i).isWord)), ...F0(itself), ...F1(byForm.filter(alive)), ...F0(undotted), ...F0(rest.filter((i) => !itself.includes(i))), ...F1(byForm.filter((i) => !alive(i) && !RM.info(i).isWord)), ...old.map((i) => [i, 0]), ...pre.map((i) => [i, 0]), ...oldPre.map((i) => [i, 0])]) { const k = RM.info(i).isWord ? "en|" + RM.label(i) : i; if (seen.has(k)) continue; seen.add(k); all.push({ i, form }); }
      // nothing so spelled, or only rare longer words that begin so (wierd: Wierden): the words a slip away come first
      if (!only && q.length >= 4 && (!all.length || !exact.length && !byForm.length && !old.length && pre.length < 12 && pre.every((i) => RM.under(i) < 3))) { const s = await slips(q, t); if (t !== token) return; if (s.length) { near = true; const h = new Set(s); all.splice(0, all.length, ...s.map((i) => ({ i, form: 0 })), ...all.filter((x) => !h.has(x.i))); } else near = !all.length; }
      total = all.length; results = all.slice(0, 200); draw();
    }
    const said = () => total + (total === 1 ? " result" : " results");
    function draw() {
      list.textContent = "";
      count.textContent = !q0 ? "" : near && total ? "Nothing by that spelling. Close to it:" : total ? said() : "Nothing by that spelling";
      for (const r of results.slice(0, 40)) list.append(row(r.i, { go: () => open(r.i), note: r.form ? "“" + q0 + "” is a form of it" : "" }));
    }
    // a result opens on the map; the others stay marked there
    function open(i) { input.blur(); swap(true, () => Carta.open(i, { trace: 1, marks: results.map((r) => r.i).filter((j) => j !== i) })); }
    return {
      mount(p) {
        const scroll = el("div", "scroll"), lab = el("label", "q");
        input = el("input"); input.type = "search"; input.placeholder = "A word, or an older form"; input.setAttribute("aria-label", "Word");
        for (const [k, v] of [["autocapitalize", "none"], ["autocorrect", "off"], ["spellcheck", "false"], ["enterkeyhint", "search"], ["autocomplete", "off"]]) input.setAttribute(k, v);
        lab.append(input); count = el("p", "count sc"); count.setAttribute("role", "status"); list = el("div", "list");
        scroll.append(lab, count, list); p.append(scroll);
        let deb = 0;
        input.addEventListener("input", () => { clearTimeout(deb); deb = setTimeout(() => find(input.value), 90); });
        input.addEventListener("keydown", (e) => { if (e.key !== "Enter") return; e.preventDefault(); clearTimeout(deb); find(input.value).then(() => { if (results[0]) open(results[0].i); }); });
        loadSorted().catch(() => {});
      },
      enter() { if (!input.value) setTimeout(() => input.focus({ preventScroll: true }), 0); },
      again() { input.select(); input.focus({ preventScroll: true }); },
      leave() { input.blur(); },
      strip: () => ({ cap: "Search", body: el("span", null, said() + " for " + q0) }),
    };
  })();

  // ---- Saved: your words and excerpts; Settings at the foot --------------------------------------
  const savedPage = (function () {
    let page, body, last = "";
    const LC = { fr: "French", de: "German" };
    function word(w, l, note, act) {
      const i = RM.findIn(l, w), r = el("div", "sv-row"), go = () => { last = w; swap(true, () => Carta.open(i, { trace: 1 })); };
      if (i >= 0) r.append(row(i, { go, note })); else { const b = el("div", "res"), h = el("span", "res-head"); h.append(el("span", "res-w", w), el("span", "sc", K.langName(l))); b.append(h, el("i", "res-g", note || "")); r.append(b); }
      if (act) r.append(act); return r;
    }
    const list = (cap, rows, none) => { const s = el("section", "sec"); s.append(el("h2", "sc", cap)); if (rows.length) s.append(...rows); else s.append(el("p", "note", none)); return s; };
    function draw() {
      body.textContent = "";
      const mine = [], learning = [], seen = new Set();
      const star = (w, l) => K.star(() => K.saved.has(w, l), () => { K.saved.toggle(w, l); draw(); });
      for (const w of K.saved.en().slice().reverse()) { mine.push(word(w, "English", "", star(w, "English"))); seen.add("English|" + w); }
      for (const m of K.saved.others()) { mine.push(word(m.w, m.l, "", star(m.w, m.l))); seen.add(m.l + "|" + m.w); }
      for (const lc in LC) {
        const st = CartaLearn.loadState(lc); if (!st) continue;
        if (st.undo && Date.now() - st.undo.d < 864e5) learning.push(word(st.undo.k.replace(/#.*$/, ""), LC[lc], "marked as known today", button("btn small", "Undo", () => { CartaLearn.undoKnow(lc, st.undo.k); draw(); })));   // "I know this" by mistake
        const n = (k) => (st.learn[k] && st.learn[k].n) || +st.learn[k] || 0;
        for (const k of Object.keys(st.learn).sort((a, b) => n(b) - n(a))) { const w = k.replace(/#.*$/, ""), key = LC[lc] + "|" + w; if (seen.has(key)) continue; seen.add(key); learning.push(word(w, LC[lc], n(k) >= 3 ? "keeps coming back" : "")); }
      }
      body.append(list("Words you saved", mine, "Tap ☆ on a word’s card to keep it here. Saved English words come up in the quiz."));
      if (learning.length) body.append(list("Words you’re learning", learning));
      body.append(list("Excerpts", K.excerpts.list().map((x) => {
        const r = el("div", "sv-row"), b = button("res", null, () => { if (CartaLearn.queue(x.lc, x.q)) CartaLearn.open(x.lc); }), t = el("span", "ex", "“" + K.clip(x.q.t, 90) + "”"); t.lang = x.lc;
        b.append(t, el("span", "sc", x.q.a || "")); r.append(b, K.star(() => K.excerpts.has(x.q.t), () => { K.excerpts.toggle(x.lc, x.q); draw(); })); return r;
      }), "Tap ☆ on an example on a word’s card to keep it here."), settings());
    }
    // ☞ points at the choice in force (Priestley's own pointing hand)
    function choice(label, opts, curv, set) {
      const r = el("div", "sv-set"); r.setAttribute("role", "radiogroup"); r.setAttribute("aria-label", label);
      r.appendChild(el("span", "sv-set-l", label));
      for (const [v, t] of opts) {
        const b = button("sv-opt"); b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(v === curv));
        if (v === curv) b.appendChild(el("span", "sv-hand", "☞ "));
        b.appendChild(el("i", null, t));
        b.addEventListener("click", () => { set(v); draw(); });
        r.appendChild(b);
      }
      return r;
    }
    function settings() {
      const d = el("details", "sv-settings"); d.open = !!store.get("carta.settingsOpen", false);
      d.addEventListener("toggle", () => store.set("carta.settingsOpen", d.open));
      d.appendChild(el("summary", "sc", "Settings"));
      const box = el("div", "sv-set-box");
      box.appendChild(choice("Slang and new words", [[0, "hidden"], [1, "shown"]], store.get("rootwork.showQuiet", 0), (v) => { store.set("rootwork.showQuiet", v); RM.setOptions({ showQuiet: !!v }); }));
      box.appendChild(choice("Reading speed", [[0, "1×"], [1, "0.8×"], [2, "0.6×"]], store.get("carta.read.rate", 0), (v) => store.set("carta.read.rate", v)));
      const acts = el("div", "sv-set-acts");
      const reset = button("btn", "Reset a level");
      reset.addEventListener("click", () => {
        acts.innerHTML = "";
        for (const lc of ["fr", "de"]) {
          if (!CartaLearn.loadState(lc)) continue;
          const b = button("btn", K.LANGS.find((l) => l.lc === lc).own);
          b.addEventListener("click", () => { CartaLearn.resetLevel(lc); b.textContent = K.LANGS.find((l) => l.lc === lc).own + " · reset"; b.disabled = true; });
          acts.appendChild(b);
        }
        if (!acts.children.length) acts.appendChild(el("i", "sv-set-v", "No level set yet"));
      });
      const upd = button("btn", "Check for updates");
      upd.addEventListener("click", () => {
        if (!window.cartaCheckUpdate || upd.disabled) return;
        upd.disabled = true; upd.textContent = "Checking…";
        window.cartaCheckUpdate().then((r) => { upd.textContent = r === "current" ? "Up to date" : r === "offline" ? "Offline" : "Updating…"; setTimeout(() => { upd.disabled = false; upd.textContent = "Check for updates"; }, 2500); });
      });
      acts.append(reset, upd);
      box.appendChild(acts);
      box.appendChild(syncBox());
      d.appendChild(box);
      return d;
    }
    // Sync: your progress in a private gist on your own GitHub account (sync.js), or one file by hand
    let syncOpen = false, unwatch = null;
    const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; };
    function syncBox() {
      const S = window.CartaSync, wrap = el("div", "sv-sync");
      if (!S) return wrap;
      const line = el("div", "sv-set"), val = el("i", "sv-set-v");
      line.append(el("span", "sv-set-l", "Sync between devices"), val);
      wrap.appendChild(line);
      const say = (st) => { val.textContent = !S.on() ? "off" : st.state === "syncing" ? "syncing…" : st.state === "error" ? st.error : (S.user() ? S.user() + " · " : "") + (st.at ? "synced " + ago(st.at) : "on"); };
      say(S.status());
      if (unwatch) unwatch();
      unwatch = S.watch((st) => { if (val.isConnected) say(st); });
      const acts = el("div", "sv-set-acts");
      if (S.on()) {
        const now = button("btn", "Sync now"); now.addEventListener("click", () => S.sync());
        const off = button("btn", "Turn off"); off.addEventListener("click", () => { S.disconnect(); draw(); });
        acts.append(now, off);
      } else if (!syncOpen) {
        const on = button("btn", "Set up"); on.addEventListener("click", () => { syncOpen = true; draw(); });
        acts.appendChild(on);
      } else {
        const note = el("p", "sv-note");
        note.append("Progress is kept in a private file on your GitHub account. Make a token that can only use gists, paste it here, and do the same on each device. ");
        const a = el("a", null, "Make a token"); a.href = "https://github.com/settings/tokens/new?scopes=gist&description=Carta"; a.target = "_blank"; a.rel = "noopener";
        note.appendChild(a);
        const form = el("form", "sv-token"), inp = el("input");
        inp.type = "password"; inp.placeholder = "Token"; inp.setAttribute("aria-label", "GitHub token"); inp.autocomplete = "off"; inp.spellcheck = false;
        inp.setAttribute("autocapitalize", "none"); inp.setAttribute("autocorrect", "off");
        const go = el("button", "btn", "Connect"); go.type = "submit";
        form.append(inp, go);
        form.addEventListener("submit", (e) => {
          e.preventDefault(); if (go.disabled) return;
          go.disabled = true; go.textContent = "Connecting…";
          S.connect(inp.value).then(() => { syncOpen = false; draw(); }, (err) => { go.disabled = false; go.textContent = "Connect"; val.textContent = (err && err.message) || "Couldn’t connect"; });
        });
        wrap.append(note, form);
      }
      // by hand: the same file, through Files / iCloud Drive
      const exp = button("btn", "Export progress"); exp.addEventListener("click", () => S.exportFile());
      const imp = button("btn", "Import progress"), pick = el("input"); pick.type = "file"; pick.accept = ".json,application/json"; pick.hidden = true;
      imp.addEventListener("click", () => pick.click());
      pick.addEventListener("change", () => {
        const f = pick.files && pick.files[0]; if (!f) return;
        f.text().then((t) => { S.importText(t); imp.textContent = "Imported"; setTimeout(draw, 1200); }).catch((err) => { imp.textContent = (err && err.message) || "Couldn’t read it"; setTimeout(() => { imp.textContent = "Import progress"; }, 2500); });
      });
      acts.append(exp, imp, pick);
      wrap.appendChild(acts);
      return wrap;
    }
    return {
      mount(p) { page = p; body = el("div", "scroll sv"); page.append(body);
        // another device's words arrived while this page is open (not while a token is being typed)
        window.addEventListener("carta-sync", () => { if (!page.hidden && !syncOpen) draw(); }); },
      enter() { draw(); }, again() { draw(); }, back() { draw(); },
      strip: () => ({ cap: "Saved", body: el("span", null, last) }),
    };
  })();

  // ---- Explore's own controls: the languages along the top; the compass rose opens the key ----------
  const explore = (function () {
    let line, rose, key = null, hidden = store.get("carta.langs", 0);
    function apply() { RM.setHidden(hidden); [...line.children].forEach((b, k) => b.setAttribute("aria-pressed", String(!(hidden & K.LANGS[k].bit)))); }
    function legend(k, name) { const r = el("div", "leg"), m = el("i", "mk mk" + k); if (k === 4) m.style.background = "#dc8b78"; r.append(m, el("span", null, name)); return r; }
    function buildKey() {
      key = el("section", "key"); key.hidden = true; key.setAttribute("aria-label", "How to read the map");
      const p = (t) => key.append(el("p", null, t)), cap = (t) => key.append(el("h2", "sc", t));
      const head = el("header", "phead"); head.append(el("h1", "sc", "How to read the map")); key.append(head, button("close", "×", () => { key.hidden = true; }, "Close"));
      p("Every mark is a word or an older form of one. A family’s oldest known form sits at its centre; its words of today stand on the rim, so distance from the centre is time.");
      p("From afar a family goes by a word you know, with its oldest form beneath: water, from wed-. Families that stand close share words, or mean something alike.");
      cap("The marks");
      const g = el("div", "legs"); K.LANGS.forEach((l, k) => g.append(legend(k, l.own))); g.append(legend(4, "an older form, or another language")); key.append(g);
      p("The bigger the mark, the more words of the languages shown come from it.");
      cap("The lines");
      p("A solid line: inherited, or built from. A dashed line: borrowed from another language.");
      cap("The washes"); p("Colour is the branch a word came through, so an English word from Latin wears Latin’s colour.");
      const f = el("div", "legs"); RM.families().forEach((x) => { const r = el("div", "leg"), d = el("i", "mk mk4"); d.style.background = x.color; r.append(d, el("span", null, x.name)); f.append(r); }); key.append(f);
      cap("Getting around"); p("Tap to go in: a group of languages, a family, a word. Tap empty paper to let go of a word. Derived words such as “hospitalize” appear once you stand on their base word. Tap a language along the top to hide it; nothing moves. ⤢ steps out again: family, group, whole chart.");
      app.append(key);
      document.addEventListener("pointerdown", (e) => { if (!key.hidden && !e.target.closest(".key, .rose")) key.hidden = true; });
    }
    return {
      build() {
        line = document.getElementById("langs");
        for (const l of K.LANGS) line.append(button("lang sc", l.own, () => { hidden ^= l.bit; if (hidden === 15) hidden ^= l.bit; store.set("carta.langs", hidden); apply(); }));   // never all four
        rose = document.getElementById("rose");
        rose.addEventListener("click", () => { if (!key) buildKey(); key.hidden = !key.hidden; });
        RM.ready.then(apply);
      },
      show(v) { if (!v && key) key.hidden = true; },
    };
  })();

  function define(n, m) { mods[n] = m; }
  define("Search", search); define("Saved", savedPage);
  window.CartaDiv = { define, header, go, swap, floor, placeMap, cur: () => cur, swapped: () => swapped };

  // ---- the browser's own Back (a phone's edge swipe): one step back inside Carta, and out of it only from the whole map.
  // Each step in leaves an entry in the browser's history; none holds anything, Back asks what there is to step out of.
  (function () {
    let n = (window.history.state && window.history.state.carta) || 0;
    const card = () => Carta.sheet() === "half" || Carta.sheet() === "full", zoomed = () => cur === "Explore" && Carta.at() < 0 && RM.level() > 0;
    const inside = () => (mods[cur] && mods[cur].deep && mods[cur].deep() ? 1 : 0);
    const depth = () => (cur === "Explore" ? (Carta.at() >= 0 ? 2 : 0) + (Carta.canBack() && Carta.at() >= 0 ? 1 : 0) + (zoomed() ? 1 : 0) : 1 + inside() + (swapped ? 1 : 0)) + (cur === "Explore" || swapped ? (card() ? 1 : 0) : 0);
    let was = "", busy = false;
    const spot = () => [cur, swapped, inside(), Carta.at(), card(), zoomed()].join();
    function mark() { if (!started) return; const s = spot(); if (s === was) return; was = s; if (!busy && depth() > 0) { n++; window.history.pushState({ carta: n }, ""); } }
    function step() {
      const menuEl = document.getElementById("menu"), legend = document.querySelector(".key:not([hidden])");
      if (legend) legend.hidden = true;
      else if (menuEl && !menuEl.hidden) menuEl.hidden = true;
      else if ((cur === "Explore" || swapped) && card()) Carta.setSheet("callout");
      else if (swapped) swap(false);
      else if (cur !== "Explore") { if (inside()) mods[cur].again(); else go("Explore"); }
      else if (Carta.at() >= 0) { if (Carta.canBack()) Carta.back(); else Carta.leave(); }
      else Carta.home();
    }
    window.addEventListener("popstate", (e) => {
      const to = (e.state && e.state.carta) || 0, fwd = to > n; n = to; if (fwd) return;
      if (!depth()) { window.history.back(); return; }
      busy = true; step(); setTimeout(() => { was = spot(); busy = false; }, 900);
    });
    document.addEventListener("click", () => { busy = false; setTimeout(mark, 80); setTimeout(mark, 1000); });
    let soon = 0; const later = () => { clearTimeout(soon); soon = setTimeout(mark, 350); };   // a pinch, a wheel or a key goes somewhere too
    for (const t of ["touchend", "wheel", "keyup"]) document.addEventListener(t, later, { passive: true, capture: true });
  })();

  // learn.js registers next; then open where you were
  document.addEventListener("DOMContentLoaded", () => {
    build(); started = true; render();
    const last = (store.get("carta.div", {}) || {}).cur;
    RM.ready.then(() => { Carta.reframe(); if (/word=/.test(location.hash)) return; RM.overview(0); if (NAMES.includes(last) && last !== "Explore" && cur === "Explore") go(last); });
  });
})();
