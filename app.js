// Explore: the map and the word you are standing on.
//
// You are always at one place: a point on the map, or nowhere (the whole chart). open(i) takes you
// there: the map travels, then the callout appears, pinned to the dot; its Open button, or pinching in
// on the dot, raises the word's card. Back, Forward and Step out walk the places you have been.
// The map is graph.js, the callout's and card's contents are card.js, the pages over the map are
// divisions.js and learn.js.
(function () {
  "use strict";
  const K = window.Kit, { el, button } = K, RM = window.RootMap, Card = window.CartaCard;
  const $ = (id) => document.getElementById(id);
  const app = document.querySelector(".app"), calloutEl = $("callout"), sheetEl = $("sheet"), cardEl = $("card"), grip = $("grip"), capEl = $("traceCap");
  const leader = $("leader"), leadLine = leader.querySelector("line"), leadDot = leader.querySelector("circle");
  const wide = () => window.matchMedia("(min-width: 900px), (min-width: 640px) and (max-height: 500px)").matches;       // card and callout stand in a column at the left
  const TOP = 72;                                    // the language line, kept clear when framing

  let at = -1;                    // where you are: a point, or -1 for the whole chart
  let sheet = "none";             // none · callout · half · full
  let token = 0;                  // a newer place supersedes one still loading
  let capRoom = false;            // a caption stands under the language line
  let cardFor = -1;               // the point the card is filled for
  const listeners = new Set();
  const changed = () => listeners.forEach((f) => f());

  // ---- the callout and the card -----------------------------------------------------------
  const appH = () => app.getBoundingClientRect().height || window.innerHeight;
  const floor = () => (window.CartaDiv ? window.CartaDiv.floor() : 0);
  function sheetH(s) { const room = appH() - floor(); return Math.round(s === "half" ? room * 0.56 : room - 16); }
  function setSheet(s) {
    if (at < 0) s = "none";
    if (wide() && s === "half") s = "full";
    sheet = s; app.dataset.sheet = s;
    calloutEl.hidden = s !== "callout";
    sheetEl.hidden = !(s === "half" || s === "full");
    if (!sheetEl.hidden) { sheetEl.style.height = wide() ? "" : sheetH(s) + "px"; fillCard(); }
    frame(); lead(); changed();
  }
  // the part of the map left free by whatever stands at the bottom
  function frame() {
    let b = floor();
    if (!wide()) { if (sheet === "callout") b += calloutEl.offsetHeight + 24; else if (sheet === "half") b += sheetH("half"); }
    RM.setInsets({ top: TOP + (capRoom && (!wide() || appH() <= 500) ? 84 : 0), bottom: b, left: wide() && sheet !== "none" ? Math.round((sheet === "callout" ? calloutEl : sheetEl).getBoundingClientRect().right) : 0 });
  }
  async function fillCard() {
    if (cardFor === at) return; cardFor = at;
    const i = at; cardEl.textContent = ""; sheetEl.scrollTop = 0;
    const c = await Card.build(i, open, { fork });
    if (cardFor === i && at === i) { cardEl.textContent = ""; cardEl.append(c); }
  }
  // the thin line from the dot to its callout
  function lead() {
    const p = sheet === "callout" && !stepped ? RM.screenOf(at) : null; let ok = false;
    if (p) {
      const r = calloutEl.getBoundingClientRect(), side = p[0] > r.right + 8 && p[1] > r.top;
      const x = side ? r.right : Math.max(r.left + 24, Math.min(r.right - 24, p[0])), y = side ? Math.max(r.top + 20, Math.min(r.bottom - 20, p[1])) : r.top;
      ok = p[1] > TOP - 10 && p[0] > 0 && p[0] < window.innerWidth && (side || p[1] < r.top - 14) && Math.abs(p[0] - x) < window.innerWidth * 0.25;   // a line across the whole map says less than the ring round the word
      leadLine.setAttribute("x1", side ? p[0] - 10 : p[0]); leadLine.setAttribute("y1", side ? p[1] : p[1] + 10); leadLine.setAttribute("x2", x); leadLine.setAttribute("y2", y);
      leadDot.setAttribute("cx", x); leadDot.setAttribute("cy", y);
    }
    leader.style.display = ok ? "" : "none";
  }

  // ---- going somewhere ----------------------------------------------------------------------
  const past = []; let here = -1;                    // places visited, and which of them you are at
  // o.trace: arrive by following the line of descent; o.keep: leave history alone; o.sheet: what to show;
  // o.marks: other points to keep marked; o.still: the camera is someone else's business
  async function open(i, o) {
    if (i == null || i < 0) return;
    o = o && !(o instanceof Event) ? o : {};
    const my = ++token, first = at < 0; stepped = 0; pinch0 = 0; caption(null);
    if (!o.keep) {
      past.length = Math.min(past.length, here + 1);
      if (past[past.length - 1] !== i) past.push(i);
      if (past.length > 60) past.shift();
      here = past.length - 1;
    }
    at = i; cardFor = -1;
    RM.setTrail(past.slice(0, here + 1).slice(-12));
    const box = await Card.callout(i, acts);
    if (my !== token) return;
    calloutEl.textContent = ""; calloutEl.append(box);
    const lit = o.marks || null;
    if (o.trace && RM.traceLength(i) > 2) {
      capRoom = true; setSheet("none");
      await RM.trace(i, { step: Math.max(1000, Math.min(1500, 9000 / RM.traceLength(i))), onStep: (s) => { if (my === token) caption(s); } });
      if (my !== token) return;
      setSheet("callout");
    } else {
      setSheet(o.sheet || (sheet === "half" || sheet === "full" ? sheet : "callout"));
      if (!o.still) RM.focus(i, { fly: true, dur: first ? 900 : 700 });
    }
    if (lit) RM.setMarks(lit);
  }
  const word = (w, o) => open(RM.find(w), o);
  function acts(d) {
    const a = [button("btn go", "Open", () => setSheet("half"))];
    if (d.dbl && d.dbl.length) a.push(button("btn", d.dbl.length === 1 ? "1 doublet" : d.dbl.length + " doublets", () => fork(at, d.dbl)));
    return a;
  }
  function home() { token++; at = -1; here = past.length; stepped = 0; caption(null); setSheet("none"); RM.setTrail(null); return RM.overview(); }
  // leave the word but stay where you are on the map
  function leave() { if (at < 0) return; token++; at = -1; here = past.length; stepped = 0; caption(null); setSheet("none"); RM.setTrail(null); RM.setMarks(null); RM.clearFocus(); }
  const canBack = () => here > 0 && past.length > 0, canFwd = () => here < past.length - 1;
  function back() { if (canBack()) { here = Math.min(here, past.length) - 1; open(past[here], { keep: 1 }); } }
  const canOut = () => at >= 0 || RM.level() > 0 || !RM.whole(); let wasOut = false;   // at the whole chart there is nowhere further out
  function fwd() { if (canFwd()) { here++; open(past[here], { keep: 1 }); } }
  // step out: the word → its family → its group of languages → the whole chart
  let stepped = 0;
  function out() {
    if (at < 0) return RM.level() > 1 ? RM.frameRegion(-1) : home();
    if (sheet !== "none") setSheet("callout");
    const to = RM.wider(at); if (!to) return home();   // always further out than you are now
    stepped++; return to === 1 ? RM.frameFamily(at) : RM.frameRegion(at);
  }

  // where two words part: both lines from the split, in full strength
  function fork(i, pairs) {
    const segs = [], pts = [i];
    const walk = (x, stop) => { for (let n = 0; x >= 0 && x !== stop && n < 14; n++) { const p = RM.info(x).parent; if (p < 0) break; segs.push([x, p]); pts.push(p); x = p; } };
    for (const [w, split] of pairs) { const j = RM.find(w); if (j < 0) continue; pts.push(j); const s = split == null ? -1 : split; walk(j, s); walk(i, s); }
    capRoom = true; setSheet("callout"); RM.focus(i, { fly: false }); RM.setExtra(segs); RM.fit(pts, 800);
    const [w, split] = pairs[0];
    if (split == null || split < 0) return hush(); say("", RM.label(i) + " and " + w + " parted at " + RM.info(split).lang + " " + RM.label(split), 6000);
  }

  // ---- the caption under the language line (a trace's steps, a fork) -------------------------
  let capT = 0, capN = 0;
  const room = (on) => { if (capRoom !== on) { capRoom = on; frame(); } };   // the map makes room for the caption on a phone
  const hush = () => { capEl.classList.remove("on"); room(false); };
  function say(small, line, ms) {
    clearTimeout(capT); capN++;
    capEl.textContent = ""; if (small) capEl.append(el("span", "sc", small)); capEl.append(el("span", null, line)); capEl.classList.add("on");
    capT = setTimeout(hush, ms);
  }
  async function caption(s) {
    const my = ++capN;
    if (!s) { clearTimeout(capT); capT = setTimeout(hush, 1200); return; }
    const c = await Card.caption(s.i, s.parent);
    if (my === capN) say([c.when, s.k + " of " + s.n, s.k === 1 && "tap to skip"].filter(Boolean).join(" · "), c.line, 5000);
  }

  // ---- the map under your hand ------------------------------------------------------------------
  let moveT = 0, pinch0 = 0;
  function onInteract(on) {                          // while the map moves, everything over it steps aside
    clearTimeout(moveT);
    if (on) { app.classList.add("exploring"); menu(false); if (!pinch0) pinch0 = RM.scale(); }
    else moveT = setTimeout(() => app.classList.remove("exploring"), 500);
  }
  function onDraw() {
    lead(); if (canOut() !== wasOut) { wasOut = !wasOut; changed(); }
    // zooming is reading: pinch in on your dot and the card opens (only by your own hand, never a flight)
    if (pinch0 && sheet === "callout" && !RM.moving()) {
      const s = RM.scale(), p = RM.screenOf(at), near = p && p[0] > 0 && p[0] < window.innerWidth && p[1] > 0 && p[1] < appH();
      if (s > pinch0 * 1.9 && near && s > 12) { pinch0 = 0; setSheet("half"); }
    }
  }
  // graph.js says what is under your finger at this distance: a group of languages, a family, a word, or nothing
  function onTap(hit) {
    if (!hit) return sheet === "callout" ? leave() : undefined;
    if (hit.word == null) { leave(); return hit.region ? RM.frameRegion(hit.region) : RM.frameFamily(hit.family); }
    if (hit.word === at && sheet === "callout") return setSheet("half");
    open(hit.word, { sheet: "callout" });
  }

  // ---- the card's edge: tap the grip for half ↔ full, drag it, or pull the card down ----------------
  const SNAP = () => [["callout", 0], ["half", sheetH("half")], ["full", sheetH("full")]];
  function settle(h) { const s = SNAP().sort((a, b) => Math.abs(a[1] - h) - Math.abs(b[1] - h))[0][0]; sheetEl.classList.remove("drag"); setSheet(s); }
  { let y0 = null, h0 = 0, moved = false;
    grip.addEventListener("pointerdown", (e) => { y0 = e.clientY; h0 = sheetEl.offsetHeight; moved = false; grip.setPointerCapture(e.pointerId); sheetEl.classList.add("drag"); });
    grip.addEventListener("pointermove", (e) => { if (y0 == null) return; const dy = e.clientY - y0; if (Math.abs(dy) > 4) moved = true; if (moved && !wide()) sheetEl.style.height = Math.max(60, Math.min(sheetH("full"), h0 - dy)) + "px"; });
    const end = () => { if (y0 == null) return; y0 = null; if (moved && !wide()) settle(sheetEl.offsetHeight); else { sheetEl.classList.remove("drag"); setSheet(sheet === "half" ? "full" : "half"); } };
    grip.addEventListener("pointerup", end); grip.addEventListener("pointercancel", end);
    grip.addEventListener("click", (e) => { if (e.detail === 0) setSheet(sheet === "half" ? "full" : "half"); });   // from the keyboard
    let ty = null, tx = 0, pull = false;
    sheetEl.addEventListener("touchstart", (e) => { ty = null; if (wide() || e.touches.length !== 1 || cardEl.scrollTop > 0 || e.target.closest("#grip")) return; ty = e.touches[0].clientY; tx = e.touches[0].clientX; pull = false; h0 = sheetEl.offsetHeight; }, { passive: true });
    sheetEl.addEventListener("touchmove", (e) => {
      if (ty == null) return; const dy = e.touches[0].clientY - ty, dx = e.touches[0].clientX - tx;
      if (!pull) { if (dy > 8 && dy > Math.abs(dx) * 1.5) { pull = true; sheetEl.classList.add("drag"); } else if (Math.abs(dy) > 8 || Math.abs(dx) > 8) { ty = null; return; } }
      if (pull) { e.preventDefault(); sheetEl.style.height = Math.max(60, h0 - dy) + "px"; }
    }, { passive: false });
    const done = () => { if (ty == null) return; ty = null; if (!pull) return; const d = h0 - sheetEl.offsetHeight; sheetEl.classList.remove("drag"); setSheet(d < 60 ? sheet : sheet === "full" ? (d > h0 * 0.5 ? "callout" : "half") : "callout"); };
    sheetEl.addEventListener("touchend", done); sheetEl.addEventListener("touchcancel", done);
  }
  $("cardClose").addEventListener("click", () => setSheet("callout"));
  cardEl.addEventListener("scroll", () => { if (sheet === "half" && cardEl.scrollTop > 40) setSheet("full"); }, { passive: true });
  // any word inside a definition or an etymology is a point on the map too: tap it to go there
  cardEl.addEventListener("click", (e) => {
    if (e.target.closest("button, a, summary") || !e.target.closest(".senses, .sense, .etym") || String(window.getSelection())) return;
    const r = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null, p = r || (document.caretPositionFromPoint && document.caretPositionFromPoint(e.clientX, e.clientY));
    const node = p && (p.startContainer || p.offsetNode), off = p && (p.startOffset != null ? p.startOffset : p.offset); if (!node || node.nodeType !== 3) return;
    const t = node.textContent, L = /[\p{L}'’-]/u; let a = off, b = off; while (a > 0 && L.test(t[a - 1])) a--; while (b < t.length && L.test(t[b])) b++;
    const w = t.slice(a, b).replace(/^['’-]+|['’-]+$/g, ""), i = w.length > 1 ? RM.find(w) : -1;
    if (i >= 0 && i !== at) open(i);
  });

  // ---- the hand: press, slide to a line, let go; or tap and choose ----------------------------------
  const hand = $("hand"), menuEl = $("menu");
  for (const [n, note] of [["Explore", "the whole chart"], ["Learn", "translate · quiz"], ["Search", "find a word"], ["Saved", "your words, excerpts, settings"]]) {
    const b = button("act"); b.dataset.act = n; b.setAttribute("role", "menuitem"); b.append(el("span", null, n), el("i", null, note)); menuEl.append(b);
  }
  const lines = () => [...menuEl.children];
  function menu(on) {
    menuEl.hidden = !on; hand.setAttribute("aria-expanded", String(on)); app.classList.toggle("menu-open", on);
    lines().forEach((b) => { b.classList.remove("hot"); if (on && b.dataset.act === window.CartaDiv.cur()) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  }
  const choose = (b) => { menu(false); window.CartaDiv.go(b.dataset.act); };
  { let press = null; const under = (e) => { const t = document.elementFromPoint(e.clientX, e.clientY); return t && t.closest(".act"); };
    hand.addEventListener("pointerdown", (e) => { press = { x: e.clientX, y: e.clientY, was: !menuEl.hidden, moved: false }; hand.setPointerCapture(e.pointerId); if (!press.was) menu(true); });
    hand.addEventListener("pointermove", (e) => { if (!press) return; if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) press.moved = true; const b = under(e); lines().forEach((x) => x.classList.toggle("hot", x === b)); });
    hand.addEventListener("pointerup", (e) => { if (!press) return; const p = press; press = null; if (p.moved) { const b = under(e); if (b) choose(b); else menu(false); } else if (p.was) menu(false); });
    hand.addEventListener("pointercancel", () => { press = null; });
    hand.addEventListener("click", (e) => { if (e.detail === 0) { menu(menuEl.hidden); if (!menuEl.hidden) menuEl.firstChild.focus(); } });
    menuEl.addEventListener("click", (e) => { const b = e.target.closest(".act"); if (b) choose(b); });
    document.addEventListener("pointerdown", (e) => { if (!menuEl.hidden && !e.target.closest("#menu, #hand")) menu(false); });
  }
  document.addEventListener("keydown", (e) => {
    if (e.target.closest("input, textarea")) return;
    const card = sheet === "half" || sheet === "full", legend = document.querySelector(".key:not([hidden])");
    if (e.key === "Escape") { if (legend) legend.hidden = true; else if (!menuEl.hidden) menu(false); else if (card) setSheet("callout"); else if (at >= 0) leave(); }
    else if (e.key === "/" && !e.metaKey && !e.ctrlKey) { e.preventDefault(); window.CartaDiv.go("Search"); }
    else if (window.CartaDiv.cur() !== "Explore" || e.metaKey || e.ctrlKey) return;
    else if (e.altKey && e.key === "ArrowLeft") { e.preventDefault(); back(); }
    else if (e.altKey && e.key === "ArrowRight") { e.preventDefault(); fwd(); }
    else if (card) return;                            // the keys below move the map; an open card scrolls instead
    else if (e.key === "+" || e.key === "=") RM.zoom(1.6); else if (e.key === "-") RM.zoom(1 / 1.6); else if (e.key === "0") home();
    else if (/^Arrow/.test(e.key) && !e.altKey) { e.preventDefault(); RM.zoom(1, e.key === "ArrowLeft" ? -0.25 : e.key === "ArrowRight" ? 0.25 : 0, e.key === "ArrowUp" ? -0.25 : e.key === "ArrowDown" ? 0.25 : 0); }
  });

  window.Carta = {
    open, word, home, leave, back, fwd, out, canBack, canFwd, canOut, at: () => at, sheet: () => sheet, setSheet, reframe: () => setSheet(sheet),
    on: (f) => listeners.add(f), say,
  };
  if (K.store.get("rootwork.showQuiet", 0) === 1) RM.setOptions({ showQuiet: true });
  RM.init($("map"), { onTap, onDraw, onInteract, onReady: () => $("map").classList.add("map-ready") });
  window.addEventListener("resize", () => setSheet(sheet));
  const m = location.hash.match(/word=([^&]+)/);
  if (m) RM.ready.then(() => word(decodeURIComponent(m[1])));
})();
