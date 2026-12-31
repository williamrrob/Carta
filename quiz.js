// The quiz: one page for every language. A word (in the sentence where you met it, when there is one)
// and four meanings. Learn opens it; French and German questions come from the words you're learning
// (learn.js), English ones from your saved words and a pool of half-forgotten words (below).
//
// CartaQuiz.run(host, {cap, items, choices(item), answer(item, right), close(), onWord(item)})
//   missed: what to say of a wrong answer (by default that the word comes back sooner)
//   items: [{ word, lc, ctx?: {t, s, a}, i? }]; choices → [[meaning, isRight] × 4]
(function () {
  "use strict";
  const K = window.Kit, { el, button, text } = K;

  // where a word stands in a sentence, not inside another (an in dans)
  function whole(t, w) { const L = /[\p{L}\p{M}]/u; for (let k = t.indexOf(w); k >= 0; k = t.indexOf(w, k + 1)) if (!(k && L.test(t[k - 1])) && !L.test(t[k + w.length] || "")) return k; return t.indexOf(w); }
  function run(host, q) {
    let at = 0, right = 0;
    const page = (cap) => {
      host.textContent = ""; host.scrollTop = 0;
      const box = el("div", "block quiz"), h = el("header", "phead"); h.append(el("h1", "sc", cap), button("close", "×", q.close, "Close the quiz")); box.append(h); host.append(box); return box;
    };
    function ask() {
      const it = q.items[at], box = page(q.cap + " · " + (at + 1) + " of " + q.items.length), head = el("div", "qw", it.word), opts = el("div", "opts");
      head.lang = it.lc; box.append(head);
      if (it.ctx && it.ctx.t) {
        const p = el("p", "qctx"), t = it.ctx.t, s = whole(t, it.ctx.s); p.lang = it.lc;
        if (s >= 0) p.append(text(t.slice(0, s)), el("b", null, it.ctx.s), text(t.slice(s + it.ctx.s.length))); else p.textContent = t;
        if (it.ctx.a) p.append(el("span", "sc by", it.ctx.a));
        box.append(p);
      }
      const cs = q.choices(it), foot = el("div", "foot");
      cs.forEach(([g, ok]) => {
        const b = button("opt", g, () => {
          if (opts.dataset.done) return; opts.dataset.done = 1; if (ok) right++;
          q.answer(it, ok);
          [...opts.children].forEach((o, k) => { if (cs[k][1]) o.classList.add("right"); else if (o === b) o.classList.add("wrong"); else o.classList.add("rest"); });
          const say = el("p", "note", ok ? "Right." : q.missed ? "Not this time. " + q.missed : "Not this time: it comes back sooner."); say.setAttribute("role", "status");
          const next = button("btn go", at + 1 < q.items.length ? "Next" : "Done", () => { if (++at < q.items.length) ask(); else done(); });
          foot.append(button("btn", "On the map", () => q.onWord(it))); if (it.lc === "en") foot.append(K.starWord(it.word, "English")); foot.append(next); box.append(say, foot); next.focus({ preventScroll: true });
        });
        opts.append(b);
      });
      box.append(opts);
    }
    function done() {
      const box = page(q.cap), foot = el("div", "foot");
      box.append(el("div", "qw", right + " of " + q.items.length), el("p", "note", right === q.items.length ? "All of them." : q.missed || "The ones you missed come back sooner."));
      foot.append(button("btn go", "Done", q.close)); box.append(foot);
    }
    ask();
  }
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // ---- English questions ----------------------------------------------------------------------------
  const DAY = 864e5, SESSION = 10;
  // spaced repetition for the words you saved (SM-2): right → 1 day, 6 days, then growing; wrong → tomorrow
  function answered(w, ok) {
    const sr = K.store.get("rootwork.sr", {}), s = sr[w] || { ef: 2.5, interval: 0, reps: 0 }, q = ok ? 4 : 1;
    if (ok) { s.interval = !s.reps ? 1 : s.reps === 1 ? 6 : Math.round(s.interval * s.ef); s.reps++; } else { s.reps = 0; s.interval = 1; }
    s.ef = Math.max(1.3, s.ef + 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)); s.due = Date.now() + s.interval * DAY;
    sr[w] = s; K.store.set("rootwork.sr", sr); K.touch();
  }
  // a meaning that makes a fair question: a real definition, short enough to read at a glance, that
  // neither points at another word nor gives the answer away
  const short = (g) => { const s = String(g).split(/;| — /)[0].trim().replace(/\.$/, ""); return s.charAt(0).toUpperCase() + s.slice(1); };
  const names = (g, w) => { g = g.toLowerCase(); w = w.toLowerCase(); return g.includes(w) || (w.length >= 7 && g.includes(w.slice(0, -2))); };
  const POINTS = /^(a |an |the )?((alternative|alt\.?|variant|obsolete|archaic|dated|non-?standard|standard|common|eye|rare|informal|formal|colloquial|chiefly [a-z]+|british|american|canadian|australian|scottish|irish|dialectal) )?([a-z-]+ )?(form|plural|past|variant|alternative|synonym|misspelling|archaic|abbreviation|initialism|acronym|contraction|spelling|spellings|pronunciation) of\b/i;
  const FORM = /^(\([^)]*\)\s*)?(simple past|past tense|past participle|present participle|present tense|gerund|third[- ]person|first[- ]person|second[- ]person|comparative|superlative|inflection|used other than)\b/i;   // "simple past of say"
  const BACK = /\b(in|of|with|like|on|for|to) (this|that|the (same|aforementioned|above)) (style|kind|sense|manner|fashion|way|sort|type|form|context|regard)\b|\b(of|in|from|with) (this|that) [a-z]+$/i;
  const PROPER = /^(a |an |the )?((male |female |unisex )?given name|surname|patronymic|nickname|genus of|largest city|chief town|((state |provincial )?capital (city )?of))\b|^(a |an |the )(city|town|township|village|hamlet|borough|suburb|port|seaport|commune|municipality|canton|oblast|krai|province|prefecture|governorate|county|island|isle|archipelago|peninsula|river|lake|mountain|volcano|gulf|bay|strait|cape)\b[^.]*\b(in|of|on|near|located|situated)\b|\b(ethnic group|indigenous (people|peoples|group))\b|\bdialects? of\b/i;
  const fair = (g, w) => { const s = short(g || ""); return s.length >= 8 && s.length <= 140 && !POINTS.test(s) && !FORM.test(s) && !BACK.test(s) && !PROPER.test(s) && !names(s, w); };
  function meaning(rec, w) {
    if (!rec || !rec.d || /^(an? )?(acronym|initialism|abbreviation)( for| of)\b/i.test(rec.e || "") || (rec.rel && /\bof$/.test(rec.rel.t || ""))) return null;
    const ok = rec.d.filter((s) => fair(s.g, w) && !/^(bio|al)?chem/i.test(s.dom || "")); return ok.length ? short(ok[Math.floor(Math.random() * ok.length)].g) : null;
  }
  const LITTLE = new Set("that this with from into onto upon also such than then they them have being been their your especially particular particularly used uses usually often".split(" "));
  const big = (g) => (g.toLowerCase().match(/[a-z]{4,}/g) || []).filter((w) => !LITTLE.has(w));
  const near = (a, b) => { const s = new Set(big(b)); return big(a).some((w) => s.has(w)); };   // two meanings that share a word read as one

  let pool = null;   // [[word, era]…], vetted offline (scripts/build-quiz-pool.js)
  const loadPool = () => (pool = pool || fetch("quiz-pool.json?v=" + K.V.words).then((r) => r.json()).catch(() => { pool = null; return []; }));
  async function english() {
    const all = await loadPool(), saved = K.saved.en(), sr = K.store.get("rootwork.sr", {}), seen = new Set(K.store.get("rootwork.seen", []));
    const items = [], add = async (w) => { const rec = await K.word(w), g = meaning(rec, w); if (g) items.push({ word: w, lc: "en", g, rec }); };
    // the words you saved that are due, longest overdue first; then half-forgotten ones, shorter and older likelier
    for (const w of saved.filter((w) => !sr[w] || sr[w].due <= Date.now()).sort((a, b) => ((sr[a] || {}).due || 0) - ((sr[b] || {}).due || 0))) { if (items.length >= SESSION - 3) break; await add(w); }
    const mine = new Set(saved), draw = all.filter(([w]) => !mine.has(w) && !seen.has(w)).map(([w, era]) => [w, Math.random() ** (1 / ((21 - era) * Math.max(1, 12 - w.length)))]).sort((a, b) => b[1] - a[1]);
    const fresh = [];
    for (const [w] of draw) { if (items.length >= SESSION) break; const n = items.length; await add(w); if (items.length > n) fresh.push(w); }
    K.store.set("rootwork.seen", K.store.get("rootwork.seen", []).concat(fresh).slice(-400));
    // wrong meanings: from the word's neighbours in the dictionary, then from other words of the pool; never a synonym's
    const spare = []; for (const [w] of shuffle(all).slice(0, 60)) { const g = meaning(await K.word(w), w); if (g) spare.push([w, g]); }
    for (const it of items) {
      const bad = [], no = new Set([it.word].concat(it.rec.s || [])), take = (w, g) => { if (bad.length < 3 && !no.has(w) && g && !names(g, it.word) && !near(g, it.g) && !bad.some((b) => near(b, g))) bad.push(g); };
      for (const w of shuffle(it.rec.r || []).slice(0, 10)) { if (bad.length >= 3) break; take(w, meaning(await K.word(w), w)); }
      for (const [w, g] of shuffle(spare)) take(w, g);
      it.opts = shuffle([[it.g, true]].concat(bad.map((g) => [g, false])));
    }
    return shuffle(items.filter((it) => it.opts.length === 4));
  }

  window.CartaQuiz = { run, english, answered, shuffle, near, fair };
})();
