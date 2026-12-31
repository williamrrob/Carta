// What every part of Carta shares: small DOM helpers, this device's storage, the dictionary's
// files, the four languages, bookmarks, and speech. Loaded first.
(function () {
  "use strict";
  const V = window.CARTA_V || {};        // data versions, stamped into index.html by scripts/stamp.js

  // ---- elements ----
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const button = (cls, txt, fn, label) => { const b = el("button", cls, txt); b.type = "button"; if (fn) b.addEventListener("click", fn); if (label) b.setAttribute("aria-label", label); return b; };
  const text = (t) => document.createTextNode(t);
  const clip = (s, n) => (s.length > n ? s.slice(0, n - 2).trimEnd() + "…" : s);

  // ---- this device's storage (key names are older than the app's name: saved progress lives under them) ----
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },   // false: this device has no room left
  };
  // a cache that lets go of what was used longest ago, so an afternoon of words doesn't fill the phone's memory
  const keep = (map, k, n, gone) => { const v = map.get(k); if (v !== undefined) { map.delete(k); map.set(k, v); } while (map.size > n) { const old = map.keys().next().value; map.delete(old); if (gone) gone(old); } return v; };

  // ---- the four languages ----
  const LANGS = [
    { name: "English", own: "English", lc: "en", bit: 1, bcp: "en-US" },
    { name: "French", own: "Français", lc: "fr", bit: 2, bcp: "fr-FR" },
    { name: "German", own: "Deutsch", lc: "de", bit: 4, bcp: "de-DE" },
    { name: "Latin", own: "Latina", lc: "la", bit: 8 },
  ];
  const langOf = (name) => LANGS.find((l) => l.name === name) || (/(^|\s)Latin$/.test(name) ? LANGS[3] : null);
  // a language's name as Carta letters it everywhere: the four in their own tongue, the rest in English
  const langName = (name) => { const l = LANGS.find((x) => x.name === name); return l ? l.own : name; };
  // spelling without accents or case, for search; forms.js, shared with the scripts that build the index
  const fold = window.CartaForms.fold;

  // ---- the English dictionary's files: words/<xx>.json and usage/<xx>.json, by first two letters ----
  const shards = new Map();
  function shard(dir, w) {
    const k = String(w).slice(0, 2).toLowerCase(), key = dir + "/" + k;
    if (!/^[a-z]{2}$/.test(k)) return Promise.resolve({});
    if (!shards.has(key)) shards.set(key, fetch(key + ".json?v=" + V.words).then((r) => (r.ok ? r.json() : {})).catch(() => { shards.delete(key); return {}; }));
    return keep(shards, key, 40);
  }
  const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null);
  // names are filed in lower case there (america)
  const word = (w) => shard("words", w).then((s) => own(s, w) || own(s, w.toLowerCase()));
  const usage = (w) => shard("usage", w).then((s) => own(s, w) || (/^\p{Lu}[\p{Lu}\d]+$/u.test(w) ? null : own(s, w.toLowerCase())));   // the counts ignore capitals: the nato of 1550 is not NATO

  // ---- bookmarks: English words share the quiz's list; other points are kept by spelling and
  // language, so a rebuilt map still finds them ----
  const touch = () => { if (window.CartaSync) window.CartaSync.touch(); };
  const saved = {
    en: () => store.get("rootwork.saved", []),
    others: () => store.get("carta.marks", []),
    at: (w) => { const a = saved.en(), k = a.indexOf(w); return k >= 0 ? k : a.indexOf(w.toLowerCase()); },   // America was once saved as "america"
    has: (w, l) => (l === "English" ? saved.at(w) >= 0 : saved.others().some((m) => m.w === w && m.l === l)),
    toggle(w, l) {
      const en = l === "English", a = en ? saved.en() : saved.others(), k = en ? saved.at(w) : a.findIndex((m) => m.w === w && m.l === l);
      if (k >= 0) a.splice(k, 1); else if (en) a.push(w); else a.unshift({ w, l, d: Date.now() });
      if (!store.set(en ? "rootwork.saved" : "carta.marks", a)) return null; touch(); return k < 0;
    },
  };
  const excerpts = {
    list: () => store.get("carta.excerpts", []),
    has: (t) => excerpts.list().some((x) => x.q.t === t),
    toggle(lc, q) {
      const a = excerpts.list(), k = a.findIndex((x) => x.q.t === q.t);
      if (k >= 0) a.splice(k, 1); else { const c = Object.assign({}, q); delete c.dr; delete c.tp; a.unshift({ lc, q: c }); }   // whole, with its translation and phrases
      if (!store.set("carta.excerpts", a)) return null; touch(); return k < 0;
    },
  };
  // the one save control: a star that fills. on(): is it saved; flip(): toggle, returns the new state (or a promise of it)
  function star(on, flip) {
    const b = button("star"), show = (v) => { b.textContent = v ? "★" : "☆"; b.setAttribute("aria-pressed", String(!!v)); b.setAttribute("aria-label", v ? "Saved. Tap to remove" : "Save"); };
    show(on());
    b.addEventListener("click", (e) => { e.stopPropagation(); Promise.resolve(flip()).then((v) => { show(v == null ? on() : v); if (v === null) { b.setAttribute("aria-label", b.title = "Couldn’t save: this device is out of storage"); if (!(b.nextSibling && b.nextSibling.className === "note nospace")) { const n = el("span", "note nospace", "No room left on this device"); b.after(n); setTimeout(() => n.remove(), 6000); } } }); });
    return b;
  }
  const starWord = (w, l) => star(() => saved.has(w, l), () => saved.toggle(w, l));

  // ---- speech: the device's own voices, touched only inside a tap (iOS: waking the speech
  // engine pauses the music you're playing) ----
  const SP = window.speechSynthesis || null;
  function voiceFor(lc) {
    if (!SP) return null;
    const L = LANGS.find((x) => x.lc === lc), vs = SP.getVoices().filter((v) => v.lang && v.lang.replace("_", "-").toLowerCase().startsWith(lc));
    if (!vs.length) return null;
    // the Mac lists novelty and synthesizer voices under every language (Eddy, Bells, Zarvox…): they
    // come last; the language's own named voices and the system default come first
    const NOVEL = /^(Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley|Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Junior|Kathy|Ralph)\b/i;
    const OWN = { de: /^(Anna|Petra|Markus|Viktor|Yannick|Helena|Martin)\b/i, fr: /^(Thomas|Am[ée]lie|Audrey|Aur[ée]lie|Marie|Jacques|Daniel)\b/i, en: /^(Samantha|Alex|Ava)\b/i };
    const best = (v) => (NOVEL.test(v.name) ? -8 : 0) + (v.lang.replace("_", "-") === L.bcp ? 4 : 0) + (/premium|enhanced|natural|neural|siri/i.test(v.name) ? 2 : 0) + (OWN[lc].test(v.name) ? 2 : 0) + (v.default ? 1 : 0) + (v.localService ? 1 : 0);
    return vs.sort((a, b) => best(b) - best(a))[0];
  }
  let held = null;                        // held, or Safari collects the utterance before it sounds
  function sayWord(t, lc, rate) {
    if (!SP || !t) return;
    const v = voiceFor(lc), u = new SpeechSynthesisUtterance(t);
    u.lang = v ? v.lang : LANGS.find((x) => x.lc === lc).bcp; if (v) u.voice = v;
    u.rate = rate || 0.8; held = u;
    u.onend = u.onerror = () => { if (held === u) held = null; };
    const go = () => { if (held === u) { if (SP.paused) SP.resume(); SP.speak(u); } };
    if (SP.speaking || SP.pending) { SP.cancel(); setTimeout(go, 120); } else go();   // Safari swallows a speak() straight after cancel()
  }

  window.Kit = { V, el, button, text, clip, store, keep, LANGS, langOf, langName, fold, word, usage, saved, excerpts, star, starWord, touch, SP, voiceFor, sayWord };
})();
