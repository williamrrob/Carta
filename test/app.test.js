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
  for (let k = 0; k < 3; k++) { await p.click('#nav [aria-label="Step out"]'); await settled(p); }
  assert.strictEqual(await p.evaluate(() => Carta.at()), -1, "three steps out reach the whole chart");
  // the same word, arrived at twenty times over, always shows its callout and never opens by itself
  for (const w of ["water", "house", "king", "bridge", "sugar", "alcohol"]) { await p.evaluate((x) => Carta.word(x), w); await settled(p); assert.strictEqual(await p.evaluate(() => Carta.sheet()), "callout", w); }
  await p.evaluate(() => Carta.word("zzqxv")); assert.strictEqual(await p.evaluate(() => RootMap.label(Carta.at())), "alcohol", "an unknown word leaves you where you were");
  await clear(p, "#callout", wide ? ["#nav", "#hand", "#langs"] : ["#nav", "#hand", "#langs", "#rose"]);
  await p.evaluate(() => Carta.setSheet("full")); await clear(p, "#sheet", ["#nav", "#hand"]);
  await p.evaluate(() => Carta.home());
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
  await p.fill(".q input", "zzqxv"); await p.waitForFunction(() => /Nothing by that spelling/.test(document.querySelector(".count").textContent));
  await p.fill(".q input", "chat"); await p.waitForFunction(() => /chat/.test(document.querySelector(".list").textContent)); await p.click(".list .res >> nth=0");
  await p.waitForFunction(() => Carta.sheet() === "callout", null, { timeout: 20000 }); assert(await p.evaluate(() => (RootMap.scene().marks || []).length > 3), "the other results stay marked");
  await p.click(".strip"); assert.strictEqual(await p.inputValue(".q input"), "chat"); await p.click('.page:not([hidden]) .close');
};
T.learn = async (p, wide) => {
  const st = () => p.evaluate(() => JSON.parse(localStorage["carta.read.de"]));
  await goTo(p, "Learn"); await p.click(".lrow:nth-of-type(3) .big"); await p.click(".ln-level >> nth=1"); await p.waitForSelector(".ln-ex");
  let s0 = await st(); const first = await p.textContent(".ln-ex");
  await p.click(".ln-skip"); await p.waitForFunction((t) => { const e = document.querySelector(".ln-ex"); return e && e.textContent !== t; }, first);
  let s1 = await st(); assert.strictEqual(Object.keys(s1.known).length, Object.keys(s0.known).length, "Skip teaches nothing"); assert.strictEqual(Object.keys(s1.seen).length, 1, "but the excerpt won't return");
  // (a new word the dictionary lacks can't be learned: tap on to one it has)
  for (let k = 0; k < 6; k++) { await p.click(".ln-w.ln-new >> nth=" + k); await p.waitForSelector(".ln-inlay:not([hidden]) .ln-co-w"); s1 = await st(); if (Object.keys(s1.learn).length) break; } assert.strictEqual(Object.keys(s1.learn).length, 1, "a tapped word is one you're learning");
  await p.click(".ln-ex .ln-sel"); await p.click(".ln-you"); await p.keyboard.type("The man and the woman were in the house with the child");
  if (wide) await p.click(".foot .go"); else await p.tap(".foot .go");
  await p.waitForSelector(".ln-result > *"); assert.strictEqual(await p.textContent(".foot .go"), "Next", "one press on Check checks");
  if (await p.locator(".ln-wbw").count()) await p.waitForSelector(".ln-wbw .ln-form", { state: "attached" });   // each word's form line
  const n = (await st()).n; await p.click(".foot .go"); await p.waitForFunction((n) => JSON.parse(localStorage["carta.read.de"]).n === n + 1, n);
  await p.waitForSelector(".ln-ex"); await p.click(".phead .close"); await p.click(".lrow:nth-of-type(3) .big >> nth=1"); await p.waitForSelector(".opt");
  assert.strictEqual(await p.locator(".opt").count(), 4); await p.click(".opt >> nth=0"); assert.strictEqual(await p.locator(".opt.right").count(), 1); await p.click(".quiz .close");
  await p.click(".lrow:nth-of-type(3) .big >> nth=2"); await p.waitForFunction(() => document.querySelectorAll(".ln-landing > .big").length > 5); await p.click(".ln-landing > .big >> nth=0"); await p.waitForSelector(".ln-ex"); assert.match(await p.textContent(".ln-src"), /1 of/); await p.click(".phead .close");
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
