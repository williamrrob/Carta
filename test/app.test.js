// The app itself, in a real browser (Playwright): the map finds words, a word opens and its card tells
// its history, Back/Forward/Step out, Search, Learn, the quiz, Saved. Phone and desktop side by side.
//   npm run test:app           (needs `npm i` and, off this machine, `npx playwright install chromium`)
"use strict";
const http = require("http"), fs = require("fs"), path = require("path"), assert = require("assert");
const { chromium, devices } = require("playwright");
const ROOT = path.join(__dirname, ".."), TYPE = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const server = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]).replace(/\/$/, "/index.html"));
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { "Content-Type": TYPE[path.extname(f)] || "application/octet-stream" }); r.end(b); } });
});

const T = {};
T.map = async (p) => {
  const r = await p.evaluate(() => {
    const lang = (l, w) => { const i = RootMap.findIn(l, w); return i < 0 ? null : RootMap.info(i); };
    return { hospital: lang("English", "hospital"), Hund: lang("German", "Hund"), chien: lang("French", "chien"), aqua: lang("Latin", "aqua"), none: RootMap.find("zzqxv"),
      bank: RootMap.info(RootMap.find("bank")).under, twin: RootMap.spelledAlike(RootMap.find("bank")).map((i) => RootMap.info(i).under),
      line: RootMap.lineage(RootMap.find("hospital")).map((i) => RootMap.info(i).lang) };
  });
  assert.deepStrictEqual([r.hospital.mark, r.chien.mark, r.Hund.mark, r.aqua.mark], [0, 1, 2, 3], "one mark per language");
  assert.strictEqual(r.none, -1); assert(r.twin.every((u) => u <= r.bank), "a spelling stands for its biggest entry");
  assert(r.line.includes("Old French") && r.line.includes("Latin"), "hospital descends through Old French and Latin: " + r.line);
};
T.explore = async (p, wide) => {
  await p.evaluate(() => Carta.word("hospital")); await p.waitForSelector("#callout .co-word"); await settled(p);
  assert.match(await p.textContent("#callout"), /from Old French[\s\S]*hospital[\s\S]*2 doublets/);
  await p.click("#callout .btn.go"); await p.waitForSelector(".card .line");
  const card = await p.textContent(".card"); for (const s of ["Where it came from", "What came from it", "Doublets", "In print", "hospitālis", "Listen"]) assert(card.includes(s), "card lacks " + s);
  await p.click('.card .dbl .lk >> text="hotel"'); await p.waitForFunction(() => Carta.sheet() === "callout"); assert.match(await p.textContent("#traceCap"), /hospital and hotel parted at Latin hospitālis/);
  await p.evaluate(() => Carta.word("sister")); await p.waitForFunction(() => /sister/.test(document.querySelector("#callout").textContent)); await settled(p);
  await p.click('#nav [aria-label="Back"]'); await p.waitForFunction(() => RootMap.label(Carta.at()) === "hospital");
  await p.click('#nav [aria-label="Forward"]'); await p.waitForFunction(() => RootMap.label(Carta.at()) === "sister");
  for (let k = 0; k < 3 && await p.isEnabled('#nav [aria-label="Step out"]'); k++) { await p.click('#nav [aria-label="Step out"]'); await settled(p); }
  assert.strictEqual(await p.evaluate(() => Carta.at()), -1, "three steps out reach the whole chart");
  // the same word, arrived at twenty times over, always shows its callout and never opens by itself
  for (const w of ["water", "house", "king", "bridge", "sugar", "alcohol"]) { await p.evaluate((x) => Carta.word(x), w); await settled(p); assert.strictEqual(await p.evaluate(() => Carta.sheet()), "callout", w); }
  await p.evaluate(() => Carta.word("zzqxv")); assert.strictEqual(await p.evaluate(() => RootMap.label(Carta.at())), "alcohol", "an unknown word leaves you where you were");
  await clear(p, "#callout", wide ? ["#nav", "#hand", "#langs"] : ["#nav", "#hand", "#langs", "#rose"]);
  await p.evaluate(() => Carta.setSheet("full")); await clear(p, "#sheet", ["#nav", "#hand"]);
  await p.evaluate(() => Carta.home());
};
// the browser's Back (a phone's edge swipe) steps back inside Carta: the card, the word, the map, the page before; never out from the middle
T.browserback = async (p) => {
  await p.waitForFunction(() => RootMap.loaded()); await p.evaluate(() => { CartaDiv.go("Explore"); Carta.home(); }); await settled(p); const url = p.url();
  const st = () => p.evaluate(() => [CartaDiv.cur(), CartaDiv.swapped(), Carta.at() < 0 ? "" : RootMap.label(Carta.at()), Carta.sheet()].join()), back = async () => { await p.evaluate(() => history.back()); await p.waitForTimeout(1000); await settled(p); assert.strictEqual(p.url(), url); return st(); };
  await p.click('#hand'); await p.click('#menu .act:has-text("Search")'); await p.waitForSelector(".page input, input[type=search]"); await p.fill("input[type=search], .page input", "water"); await p.waitForSelector(".res"); await p.waitForTimeout(400);
  await p.click(".res"); await p.waitForFunction(() => Carta.at() >= 0 && Carta.sheet() !== "none"); await p.waitForTimeout(1100); await settled(p);
  assert.match(await st(), /^Search,true,water,/); if (await p.evaluate(() => Carta.sheet() === "callout")) { await p.click("#callout .btn.go"); await p.waitForSelector(".card .line"); await p.waitForTimeout(1100); }
  assert.match(await back(), /^Search,true,water,callout/, "Back closes the card"); assert.match(await back(), /^Search,false/, "then returns to the results"); assert.match(await back(), /^Explore/, "then to the map");
};
// the word box and its card say the same meaning where a spelling has several; nothing further out, nothing to step out of
T.wordbox = async (p) => {
  await p.waitForFunction(() => RootMap.loaded()); await p.evaluate(() => { CartaDiv.go("Explore"); Carta.home(); }); await settled(p);
  const out = () => p.evaluate(() => document.querySelector('button[aria-label="Step out"]').disabled); assert.strictEqual(await out(), true, "the whole chart: no stepping out");
  for (const [w, re] of [["John", /given name/], ["Canada", /country/], ["Google", /[Cc]ompany|search/], ["AI", /artificial intelligence/], ["Texas", /state/]]) {
    await p.evaluate((w) => Carta.word(w), w); await p.waitForFunction((w) => Carta.at() >= 0 && RootMap.label(Carta.at()) === w && document.querySelector("#callout .co-def"), w); await p.waitForTimeout(500);
    assert.match(await p.textContent("#callout .co-def"), re, w); }
  assert.strictEqual(await out(), false, "from a word there is");
  for (const w of ["water", "make", "south", "hospital", "house"]) { await p.evaluate((w) => Carta.word(w), w); await p.waitForTimeout(1200); await settled(p); assert(await p.evaluate(() => RootMap.named(Carta.at())), w + " is named where you stand"); }
  await p.evaluate(() => CartaDiv.go("Search")); await p.waitForSelector(".q input"); await p.fill(".q input", "definately"); await p.waitForFunction(() => /Close to it/.test(document.querySelector(".count").textContent)); assert.match(await p.textContent(".res"), /definitely/);
  for (const [q, re] of [["das", /Deutsch/], ["est", /être/], ["1st", /first/], ["21st", /twenty-first|first/], ["wierd", /weird/], ["sychology", /psychology/]]) { await p.fill(".q input", q); await p.waitForTimeout(900); assert.match(await p.textContent(".res"), re, q); }
};
// a word in capitals keeps to its own history; Back undoes a pinch or a wheel; the chart fits again after the phone turned elsewhere
T.own = async (p, wide) => {
  await p.waitForFunction(() => RootMap.loaded()); await p.evaluate(() => { CartaDiv.go("Explore"); Carta.home(); }); await settled(p);
  const url = p.url().split("#")[0], whole = () => p.evaluate(() => RootMap.whole());
  await p.mouse.move(200, 400); for (let k = 0; k < 6; k++) { await p.mouse.wheel(0, -240); await p.waitForTimeout(40); } await settled(p); await p.waitForTimeout(600); assert.strictEqual(await whole(), false, "the wheel goes in");
  await p.goBack(); await p.waitForTimeout(1200); await settled(p); assert(p.url().startsWith(url) && await whole(), "Back returns to the whole chart, not out of Carta");
  await p.evaluate(() => CartaDiv.go("Search")); await p.waitForTimeout(300); const v = p.viewportSize(); await p.setViewportSize({ width: v.height, height: v.width }); await p.waitForTimeout(300);
  await p.evaluate(() => CartaDiv.go("Explore")); await p.waitForTimeout(400); await settled(p); assert(await whole(), "the chart fits the turned screen"); await p.setViewportSize(v); await p.waitForTimeout(400);
  await p.evaluate(() => { Carta.open(RootMap.findIn("English", "WASP")); Carta.setSheet("full"); }); await p.waitForSelector(".card"); await p.waitForTimeout(600); const t = await p.textContent(".card"); assert(/White Anglo-Saxon/.test(t) && !/wappes/.test(t), "WASP isn't the insect's history");
};
// getting about: a tap goes one level in (group of languages → family → word), empty paper lets go, the map can't be lost
T.navigation = async (p, wide) => {
  await p.waitForFunction(() => RootMap.loaded()); await p.evaluate(() => Carta.home()); await settled(p);
  const tap = async (xy) => { await p.mouse.click(xy[0], xy[1]); await settled(p); }, scale = () => p.evaluate(() => RootMap.scale()), at = () => p.evaluate(() => Carta.at());
  const water = await p.evaluate(() => RootMap.find("water")), s0 = await scale(), spot = () => p.evaluate((i) => RootMap.screenOf(i), water);
  await tap(await spot()); assert(await scale() > s0 * 1.2, "a tap on the whole chart goes in: the group of languages, or the family whose name is there"); assert.strictEqual(await at(), -1, "and opens no word");
  await p.evaluate((i) => RootMap.frameRegion(i), water); await settled(p); const s1 = await scale();
  await p.evaluate((i) => { const l = RootMap.lineage(i); return RootMap.frameFamily(l[l.length - 1]); }, water); await settled(p); assert(await scale() > s1, "a family is nearer than its group");
  await tap(await spot()); await p.waitForFunction(() => Carta.sheet() === "callout" && Carta.at() >= 0); await p.waitForTimeout(300); await settled(p);   // in a family, a tap opens the word
  // Escape and a tap on empty paper both let go of the word without moving the map
  const s2 = await scale(); await p.keyboard.press("Escape"); await settled(p); assert.strictEqual(await at(), -1); assert(Math.abs((await scale()) - s2) < 1e-6, "letting go leaves the map where it is");
  await p.click('#nav [aria-label="Back"]'); await p.waitForFunction((i) => Carta.at() === i, water); await settled(p); await p.keyboard.press("Escape"); await settled(p);   // and Back returns to it
  // thrown as far as it goes, the map is still there; the wheel stops at both ends
  for (let k = 0; k < 6; k++) { await p.mouse.move(200, 400); await p.mouse.down(); await p.mouse.move(200 + (wide ? 900 : 180), 420, { steps: 3 }); await p.mouse.up(); } await settled(p);
  await p.evaluate(() => { for (let k = 0; k < 60; k++) RootMap.zoom(1 / 1.6); }); await settled(p); assert(await scale() >= s0 * 0.69, "it can't shrink to a dot");
  const c = await p.evaluate(() => { const v = RootMap.scene(); return Math.hypot(v.x, v.y) * v.s; }); assert(c < 3000, "nor be lost off the edge");
  if (wide) { const a = await scale(); await p.keyboard.press("+"); await settled(p); assert(await scale() > a, "+ goes nearer"); await p.keyboard.press("0"); await settled(p); assert(Math.abs((await scale()) / s0 - 1) < 0.02, "0 shows the whole chart"); }
  await p.evaluate(() => Carta.home()); await settled(p);
};
// an entry is shown whole: every sense, in every language, and its own etymology to the end
T.whole = async (p) => {
  await p.waitForFunction(() => RootMap.loaded());
  const n = await p.evaluate(async () => { const out = []; for (const [l, w] of [["French", "faire"], ["German", "Zug"], ["Latin", "ratiō"], ["Old French", "hospital"], ["Proto-Indo-European", "wed-"]]) { const i = RootMap.findIn(l, w), e = await RootMap.entry(i), c = await CartaCard.build(i, () => {}, {}); out.push([l + " " + w, (e.s || []).reduce((a, x) => a + x[1].length, 0), c.querySelectorAll(".senses li").length, c.textContent.includes((e.s || [["", [""]]])[0][1].at(-1).toString().slice(-30))]); } return out; });
  for (const [w, want, got, last] of n) { assert.strictEqual(got, want, w + " shows every sense"); assert(want > 0 && last, w); }
  const zoom = await p.evaluate(() => RootMap.info(RootMap.info(RootMap.findIn("German", "Zoom")).parent)); assert.strictEqual(zoom.lang, "English", "a loanword hangs from the word it was borrowed from");
  const b = await p.evaluate(async () => (await CartaCard.build(RootMap.find("asia"), () => {}, {})).textContent); assert.match(b, /^.*Asia[\s\S]*The largest continent/);
};
// every language gets the same card
T.languages = async (p) => {
  for (const [l, w, own] of [["French", "chien", "Français"], ["German", "Hund", "Deutsch"], ["Latin", "aqua", "Latina"], ["Old French", "hospital", "Old French"]]) {
    await p.evaluate(([l, w]) => Carta.open(RootMap.findIn(l, w)), [l, w]); await p.waitForFunction((w) => document.querySelector("#callout .co-word").textContent === w, w);
    await p.evaluate(() => Carta.setSheet("full")); await p.waitForFunction((w) => { const c = document.querySelector(".card .cword"); return c && c.textContent === w; }, w);
    const t = await p.textContent(".card"); assert(t.includes(own) && t.includes("Where it came from"), l + " " + w); await p.evaluate(() => Carta.setSheet("callout"));
  }
  const before = await p.evaluate(() => RootMap.under(RootMap.findIn("Latin", "aqua"))); await p.click('#langs button >> nth=0');
  assert(await p.evaluate(() => RootMap.under(RootMap.findIn("Latin", "aqua"))) < before, "hiding English makes aqua smaller"); await p.click('#langs button >> nth=0');
  await p.evaluate(() => Carta.home());
};
T.abbreviations = async (p) => {
  await goTo(p, "Search"); await p.fill(".q input", "e.g."); await p.waitForFunction(() => document.querySelector(".list .res") && /^eg/.test(document.querySelector(".list .res").textContent)); await p.click(".list .res >> nth=0");
  await p.waitForFunction(() => Carta.sheet() === "callout", null, { timeout: 20000 }); await p.click("#callout .btn.go"); await p.waitForSelector(".card .cword");
  assert.match(await p.textContent(".card"), /Short for exemplī grātiā, “for example”/); await p.click('.card summary >> text="The others"'); assert.strictEqual(await p.locator(".card details[open] li").count(), 14);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + (p.viewportSize().width > 900 ? "-desktop" : "-phone") + ".png" });
  await p.click('.card details[open] .lk >> text="qv"'); await p.waitForFunction(() => RootMap.label(Carta.at()) === "qv"); await p.evaluate(() => Carta.setSheet("full")); await p.waitForFunction(() => /Short for quod vidē/.test((document.querySelector(".card") || {}).textContent));
};
// inside an opened group a tap goes into a family, also on a wide screen
T.groups = async (p) => {
  await p.waitForFunction(() => RootMap.loaded()); const w = await p.evaluate(() => RootMap.find("water")); await p.evaluate((i) => RootMap.frameRegion(i), w); await settled(p);
  const s = await p.evaluate(() => RootMap.scale()), xy = await p.evaluate((i) => { const l = RootMap.lineage(i); return RootMap.screenOf(l[l.length - 1]); }, w);
  await p.mouse.click(xy[0], xy[1]); await settled(p); assert(await p.evaluate(() => RootMap.scale()) > s * 1.3, "a tap in an open group goes into a family");
};
// a phone on its side: the callout stands beside the map, not over it
T.sideways = async (p, wide) => {
  if (wide) return; await p.setViewportSize({ width: 844, height: 390 }); await p.waitForFunction(() => RootMap.loaded()); await p.evaluate(() => Carta.word("water")); await p.waitForSelector("#callout .co-word"); await settled(p);
  const r = await p.evaluate(() => { const b = document.querySelector("#callout").getBoundingClientRect(), s = RootMap.screenOf(Carta.at()); return { right: b.right, top: b.top, x: s[0], y: s[1] }; });
  assert(r.right < 844 * 0.55 && r.x > r.right && r.y > 0 && r.y < 390 && r.top >= 0, "the word stays in view beside its callout: " + JSON.stringify(r));
};
T.homographs = async (p) => {   // the river bank isn't the money bank
  await p.waitForFunction(() => RootMap.loaded());
  const [money, river] = await p.evaluate(async () => { const all = RootMap.spelledAlike(RootMap.find("bank")), d = await Promise.all(all.map((i) => RootMap.details(i))); return [all[d.findIndex((x) => /money/.test(x.sd))], all[d.findIndex((x) => /river/.test(x.sd))]]; });
  for (const [i, yes, no] of [[river, /edge of river/, /financial/], [money, /financial affairs/, /edge of river/]]) {
    await p.evaluate((i) => Carta.open(i), i); await p.waitForFunction((r) => new RegExp(r).test((document.querySelector("#callout .co-def") || {}).textContent), yes.source);
    await p.evaluate(() => Carta.setSheet("full")); await p.waitForFunction((r) => new RegExp(r).test((document.querySelector(".card .mean") || {}).textContent), yes.source); assert.doesNotMatch(await p.textContent(".card .mean"), no);
  }
};
T.search = async (p) => {
  await goTo(p, "Search"); await p.fill(".q input", "hospit"); await p.waitForSelector(".list .res");
  await p.waitForFunction(() => /result/.test(document.querySelector(".count").textContent)); const first = await p.textContent(".list .res >> nth=0"); assert(/^hospital(English|ity)/.test(first), "first for hospit: " + first);
  await p.fill(".q input", "gewesen"); await p.waitForFunction(() => /is a form of it/.test(document.querySelector(".list").textContent)); assert((await p.textContent(".list")).includes("sein"));
  // marks round a word, joined letters, an elided article; a common word's own form comes before a rarer namesake; other scripts ask for no missing file
  for (const [q, want] of [["water!", /^water/], ["\u201cwater\u201d", /^water/], ["\ufb01sh", /^fish/], ["l'amour", /^amour/], ["leapt", /^leap/], ["biggest", /^big(?!g)/], ["m'appelle", /^appel/], ["lorsqu'il", /^(?:il|lorsque)/], ["we're", /^we/], ["'tis", /^it/], ["w/o", /^without/], ["been", /^be(?!e)/], ["suis", /^être/], ["ging", /^gehen/], ["wurde", /^werden/], ["Wässer", /^Wasser/], ["chevaux", /^cheval/], ["mothers-in-law", /^mother-in-law/], ["good bye", /^good-?bye/], ["ice-cream", /^ice cream/], ["chat", /^chat/], ["main", /^main/], ["\u6c34", null], ["\ud83d\ude00", null]]) {
    await p.fill(".q input", q); await p.waitForTimeout(700); const t = await p.locator(".list .res").count() ? await p.textContent(".list .res >> nth=0") : ""; if (want) assert.match(t, want, q); }
  for (const [q, base] of [["mice", "mouse"], ["feet", "foot"], ["caught", "catch"], ["children", "child"]]) { await p.fill(".q input", q); await p.waitForFunction((b) => [...document.querySelectorAll(".list .res .res-w")].some((x) => x.textContent === b), base); }
  await p.fill(".q input", "zzqxv"); await p.waitForFunction(() => /Nothing by that spelling/.test(document.querySelector(".count").textContent));
  await p.fill(".q input", "chat"); await p.waitForFunction(() => /chat/.test(document.querySelector(".list").textContent)); await p.click(".list .res >> nth=0");
  await p.waitForFunction(() => Carta.sheet() === "callout", null, { timeout: 20000 }); assert(await p.evaluate(() => (RootMap.scene().marks || []).length > 3), "the other results stay marked");
  await p.click(".strip"); assert.strictEqual(await p.inputValue(".q input"), "chat"); await p.click('.page:not([hidden]) .close');
};
T.learn = async (p, wide) => {
  const st = () => p.evaluate(() => JSON.parse(localStorage["carta.read.de"]));
  await goTo(p, "Learn"); await p.click(".lrow:nth-of-type(3) .big"); await p.click(".ln-level >> nth=1"); await p.waitForSelector(".ln-ex");
  let s0 = await st(); const first = await p.textContent(".ln-ex");
  await p.waitForTimeout(800); await p.dblclick(".ln-skip"); await p.waitForFunction((t) => { const e = document.querySelector(".ln-ex"); return e && e.textContent !== t; }, first);
  let s1 = await st(); assert.strictEqual(Object.keys(s1.known).length, Object.keys(s0.known).length, "Skip teaches nothing"); assert.strictEqual(Object.keys(s1.seen).length, 1, "but the excerpt won't return");
  // (a new word the dictionary lacks can't be learned: tap on to one it has)
  for (let k = 0; k < 6; k++) { await p.click(".ln-w.ln-new >> nth=" + k); await p.waitForSelector(".ln-inlay:not([hidden]) .ln-co-w"); s1 = await st(); if (Object.keys(s1.learn).length) break; } assert.strictEqual(Object.keys(s1.learn).length, 1, "a tapped word is one you're learning");
  await p.click(".ln-ex .ln-sel"); await p.click(".ln-you"); await p.keyboard.type("The man and the woman were in the house with the child");
  if (wide) await p.click(".foot .go"); else await p.tap(".foot .go");
  await p.waitForSelector(".ln-result > *"); assert.strictEqual(await p.textContent(".foot .go"), "Next", "one press on Check checks");
  if (await p.locator(".ln-wbw").count()) await p.waitForSelector(".ln-wbw .ln-form", { state: "attached" });   // each word's form line
  const n = (await st()).n; await p.waitForTimeout(800);   /* Next stands where Check was: a double click is not both */ await p.click(".foot .go"); await p.waitForFunction((n) => JSON.parse(localStorage["carta.read.de"]).n === n + 1, n);
  await p.waitForSelector(".ln-ex"); await p.click(".phead .close");
  // the quiz asks only words that are due: none a minute after they were met
  assert(await p.locator(".lrow:nth-of-type(3) .big >> nth=1").isDisabled(), "nothing is due yet");
  await p.evaluate(() => { const s = JSON.parse(localStorage["carta.read.de"]); for (const k in s.learn) s.learn[k].due = 0; localStorage["carta.read.de"] = JSON.stringify(s); }); await p.reload(); await p.evaluate(() => RootMap.ready);   // it opens where you were
  await p.click(".lrow:nth-of-type(3) .big >> nth=1"); await p.waitForSelector(".opt");
  assert.strictEqual(await p.locator(".opt").count(), 4); await p.click(".opt >> nth=0"); assert.strictEqual(await p.locator(".opt.right").count(), 1); await p.click(".quiz .close");
  await p.click(".lrow:nth-of-type(3) .big >> nth=2"); await p.waitForFunction(() => document.querySelectorAll(".ln-landing > .big").length > 5); await p.click(".ln-landing > .big >> nth=0"); await p.waitForSelector(".ln-ex"); assert.match(await p.textContent(".ln-src"), /1 of/); await p.click(".phead .close");
};
// Learn when things go wrong or you change your mind: no dead end, no lost English, the example you asked for
T.drafts = async (p) => {
  const st = () => p.evaluate(() => JSON.parse(localStorage["carta.read.de"])); await goTo(p, "Learn");
  await p.click(".lrow:nth-of-type(3) .big >> nth=2"); await p.waitForFunction(() => document.querySelectorAll(".ln-landing > .big").length > 5); await p.click(".ln-landing > .big >> nth=0"); await p.click(".ln-level >> nth=1");
  await p.waitForSelector(".ln-ex"); assert.match(await p.textContent(".ln-src"), /1 of/, "a story chosen before you have a level opens after it"); await p.fill(".ln-you", "One morning"); await p.waitForTimeout(400); await p.click(".phead .close");
  await p.click(".lrow:nth-of-type(3) .big >> nth=0"); await p.waitForSelector(".ln-ex"); const ex = await p.textContent(".ln-ex"); assert.strictEqual(await p.inputValue(".ln-you"), ""); await p.fill(".ln-you", "Half of it"); await p.waitForTimeout(400); await p.click(".phead .close");
  await p.click(".lrow:nth-of-type(3) .big >> nth=2"); await p.waitForFunction(() => document.querySelectorAll(".ln-landing > .big").length > 5); await p.click(".ln-landing > .big >> nth=0"); await p.waitForSelector(".ln-ex"); assert.strictEqual(await p.inputValue(".ln-you"), "One morning", "the story keeps your English"); await p.click(".phead .close");
  await p.click(".lrow:nth-of-type(3) .big >> nth=0"); await p.waitForSelector(".ln-ex"); assert.strictEqual(await p.textContent(".ln-ex"), ex); assert.strictEqual(await p.inputValue(".ln-you"), "Half of it", "and so does the excerpt");
  const q = await p.evaluate(async () => { const b = await (await fetch("reader/de/q/2.json")).json(); CartaLearn.queue("de", b[7]); CartaLearn.open("de"); return b[7].t; });
  await p.waitForFunction((t) => (document.querySelector(".ln-ex") || {}).textContent === t, q); assert((await st()).queue.some((x) => x.dr === "Half of it"), "the one you were on waits its turn"); await p.click(".phead .close");
};
// a story on two devices: begun again on one it isn't pushed on by the other; and English left half-written comes back with its paragraph
T.story = async (p) => {
  const st = () => p.evaluate(() => JSON.parse(localStorage["carta.read.de"])), other = (f, x) => p.evaluate(([f, x]) => { const s = JSON.parse(localStorage["carta.read.de"]); new Function("s", "x", f)(s, x); localStorage["carta.read.de"] = JSON.stringify(s); window.dispatchEvent(new Event("carta-sync")); }, [f, x]);
  const story = async () => { await p.click(".lrow:nth-of-type(3) .big >> nth=2"); await p.waitForFunction(() => document.querySelectorAll(".ln-landing > .big").length > 5); await p.click(".ln-landing > .big >> nth=5"); };
  await goTo(p, "Learn"); await story(); await p.click(".ln-level >> nth=1"); await p.waitForSelector(".ln-ex"); const key = (await st()).cur.wk;
  for (let k = 2; k < 4; k++) { await p.waitForTimeout(800); await p.click(".ln-skip"); await p.waitForFunction((k) => new RegExp(k + " of").test((document.querySelector(".ln-src") || {}).textContent), k); }
  await p.fill(".ln-you", "Half of three"); await p.waitForTimeout(400); await p.click(".phead .close");
  await p.click(".lrow:nth-of-type(3) .big >> nth=0"); await p.waitForSelector(".ln-ex"); await p.click(".phead .close");   // elsewhere meanwhile, so the paragraph waits
  await other("s.wp[x] = 4", key); await story(); await p.waitForFunction(() => /3 of/.test((document.querySelector(".ln-src") || {}).textContent)); assert.strictEqual(await p.inputValue(".ln-you"), "Half of three", "your English comes back with its paragraph");
  await p.waitForTimeout(800); await p.click(".ln-skip"); await p.waitForTimeout(200); assert.match(await p.textContent(".ln-skip"), /drop your English/); assert.strictEqual(await p.inputValue(".ln-you"), "Half of three", "Skip asks before it drops what you wrote"); await p.click(".ln-skip"); await p.waitForTimeout(500); assert.strictEqual(await p.inputValue(".ln-you"), "Half of three", "a double tap is no answer"); await p.click(".ln-skip"); await p.waitForFunction(() => /5 of/.test((document.querySelector(".ln-src") || {}).textContent));   // then on from where the other device got to
  await other("s.wp[x] = 0; (s.wr = s.wr || {})[x] = Date.now() + 5", key); await p.waitForTimeout(800); await p.click(".ln-skip"); await p.waitForFunction(() => /1 of/.test((document.querySelector(".ln-src") || {}).textContent)); assert.strictEqual((await st()).wp[key], 0, "begun again there, begun again here");
};
// a new level keeps what you were writing; a device with no room left says so and forgets nothing while Carta is open
T.room = async (p) => {
  await goTo(p, "Learn"); await p.click(".lrow:nth-of-type(3) .big >> nth=0"); await p.click(".ln-level >> nth=1"); await p.waitForSelector(".ln-ex"); await p.fill(".ln-you", "Half of it");
  await p.evaluate(() => CartaLearn.resetLevel("de")); const s = await p.evaluate(() => JSON.parse(localStorage["carta.read.de"])); assert(s.reset && s.queue.some((x) => x.dr === "Half of it"), "the unfinished English waits");
  await p.reload(); await p.evaluate(() => RootMap.ready); await p.waitForSelector(".lrow"); await p.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); }; });
  await p.click(".lrow:nth-of-type(3) .big >> nth=0"); await p.click(".ln-level >> nth=1"); await p.waitForSelector(".ln-ex"); const ex = await p.textContent(".ln-ex"); await p.fill(".ln-you", "Kept"); await p.waitForSelector(".ln-nospace"); await p.waitForTimeout(400);
  await p.click(".phead .close"); await p.click(".lrow:nth-of-type(3) .big >> nth=0"); await p.waitForSelector(".ln-ex"); assert.strictEqual(await p.textContent(".ln-ex"), ex); assert.strictEqual(await p.inputValue(".ln-you"), "Kept"); await p.click(".phead .close");
};
// a form leads to its word before a rare namesake; any word may be typed, "constructor" too
T.forms = async (p) => {
  await goTo(p, "Search"); for (const [q, w] of [["goes", "go"], ["mice", "mouse"], ["Füße", "Fuß"], ["better", "better"], ["left", "left"], ["did", "do"], ["constructor", "constructor"], ["-ment", "-ment"]]) { await p.fill(".q input", q); await p.waitForFunction((w) => { const e = document.querySelector(".list .res .res-w"); return e && e.textContent === w; }, w).catch(() => assert.fail(q + " doesn't lead to " + w)); }
};
// short words of the other languages come before English oddities spelled the same; a word written small finds its capital
T.order = async (p) => {
  await goTo(p, "Search"); for (const [q, want] of [["der", /Deutsch/], ["mère", /^mèreFrançais/], ["schon", /^schonDeutsch/], ["petit", /Français/], ["spanish", /^Spanish/], ["canada", /^Canada/], ["water", /^waterEnglish/], ["et", /^et(?:Français|Latin)/], ["ou", /^ouFrançais/], ["lake", /^lakeEnglish/], ["polish", /polish/i]]) {
    await p.fill(".q input", ""); await p.fill(".q input", q); await p.waitForFunction((q) => { const e = document.querySelector(".list .res .res-w"); return e && e.textContent.toLowerCase().replace(/[^\p{L}]/gu, "").startsWith(q); }, q); await p.waitForTimeout(500);
    const t = (await p.locator(".list .res").allTextContents()).slice(0, 2).join(" || "); assert.match(t, want, q + ": " + t); }
};
// from one language straight to another: the first one's excerpt and English don't come along
T.switch = async (p) => {
  await goTo(p, "Learn"); await p.click(".lrow:nth-of-type(3) .big >> nth=0"); await p.click(".ln-level >> nth=1"); await p.waitForSelector(".ln-ex"); const de = await p.textContent(".ln-ex"); await p.fill(".ln-you", "German one"); await p.waitForTimeout(400); await p.click(".phead .close");
  await p.click(".lrow:nth-of-type(2) .big >> nth=0"); await p.click(".ln-level >> nth=1"); await p.waitForSelector(".ln-ex"); assert.notStrictEqual(await p.textContent(".ln-ex"), de); assert.strictEqual(await p.inputValue(".ln-you"), ""); await p.fill(".ln-you", "French one"); await p.waitForTimeout(400); await p.click(".phead .close");
  await p.click(".lrow:nth-of-type(3) .big >> nth=0"); await p.waitForFunction((t) => (document.querySelector(".ln-ex") || {}).textContent === t, de); assert.strictEqual(await p.inputValue(".ln-you"), "German one");
};
T.offline = async (p) => {
  await p.evaluate(() => { const f = window.fetch; window.down = true; window.fetch = (u, ...a) => (window.down && /reader\/fr\/index/.test(u) ? Promise.reject(new TypeError("offline")) : f(u, ...a)); }); await goTo(p, "Learn"); await p.click(".lrow:nth-of-type(2) .big"); await p.waitForSelector('.btn:has-text("Try again")');
  await p.evaluate(() => { window.down = false; }); await p.click('.btn:has-text("Try again")'); await p.waitForSelector(".ln-level"); await p.click(".phead .close"); await p.waitForSelector(".lrow");
};
// a phone on its side with the keyboard up: excerpt and English side by side, both in view
T.typing = async (p, wide) => {
  if (wide) return; await p.setViewportSize({ width: 844, height: 390 }); await goTo(p, "Learn"); await p.click(".lrow:nth-of-type(3) .big"); await p.click(".ln-level >> nth=1"); await p.waitForSelector(".ln-ex"); await p.click(".ln-you");
  await p.evaluate(() => { document.querySelector(".app").classList.add("kb"); document.documentElement.classList.add("kb"); document.body.classList.add("kb"); document.documentElement.style.setProperty("--kb", "210px"); document.querySelector(".app").style.setProperty("--kb", "210px"); }); await p.waitForTimeout(300);
  const r = await p.evaluate(() => ["ln-ex", "ln-you"].map((c) => { const b = document.querySelector("." + c).getBoundingClientRect(); return (Math.min(b.bottom, 180) - Math.max(b.top, 0)) / Math.min(b.height, 40); })); assert(r.every((h) => h > 0.98), "excerpt and English both show: " + r);
};
T.saved = async (p) => {
  await p.evaluate(() => Carta.word("bridge")); await p.waitForFunction(() => /bridge/.test(document.querySelector("#callout").textContent)); await settled(p); await p.click("#callout .star");
  await goTo(p, "Saved"); assert.match(await p.textContent(".sv"), /Words you saved[\s\S]*bridge/); await p.click(".sv .res >> nth=0"); await p.waitForFunction(() => Carta.sheet() === "callout", null, { timeout: 20000 });
  assert.strictEqual(await p.getAttribute("#callout .star", "aria-pressed"), "true"); await p.click(".strip"); await p.click(".sv .star >> nth=0"); assert(!(await p.textContent(".sv")).includes("bridge")); await p.click('.page:not([hidden]) .close');
};
T.quiz = async (p) => {
  await goTo(p, "Learn"); await p.click(".lrow .big >> nth=0"); await p.waitForSelector(".opt", { timeout: 20000 }); assert.match(await p.textContent(".phead h1"), /English · Quiz · 1 of (9|10)/);
  for (let k = 0; k < 10 && (await p.locator(".opt").count()); k++) { await p.click(".opt >> nth=" + (k % 4)); await p.click(".foot .go"); } assert.match(await p.textContent(".quiz .qw"), /of/); await p.click(".foot .go"); await p.waitForSelector(".lrow");
};

const settled = (p) => p.waitForFunction(() => !RootMap.moving()).then(() => p.waitForTimeout(120));
const goTo = async (p, n) => { await p.click("#hand"); await p.click('[data-act="' + n + '"]'); await p.waitForSelector('.page[data-div="' + n + '"]:not([hidden])'); };
// a must not lie over any of bs
async function clear(p, a, bs) {
  const hit = await p.evaluate(([a, bs]) => { const r = document.querySelector(a).getBoundingClientRect(); return bs.filter((b) => { const s = document.querySelector(b).getBoundingClientRect(); return r.left < s.right && s.left < r.right && r.top < s.bottom && s.top < r.bottom; }); }, [a, bs]);
  assert.deepStrictEqual(hit, [], a + " covers");
}
async function run(browser, name, wide) {
  const c = await browser.newContext(wide ? { viewport: { width: 1280, height: 800 } } : { ...devices["iPhone 13"], defaultBrowserType: undefined, deviceScaleFactor: 1 }), p = await c.newPage(), errs = [], out = [];
  p.setDefaultTimeout(12000); await c.route((u) => u.hostname !== "localhost", (r) => { out.push(r.request().url()); r.abort(); });
  p.on("pageerror", (e) => errs.push(e.message)); const none = (u) => /\/usage\/\w\w\.json/.test(u);   // no usage file: no word with those two first letters was counted
  p.on("console", (m) => { if (m.type() === "error" && !none(m.location().url)) errs.push(m.text()); }); p.on("response", (r) => { if (r.status() >= 400 && !none(r.url())) errs.push(r.status() + " " + r.url()); });
  await p.goto("http://localhost:" + server.address().port + "/"); await p.evaluate(() => RootMap.ready); await p.waitForTimeout(300);
  try { await T[name](p, wide); assert.deepStrictEqual(errs, [], "errors on the page"); assert.deepStrictEqual(out, [], "requests to other sites"); }
  finally { await c.close(); }
}
(async () => {
  await new Promise((r) => server.listen(0, r));
  const only = process.argv[2], jobs = Object.keys(T).filter((n) => !only || n === only).flatMap((n) => [[n, false], [n, true]]); let bad = 0;
  const args = process.platform === "darwin" ? ["--use-angle=metal"] : ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"], browser = await chromium.launch({ args });
  await Promise.all([0, 1, 2, 3].map(async () => { for (let j; (j = jobs.shift());) { const at = j[0] + (j[1] ? ", desktop" : ", phone"); try { await run(browser, ...j); console.log("  ok " + at); } catch (e) { bad++; console.log("  FAILED " + at + ": " + String(e.stack || e).split("\n").slice(0, 7).join("\n    ")); } } }));
  await browser.close(); server.close(); console.log(bad ? bad + " failed" : "The app works."); process.exit(bad ? 1 : 0);
})();
