// What can be checked without a browser: the front page is stamped, the scripts, page and stylesheet
// agree with each other, and the map's packed file unpacks to what the build scripts wrote.
"use strict";
const fs = require("fs"), path = require("path"), assert = require("assert"), vm = require("vm");
const ROOT = path.join(__dirname, ".."), read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const html = read("index.html"), css = read("style.css"), scripts = [...html.matchAll(/src="([\w-]+\.js)\?v=/g)].map((m) => m[1]), src = Object.fromEntries(scripts.map((f) => [f, read(f)]));
const all = Object.values(src).join("\n"); let n = 0; const ok = (name, f) => { f(); n++; console.log("  ok " + name); };

ok("index.html's versions match the files (npm run stamp)", () => assert.strictEqual(require("../scripts/stamp.js").stamp(html), html));
ok("every script parses", () => { for (const f of scripts) new vm.Script(src[f], { filename: f }); });
ok("every element a script looks up is on the page", () => { for (const m of all.matchAll(/(?:getElementById|\$)\("([\w-]+)"\)/g)) assert(html.includes('id="' + m[1] + '"'), "no #" + m[1]); });
ok("every call into the map exists", () => { const has = new Set([...src["graph.js"].matchAll(/RM\.(\w+) = /g)].map((m) => m[1])); has.add("ready"); for (const f of scripts) if (f !== "graph.js" && f !== "etym-parse.js") for (const m of src[f].matchAll(/\b(?:RM|RM\(\)|rm|RootMap)\.(\w+)/g)) assert(has.has(m[1]), f + ": RootMap." + m[1]); });
ok("every call into Carta, CartaDiv, CartaLearn, CartaQuiz and CartaCard exists", () => {
  for (const g of ["Carta", "CartaDiv", "CartaLearn", "CartaQuiz", "CartaCard", "CartaSync", "Kit"]) {
    const m = new RegExp("window\\." + g + " = \\{([\\s\\S]*?)\\n  \\};|window\\." + g + " = \\{(.*)\\};").exec(all); assert(m, g);
    const names = new Set([...(m[1] || m[2]).matchAll(/(?:^|[,{\s])(\w+)\s*(?=[,:(}\n]|$)/g)].map((x) => x[1]));
    for (const u of all.matchAll(new RegExp("\\b(?:window\\.)?" + g + "\\.(\\w+)", "g"))) assert(names.has(u[1]), g + "." + u[1]);
  }
});
ok("every class the stylesheet names is used", () => { const text = html + all; for (const c of new Set([...css.replace(/url\([^)]*\)/g, "").replace(/\{[^{}]*\}/g, " ").matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]))) assert(new RegExp("(^|[^\\w-])" + c.replace(/\d$/, "") + "(?![\\w-]*[a-z-])").test(text), "." + c); });
ok("no user-visible text names the source site", () => { for (const [f, s] of Object.entries(src)) assert(!/["'`>][^"'`\n]*wiktionary/i.test(s.replace(/^\s*(\/\/|\*|\/\*).*$/gm, "").replace(/\/\/ .*$/gm, "")), f); });

(async () => {
  const fn = /async function unpack[\s\S]*?\n  \}\n(?=  async function load)/.exec(src["graph.js"])[0], G = path.join(ROOT, "graph");
  const M = await vm.runInNewContext("(" + fn + ")", { Response, DecompressionStream, TextDecoder, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, JSON, Error })(new Response(fs.readFileSync(path.join(G, "map.pack"))));
  const bin = (f, T) => { const b = fs.readFileSync(path.join(G, f)); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
  const same = (a, b, w) => { assert.strictEqual(a.length, b.length, w); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) assert.fail(w + " differs at " + i); };
  same(M.tree, bin("tree.bin", Int32Array), "tree"); same(M.lang, bin("lang.bin", Uint16Array), "lang"); same(M.meta, bin("meta.bin", Uint8Array), "meta"); same(M.drawn, bin("drawn.bin", Uint8Array), "drawn"); same(M.mask, bin("langmask.bin", Uint8Array), "langmask");
  const xy = bin("xy.bin", Float32Array); for (let i = 0; i < xy.length; i++) if (Math.abs(xy[i] - M.xy[i]) > 0.0085) assert.fail("position " + i + ": " + xy[i] + " " + M.xy[i]);
  const L = bin("links.bin", Int32Array), K = bin("edgekind.bin", Uint8Array), N = M.tree.length, key = (l, k, i) => l[i * 2] * N + l[i * 2 + 1] + k[N + i] / 256, sum = (l, k) => { const a = new Float64Array(l.length / 2); for (let i = 0; i < a.length; i++) a[i] = key(l, k, i); return a.sort(); };
  same(sum(M.links, M.kind), sum(L, K), "links"); same(M.kind.subarray(0, N), K.subarray(0, N), "kinds");
  n++; console.log("  ok the packed map is the built map");
  console.log(n + " static checks passed");
})().catch((e) => { console.error(e); process.exit(1); });
