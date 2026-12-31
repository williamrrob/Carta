/*
 * graph.js: the map. Every dictionary entry in English, French, German and Latin, and every older
 * form their etymologies name, is one point; the app is this map.
 *
 * Geometry (scripts/build-map-geometry.js):
 *   radius from a family's centre = time (log years before present)
 *   around the circle / between families = relation (branch, cross-links)
 *   dot size = how many words of the languages shown descend from the point
 *   mark = language (disc English, ring French, square German, triangle Latin; tinted disc = an older form)
 *   colour = the branch a line of descent came through; dashed line = borrowed
 *
 * Far out, a family goes by one of its own living words ("water"; scripts/build-map-names.js chose it), with its
 * oldest form (wed-) small beneath; close in, every form is lettered itself.
 *
 * The look is one ink on laid paper with hand-washed families: Joseph Priestley, A New Chart of
 * History, 1769.
 *
 * window.RootMap: see the "public" section at the foot.
 */
(function () {
  "use strict";
  const V = window.Kit.V.graph;
  const DPR = Math.min(2, window.devicePixelRatio || 1);

  // ---- ink and washes (index = family in info.families) ----------------------------------
  const PAL = ["#a8925c", "#97876a", "#86a9d2", "#dc8b78", "#ab93d3", "#e2bd48", "#8dba7c", "#cf86b2", "#e39a45",
    "#b59b5e", "#6fb9ab", "#cbc552", "#6cbfd6", "#8a5a44", "#8f9fe0", "#a8442e", "#5ea574", "#b3aa9b"];
  const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
  const PALRGB = PAL.map(hex);
  const INK = "43,33,25", PAPER = "241,232,211", HALO = "rgba(241,232,211,0.92)", YOU = "93,130,172";
  const INK3 = INK.split(",").map((v) => v / 255), PAPER3 = PAPER.split(",").map((v) => v / 255);
  const FACE = "'Libre Caslon Text', Caslon, Georgia, serif";
  const RINGED = 0.34;                       // strength of a family's era rings
  const rgbOf = (c) => Math.round(c[0] * 255) + "," + Math.round(c[1] * 255) + "," + Math.round(c[2] * 255);
  const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const RM = {};
  let G = null;           // data
  let gl, glc, lab, ctx, und;  // canvases (und: the washes, under the GL layer)
  let W = 0, H = 0;
  const cam = { x: 0, y: 0, s: 0.1 };
  const NONE = { top: 0, bottom: 0, left: 0, right: 0 };
  const insets = { ...NONE };      // the part of the map that is covered right now: names and taps keep out of it
  const aim = { ...NONE };         // where that is heading: flights are framed for it, insets ease towards it
  const appInsets = { ...NONE };   // what Explore's callout and card cover
  let viewport = null;  // a division's window onto the map ({top, bottom} px): overrides appInsets, clips drawing
  let focus = null;       // { idx, lit:Set, path:[…], kids:[…], extra:[…] }
  let dirty = true, anim = null;
  let marks = null; // search matches lit where they live
  let glide = null; // momentum after a flick: { vx, vy (screen px/ms), t }
  let onInteract = null;
  let labelHits = []; // [x0,y0,x1,y1,idx] of labels drawn this frame
  let regionHits = []; // the same for the names of language groups: [x0,y0,x1,y1,region]
  let trail = null;
  let hideBits = 0;   // languages struck through on Explore's language line (1 en, 2 fr, 4 de, 8 la)
  let ctxLost = false; // iOS drops the GL context under memory pressure; it is rebuilt on restore
  let onTap = null, onDraw = null;
  const glossWant = new Set(); // chunks requested for close-range glosses
  let readyResolve; RM.ready = new Promise((r) => (readyResolve = r));

  // ---- data -------------------------------------------------------------------------
  // graph/map.pack: everything the map draws from, in one compressed file (scripts/pack-map.js wrote it)
  async function unpack(res) {
    if (!res.ok) throw new Error("map.pack " + res.status);
    const buf = await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    const size = new Uint32Array(buf, 0, 1)[0], head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, size))), N = head.n, P = {};
    let at = 4 + size; for (const [k, n] of head.parts) { P[k] = new Uint8Array(buf, at, n); at += n; }
    const wide = (b, T) => { const a = new T(b.length / T.BYTES_PER_ELEMENT), o = new Uint8Array(a.buffer), w = T.BYTES_PER_ELEMENT, n = a.length; for (let k = 0; k < w; k++) for (let i = 0, p = k * n; i < n; i++) o[i * w + k] = b[p + i]; return a; };
    const step = (b) => { const a = wide(b, Int32Array); for (let i = 0; i < a.length; i++) a[i] = (a[i] >>> 1) ^ -(a[i] & 1); return a; };
    const tree = wide(P.tree, Int32Array), x = step(P.x), y = step(P.y), xy = new Float32Array(N * 2), done = new Uint8Array(N), path = [];
    for (let i = 0; i < N; i++) {         // positions are steps from the parent's: settle each line of descent from its top
      let j = i; while (!done[j]) { path.push(j); if (tree[j] < 0) break; j = tree[j]; }
      while (path.length) { const k = path.pop(), p = tree[k]; if (p >= 0) { x[k] += x[p]; y[k] += y[p]; } xy[k * 2] = x[k] / 64; xy[k * 2 + 1] = y[k] / 64; done[k] = 1; }
    }
    const child = step(P.child), par = wide(P.parent, Int32Array), links = new Int32Array(head.links * 2);
    for (let k = 0, c = 0; k < head.links; k++) { c += child[k]; links[k * 2] = c; links[k * 2 + 1] = par[k]; }
    return { xy, tree, links, kind: P.kind, lang: wide(P.lang, Uint16Array), meta: P.meta, quiet: P.quiet, drawn: P.drawn, mask: P.mask, alike: P.alike || new Uint8Array(N), names: wide(P.names, Int32Array) };
  }
  async function load() {
    const get = (p) => fetch("graph/" + p + "?v=" + V);
    const [info, labels, M] = await Promise.all([
      get("info.json").then((r) => r.json()), get("labels.json").then((r) => r.json()), get("map.pack").then(unpack),
    ]);
    const N = info.n;
    G = { info, N, labels, xy: M.xy, meta: M.meta, lang: M.lang, parent: M.tree, links: M.links, kind: M.kind, mask: M.mask };
    // drawn, or waiting until you stand on it (scripts/build-map-geometry.js): derivatives appear with
    // their base word; slang and Internet words are drawn when the setting asks for them
    const qb = M.quiet, db = M.drawn;
    G.quiet = (i) => !((db[i >> 3] >> (i & 7)) & 1 || (OPT.showQuiet && (qb[i >> 3] >> (i & 7)) & 1 && G.parent[i] >= 0));
    // the four languages: bit and mark per language id
    G.bit = info.langs.map(langBit);
    G.mark = info.langs.map((n, k) => ({ 1: 0, 2: 1, 4: 2, 8: 3 })[G.bit[k]] ?? 4);
    // children (primary) and cross adjacency, CSR
    const cnt = new Int32Array(N + 1);
    for (let i = 0; i < N; i++) if (G.parent[i] >= 0) cnt[G.parent[i] + 1]++;
    for (let i = 0; i < N; i++) cnt[i + 1] += cnt[i];
    const kids = new Int32Array(cnt[N]); const fill = cnt.slice(0, N);
    for (let i = 0; i < N; i++) if (G.parent[i] >= 0) kids[fill[G.parent[i]]++] = i;
    G.kidStart = cnt; G.kids = kids;
    G.tree = new Int32Array(N).fill(-1); // root of each node's tree
    for (let i = 0; i < N; i++) {
      if (G.tree[i] >= 0) continue;
      const path = []; let x = i;
      while (x >= 0 && G.tree[x] < 0 && G.parent[x] >= 0) { path.push(x); x = G.parent[x]; }
      const r = G.tree[x] >= 0 ? G.tree[x] : x;
      G.tree[x] = r; for (const p of path) G.tree[p] = r;
    }
    G.crossUp = new Map(); G.crossDown = new Map();
    for (let k = 0; k < G.links.length; k += 2) {
      const c = G.links[k], p = G.links[k + 1];
      (G.crossUp.get(c) || G.crossUp.set(c, []).get(c)).push(p);
      (G.crossDown.get(p) || G.crossDown.set(p, []).get(p)).push(c);
    }
    // children before parents, for counting; and the branch each line of descent came through: an
    // English word takes the colour of the language it came from, not of English
    { const deg = new Int32Array(N), topo = new Int32Array(N); let n = 0;
      for (let i = 0; i < N; i++) if (G.parent[i] >= 0) deg[G.parent[i]]++;
      for (let i = 0; i < N; i++) if (!deg[i]) topo[n++] = i;
      for (let k = 0; k < n; k++) { const p = G.parent[topo[k]]; if (p >= 0 && !--deg[p]) topo[n++] = p; }
      G.topo = topo.subarray(0, n);
      G.branch = new Uint8Array(N);
      for (let k = n - 1; k >= 0; k--) { const i = topo[k], f = G.meta[i * 2], p = G.parent[i]; G.branch[i] = f < 2 && p >= 0 ? G.branch[p] : f; }
    }
    // An affix is told by its spelling: a leading hyphen (-tion, *-yós) in any language; a trailing one
    // (re-, Proto-Germanic *ga-) wherever the dictionary cites whole words, which leaves out
    // Proto-Indo-European and the other reconstructions that cite bare roots the same way (*steh₂-).
    // Affixes sit in thousands of words, so they draw at a fraction of their count, under the roots.
    G.affix = new Uint8Array(N);
    const proto = info.langs.map((n) => /^Proto-/.test(n) && !/^Proto-(Germanic|West Germanic|Norse|Italic|Celtic|Brythonic|Slavic|Balto-Slavic|Hellenic)$/.test(n));
    for (let i = 0; i < N; i++) {
      const t = labels[i], a = t.charCodeAt(0) === 42 ? 1 : 0;   // past a reconstruction's *
      if (t.length - a > 1 && (t.charCodeAt(a) === 45 || (t.charCodeAt(t.length - 1) === 45 && !proto[G.lang[i]]))) G.affix[i] = 1;
    }
    // the forms between: 1, an older form on the way to a word; 2, one that hardly differs from the form it comes from (*watar, wæter). They recede,
    // so that the eye goes from a family's root and its branchings to the words of today
    G.step = new Uint8Array(N);
    G.alike = (i) => (M.alike[i >> 3] >> (i & 7)) & 1;
    for (let i = 0; i < N; i++) if (G.parent[i] >= 0 && G.kidStart[i + 1] > G.kidStart[i]) { let n = 0; if (G.alike(i)) for (let k = G.kidStart[i]; k < G.kidStart[i + 1] && n < 2; k++) if (!G.quiet(G.kids[k])) n++; G.step[i] = n === 1 ? 2 : G.bit[G.lang[i]] ? 0 : 1; }
    G.stepLit = (i) => (G.step[i] && G.alike(i) ? 2 : G.step[i]);   // on the line of one word nothing branches
    countSizes();
    // spatial grid
    const [x0, y0, x1, y1] = info.bounds;
    const C = 4; G.cell = C; G.gx0 = x0; G.gy0 = y0;
    G.gw = Math.ceil((x1 - x0) / C) + 1; G.gh = Math.ceil((y1 - y0) / C) + 1;
    const cc = new Int32Array(G.gw * G.gh + 1);
    const cellOf = (i) => Math.floor((G.xy[i * 2] - x0) / C) + Math.floor((G.xy[i * 2 + 1] - y0) / C) * G.gw;
    for (let i = 0; i < N; i++) cc[cellOf(i) + 1]++;
    for (let i = 0; i < G.gw * G.gh; i++) cc[i + 1] += cc[i];
    const items = new Int32Array(N); const f2 = cc.slice(0, G.gw * G.gh);
    for (let i = 0; i < N; i++) items[f2[cellOf(i)]++] = i;
    G.cellStart = cc; G.cellItems = items;
    G.trees = info.trees.map((t) => ({ root: t[0], x: t[1], y: t[2], scale: t[3], R: t[4] })).sort((a, b) => b.R - a.R);   // biggest first: they are named first
    G.treeOf = new Map(G.trees.map((t) => [t.root, t]));
    // root → its family's words, one in each of the four languages (-1: none); a family too small for info.trees is only lettered at its root
    G.names = new Map(); for (let k = 0; k < M.names.length; k += 5) G.names.set(M.names[k], M.names.subarray(k + 1, k + 5));
    G.regions = info.regions.slice().sort((a, b) => b.r - a.r);
    G.chief = new Set(info.chief || []);   // of the points spelled alike, the inflected form of a common word (made, mice)
    G.chunks = new Map();
    return G;
  }

  const langBit = (n) => (n === "English" ? 1 : n === "French" ? 2 : n === "German" ? 4 : /(^|\s)Latin$/.test(n) ? 8 : 0);
  // a point's size: the words of the languages shown that descend from it (log scale, 0–255)
  function countSizes() {
    const N = G.N, n = new Uint32Array(N), show = ~hideBits & 15;
    for (const i of G.topo) { const p = G.parent[i]; if (p >= 0) n[p] += n[i] + (G.bit[G.lang[i]] & show ? 1 : 0); }
    G.under = n; G.emph = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (n[i]) G.emph[i] = Math.min(255, Math.round(Math.log2(1 + n[i]) * 18 * (G.affix[i] ? 0.28 : 1)));
  }

  const SHRINK = [1, 0.7, 0.25], CLOSE = 7;   // how far a form between draws back, and the zoom from which even those that hardly change are named
  // ---- GL ---------------------------------------------------------------------------
  const VS_PT = `
    attribute vec2 p; attribute float sz; attribute vec3 c; attribute float mk; attribute vec4 m;
    uniform vec2 ctr; uniform float s; uniform vec2 res; uniform float k; uniform float dpr; uniform vec4 show; uniform float useMask;
    varying vec3 vc; varying float vk;
    void main(){
      vec2 q = (p - ctr) * s;
      gl_Position = vec4(q.x / (res.x*0.5), -q.y / (res.y*0.5), 0.0, 1.0);
      gl_PointSize = sz < 0.0 ? 0.0 : clamp((1.0 + sz / 40.0) * k, 1.0, 24.0) * dpr;
      if (sz < 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // not drawn: off-screen
      if (useMask > 0.5 && dot(m, vec4(1.0)) > 0.0 && dot(m, show) < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // a hidden language's line
      vc = c; vk = mk;
    }`;
  // the marks: 0 disc, 1 ring, 2 square, 3 triangle, 4 tinted disc with an ink edge. Zoomed out
  // (ink = 0) every mark is a grain of its branch's colour; up close (ink = 1) words are in ink.
  const FS_PT = `
    precision mediump float; varying vec3 vc; varying float vk; uniform float a; uniform vec3 oc; uniform vec3 pc; uniform float ink;
    void main(){
      vec2 d = gl_PointCoord - 0.5; float r = length(d); float e; vec3 col;
      if (vk < 0.5) { e = smoothstep(0.42, 0.34, r); col = oc; }
      else if (vk < 1.5) { e = smoothstep(0.5, 0.42, r); col = mix(pc, oc, smoothstep(0.24, 0.32, r)); }
      else if (vk < 2.5) { e = max(abs(d.x), abs(d.y)) < 0.34 ? 1.0 : 0.0; col = oc; }
      else if (vk < 3.5) { e = (d.y < 0.38 && d.y > -0.44 && abs(d.x) < 0.5 * (d.y + 0.44) / 0.82) ? 1.0 : 0.0; col = oc; }
      else { e = smoothstep(0.5, 0.42, r); col = mix(vc, oc, smoothstep(0.27, 0.36, r)); }
      e = mix(smoothstep(0.5, 0.36, r), e, ink); col = mix(vc, col, ink);
      if (e <= 0.0) discard;
      gl_FragColor = vec4(col * e * a, e * a);
    }`;
  const VS_LN = `
    attribute vec2 p; attribute float d; attribute vec4 m;
    uniform vec2 ctr; uniform float s; uniform vec2 res; uniform vec4 show; uniform float useMask;
    varying float vd;
    void main(){
      vec2 q = (p - ctr) * s;
      gl_Position = vec4(q.x / (res.x*0.5), -q.y / (res.y*0.5), 0.0, 1.0);
      if (useMask > 0.5 && dot(m, vec4(1.0)) > 0.0 && dot(m, show) < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vd = d * s;
    }`;
  // vd runs along a borrowed line in px (0 along the others): dashes
  const FS_LN = `precision mediump float; varying float vd; uniform float a; uniform vec3 oc; void main(){ if (mod(vd, 7.0) > 4.0) discard; gl_FragColor = vec4(oc * a, a); }`;

  function prog(vs, fs) {
    const mk = (t, src) => { const sh = gl.createShader(t); gl.shaderSource(sh, src); gl.compileShader(sh); return sh; };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const nm = gl.getActiveUniform(p, i).name; u[nm] = gl.getUniformLocation(p, nm); }
    const a = {}; const m = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
    for (let i = 0; i < m; i++) { const nm = gl.getActiveAttrib(p, i).name; a[nm] = gl.getAttribLocation(p, nm); }
    return { p, u, a };
  }
  let P_PT, P_LN, B = {};
  function buf(data, old) { const b = old || gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; }
  const borrowed = (i) => (G.kind[i] & 7) === 1;
  const span = (a, b) => Math.hypot(G.xy[a * 2] - G.xy[b * 2], G.xy[a * 2 + 1] - G.xy[b * 2 + 1]);

  function buildBuffers() {
    const N = G.N, col = new Uint8Array(N * 3), mk = new Uint8Array(N);
    for (let i = 0; i < N; i++) { const c = PALRGB[G.branch[i]]; for (let t = 0; t < 3; t++) col[i * 3 + t] = c[t] * 255; mk[i] = G.mark[G.lang[i]]; }
    B.pos = buf(G.xy, B.pos); B.col = buf(col, B.col); B.mk = buf(mk, B.mk);
    sizeBuffer();
    // tree edges
    let m = 0; for (let i = 0; i < N; i++) if (G.parent[i] >= 0 && !G.quiet(i)) m++;
    const lp = new Float32Array(m * 4), ld = new Float32Array(m * 2);
    let j = 0;
    for (let i = 0; i < N; i++) {
      const p = G.parent[i]; if (p < 0 || G.quiet(i)) continue;
      lp[j * 4] = G.xy[i * 2]; lp[j * 4 + 1] = G.xy[i * 2 + 1]; lp[j * 4 + 2] = G.xy[p * 2]; lp[j * 4 + 3] = G.xy[p * 2 + 1];
      if (borrowed(i)) ld[j * 2 + 1] = span(i, p);
      j++;
    }
    B.lpos = buf(lp, B.lpos); B.ld = buf(ld, B.ld); B.lcount = m * 2;
    maskBuffers();
    dirty = true;
  }
  function sizeBuffer() {
    const sz = new Int16Array(G.N);
    for (let i = 0; i < G.N; i++) sz[i] = G.quiet(i) ? -1 : Math.round(G.emph[i] * SHRINK[G.step[i]]);
    B.sz = buf(sz, B.sz);
  }

  // language mask (built the first time a language is hidden): 4 bytes a point
  // (English, French, German, Latin; 255 = on that language's line), and the same for each edge's ends
  function maskBuffers() {
    if (!hideBits || !gl) return; B.masked = true;
    const N = G.N, pm = new Uint8Array(N * 4);
    for (let i = 0; i < N; i++) { const b = G.mask[i]; for (let t = 0; t < 4; t++) pm[i * 4 + t] = b & (1 << t) ? 255 : 0; }
    const lm = new Uint8Array(B.lcount * 4); let j = 0;
    for (let i = 0; i < N; i++) { if (G.parent[i] < 0 || G.quiet(i)) continue; for (let v = 0; v < 2; v++) lm.set(pm.subarray(i * 4, i * 4 + 4), (j * 2 + v) * 4); j++; }
    B.pm = buf(pm, B.pm); B.lm = buf(lm, B.lm);
  }
  const shown = (i) => !hideBits || !G.mask[i] || (G.mask[i] & ~hideBits & 15);
  // overlay geometry: line segments [[a, b, dashed?, length?, from b?]…] by point index; with a length, only that much of it
  function lineGeo(segs) {
    const p = new Float32Array(segs.length * 4), d = new Float32Array(segs.length * 2);
    segs.forEach((s, i) => {
      p[i * 4] = G.xy[s[0] * 2]; p[i * 4 + 1] = G.xy[s[0] * 2 + 1]; p[i * 4 + 2] = G.xy[s[1] * 2]; p[i * 4 + 3] = G.xy[s[1] * 2 + 1];
      if (s[2]) d[i * 2 + 1] = span(s[0], s[1]);
      if (s[3]) { const len = span(s[0], s[1]) || 1, k = Math.min(1, s[3] / len), e = s[4] ? 0 : 2, o = 2 - e; for (let t = 0; t < 2; t++) p[i * 4 + e + t] = p[i * 4 + o + t] + (p[i * 4 + e + t] - p[i * 4 + o + t]) * k; if (s[2]) d[i * 2 + 1] *= k; }
    });
    return { p, d };
  }
  // what is lit: the line of descent (strong), everything else it touches (weak), and their points
  function litGeo(strong, weak, pts, head) {
    const L = lineGeo(strong.concat(weak)), n = pts.length;
    const pp = new Float32Array(n * 2), pc = new Uint8Array(n * 3), ps = new Int16Array(n), pk = new Uint8Array(n);
    pts.forEach((i, k) => { pp[k * 2] = G.xy[i * 2]; pp[k * 2 + 1] = G.xy[i * 2 + 1]; const c = PALRGB[G.branch[i]]; for (let t = 0; t < 3; t++) pc[k * 3 + t] = c[t] * 255; ps[k] = i === head ? G.emph[i] + 60 : Math.round(G.emph[i] * SHRINK[G.stepLit(i)]); pk[k] = G.mark[G.lang[i]]; });
    return { lp: buf(L.p), ld: buf(L.d), ns: strong.length * 2, n: (strong.length + weak.length) * 2, pp: buf(pp), pc: buf(pc), ps: buf(ps), pk: buf(pk), np: n };
  }
  // one lit thing at a time: the old one's buffers go when a new one replaces it
  function light(f) {
    if (focus && focus.geo && !ctxLost) for (const k of ["lp", "ld", "pp", "pc", "ps", "pk"]) gl.deleteBuffer(focus.geo[k]);
    focus = f; dirty = true;
  }

  // the mask attribute only for the whole-map draws; what is lit always shows
  function useMask(P, b) {
    const on = !!(b && hideBits);
    if (P.u.useMask) gl.uniform1f(P.u.useMask, on ? 1 : 0);
    if (P.a.m == null || P.a.m < 0) return;
    if (on) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(P.a.m); gl.vertexAttribPointer(P.a.m, 4, gl.UNSIGNED_BYTE, true, 0, 0);
      gl.uniform4f(P.u.show, hideBits & 1 ? 0 : 1, hideBits & 2 ? 0 : 1, hideBits & 4 ? 0 : 1, hideBits & 8 ? 0 : 1); }
    else gl.disableVertexAttribArray(P.a.m);
  }
  function draw() {
    if (!G || !gl || ctxLost) return;
    if (viewport && H - insets.top - insets.bottom <= 0) { labelHits = []; return; } // a page covers the map: draw nothing
    gl.viewport(0, 0, glc.width, glc.height);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (viewport) { // only the window shows: don't fill pixels under the page (GL's y runs upward)
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, Math.floor(insets.bottom * DPR), glc.width, Math.max(0, Math.ceil((H - insets.bottom - insets.top) * DPR)));
    }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const ctr = [cam.x + (insets.right - insets.left) / 2 / cam.s, cam.y + (insets.bottom - insets.top) / 2 / cam.s];
    const attr = (P, name, b, n, type, norm) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(P.a[name]); gl.vertexAttribPointer(P.a[name], n, type || gl.FLOAT, !!norm, 0, 0); };
    for (let k = 0; k < 8; k++) gl.disableVertexAttribArray(k);   // the last frame's may have been a word's own, let go since
    // edges
    const lines = (P) => { gl.useProgram(P.p); gl.uniform2f(P.u.ctr, ctr[0], ctr[1]); gl.uniform1f(P.u.s, cam.s); gl.uniform2f(P.u.res, W, H); gl.uniform3f(P.u.oc, ...INK3); };
    lines(P_LN);
    gl.uniform1f(P_LN.u.a, Math.min(0.55, Math.max(0.05, 0.03 + cam.s * 0.05)) * (focus ? 0.55 : 1));
    attr(P_LN, "p", B.lpos, 2); attr(P_LN, "d", B.ld, 1);
    useMask(P_LN, B.lm);
    gl.drawArrays(gl.LINES, 0, B.lcount);
    useMask(P_LN, null);
    // points
    lines(P_PT);
    gl.uniform3f(P_PT.u.pc, ...PAPER3);
    gl.uniform1f(P_PT.u.ink, Math.max(0, Math.min(1, (cam.s - 1) / 2)));
    gl.uniform1f(P_PT.u.k, Math.max(0.9, Math.min(7, cam.s * 0.3))); gl.uniform1f(P_PT.u.dpr, DPR);
    // at reading distance unlabelled dots recede; the label pass redraws named dots at full strength
    gl.uniform1f(P_PT.u.a, (focus ? 0.6 : 1) * (cam.s >= READ_ZOOM ? 0.32 : 1));
    const points = (pos, col, sz, mk) => { attr(P_PT, "p", pos, 2); attr(P_PT, "c", col, 3, gl.UNSIGNED_BYTE, true); attr(P_PT, "sz", sz, 1, gl.SHORT); attr(P_PT, "mk", mk, 1, gl.UNSIGNED_BYTE); };
    points(B.pos, B.col, B.sz, B.mk);
    useMask(P_PT, B.pm);
    gl.drawArrays(gl.POINTS, 0, G.N);
    useMask(P_PT, null);
    // what is lit: the line of descent at full strength (drawn thrice, slightly offset, for weight), the rest light
    if (focus) {
      const g = focus.geo;
      lines(P_LN);
      attr(P_LN, "p", g.lp, 2); attr(P_LN, "d", g.ld, 1);
      gl.uniform1f(P_LN.u.a, 0.28);
      if (g.n > g.ns) gl.drawArrays(gl.LINES, g.ns, g.n - g.ns);
      gl.uniform1f(P_LN.u.a, 0.95);
      if (g.ns) for (const off of [[0, 0], [0.7, 0], [0, 0.7]]) { gl.uniform2f(P_LN.u.ctr, ctr[0] + off[0] / cam.s, ctr[1] + off[1] / cam.s); gl.drawArrays(gl.LINES, 0, g.ns); }
      gl.useProgram(P_PT.p);
      gl.uniform1f(P_PT.u.ink, 1);
      gl.uniform1f(P_PT.u.a, cam.s >= READ_ZOOM ? 0.35 : 1);
      gl.uniform1f(P_PT.u.k, Math.max(2.4, Math.min(8, cam.s * 0.34)));
      points(g.pp, g.pc, g.ps, g.pk);
      gl.drawArrays(gl.POINTS, 0, g.np);
    }
    drawUnder(ctr);
    // Lettering is the expensive part of a frame (placing ~140 names without collisions).
    // While the map is moving, the last lettering is carried along by a GPU transform
    // instead of being re-placed every frame; it is re-placed when the motion settles,
    // or sooner if the zoom has drifted far enough that the old names would look wrong.
    const now = performance.now();
    const moving = !!(anim || glide) || now - lastInput < 140;
    const k = labCam ? cam.s / labCam.s : 1;
    if (moving && labCam && k > 0.8 && k < 1.25 && labCam.n < 24) {
      const tx = (labCam.ctr[0] - ctr[0]) * cam.s, ty = (labCam.ctr[1] - ctr[1]) * cam.s;
      lab.style.transform = `translate(${tx}px,${ty}px) scale(${k})`;
      labStale = true; labCam.n++;
    } else {
      if (lab.style.transform) lab.style.transform = "";
      drawLabels(ctr, labCam && Math.abs(k - 1) < 0.02);   // also when it comes to rest: nothing you were reading goes
      labCam = { ctr: ctr.slice(), s: cam.s, n: 0 };
      labStale = false;
    }
  }
  let lettered = new Set();   // what is named now: dragging along, a name stays until it leaves the screen
  let labCam = null, labStale = false, lastInput = 0;

  // ---- labels (no overlaps: a screen-space occupancy grid) -----------------------
  function eraLabel(y) { return y <= 0 ? (y === 0 ? "AD 1" : -y + " BC") : y >= 2000 ? "today" : String(y); }
  const T = (y) => -Math.log(2400 - Math.min(y, 2000));
  // a point's mark, lettered on the canvas (twin of the GL marks)
  function drawDot(x, y, r, i, alpha) {
    const k = G.mark[G.lang[i]], ink = `rgba(${INK},${alpha})`;
    ctx.fillStyle = k === 4 ? `rgba(${rgbOf(PALRGB[G.branch[i]])},${alpha})` : k === 1 ? `rgba(${PAPER},${alpha})` : ink;
    ctx.beginPath();
    if (k === 2) ctx.rect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6);
    else if (k === 3) { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); ctx.closePath(); }
    else ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (k === 1 || k === 4) { ctx.strokeStyle = ink; ctx.lineWidth = k === 1 ? 1.2 : 0.8; ctx.stroke(); }
  }
  // under the GL layer: a watercolour wash laid over each family's territory
  function drawUnder(ctr) {
    const uc = und.getContext("2d");
    uc.setTransform(DPR, 0, 0, DPR, 0, 0); uc.clearRect(0, 0, W, H);
    let n = 0;
    const far = Math.max(0, Math.min(1, (0.9 - cam.s) / 0.5));       // far out, each language group is one washed country
    if (far > 0) for (const g of G.regions) {
      const R = g.r * cam.s, cx = (g.x - ctr[0]) * cam.s + W / 2, cy = (g.y - ctr[1]) * cam.s + H / 2; if (cx + R < 0 || cx - R > W || cy + R < 0 || cy - R > H) continue;
      uc.beginPath(); uc.arc(cx, cy, R, 0, 7); uc.fillStyle = `rgba(${rgbOf(PALRGB[G.info.families.indexOf(g.name)])},${0.16 * far})`; uc.fill(); uc.strokeStyle = `rgba(${INK},${0.28 * far})`; uc.lineWidth = 0.7; uc.stroke();
    }
    for (const t of G.trees) {
      const R = t.R * cam.s; if (R < 14) continue;
      const cx = (t.x - ctr[0]) * cam.s + W / 2, cy = (t.y - ctr[1]) * cam.s + H / 2;
      if (cx + R < 0 || cx - R > W || cy + R < 0 || cy - R > H) continue;
      if (++n > 400) break;
      const rgb = rgbOf(PALRGB[G.meta[t.root * 2]]), g = uc.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.04);
      g.addColorStop(0, `rgba(${rgb},0.24)`); g.addColorStop(0.85, `rgba(${rgb},0.18)`); g.addColorStop(1, `rgba(${rgb},0)`);
      uc.fillStyle = g; uc.beginPath(); uc.arc(cx, cy, R * 1.04, 0, 7); uc.fill();
    }
  }
  function drawLabels(ctr, hold) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const sx = (x) => (x - ctr[0]) * cam.s + W / 2, sy = (y) => (y - ctr[1]) * cam.s + H / 2;
    const ink = INK, fam = FACE;
    const occ = new Map(); const CELL = 16;
    const free = (x0, y0, x1, y1) => {
      for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++)
        for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++) {
          const Lc = occ.get(gx * 4096 + gy); if (!Lc) continue;
          for (const r of Lc) if (r[0] < x1 && r[2] > x0 && r[1] < y1 && r[3] > y0) return false;
        }
      return true;
    };
    const take = (x0, y0, x1, y1) => {
      const r = [x0, y0, x1, y1];
      for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++)
        for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++) {
          const k = gx * 4096 + gy; let Lc = occ.get(k); if (!Lc) occ.set(k, (Lc = [])); Lc.push(r);
        }
    };
    // block UI-covered strips so labels never hide under the sheet / bar
    take(-1000, -1000, W + 1000, insets.top); take(-1000, H - insets.bottom, W + 1000, H + 1000); take(-1000, -1000, insets.left, H + 1000);
    if (focus) { const fx = sx(G.xy[focus.idx * 2]), fy = sy(G.xy[focus.idx * 2 + 1]); take(fx - 12, fy - 12, fx + 12, fy + 12); }
    // your walk this session: faint dashes between the points you've stood on
    if (trail && trail.length > 1) {
      ctx.save();
      ctx.setLineDash([3, 5]); ctx.lineWidth = 1.2;
      ctx.strokeStyle = `rgba(${ink},0.32)`;
      ctx.beginPath();
      trail.forEach((i, k) => { const x = sx(G.xy[i * 2]), y = sy(G.xy[i * 2 + 1]); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.stroke();
      ctx.restore();
    }
    // the family you're in: its centre, and the ring through the node you're on
    let hereR = -1, homeT = null;
    if (focus) homeT = G.treeOf.get(focus.root) || null;
    if (focus && homeT) {
      const t = homeT, i = focus.idx, cx = sx(t.x), cy = sy(t.y), x = sx(G.xy[i * 2]), y = sy(G.xy[i * 2 + 1]);
      const r = Math.hypot(x - cx, y - cy);
      if (r > 10) {
        hereR = r;
        ctx.save();
        ctx.strokeStyle = `rgba(${YOU},0.75)`; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
        const lang = G.info.langs[G.lang[i]], yr = G.info.eras[G.lang[i]];
        const txt = (lang + " · " + (yr >= 1990 ? "today" : "c. " + eraLabel(yr))).toUpperCase();
        ctx.font = `600 10px ${fam}`; ctx.textAlign = "left"; ctx.textBaseline = "bottom";
        const tw = ctx.measureText(txt).width;
        const a0 = Math.atan2(y - cy, x - cx), spots = [];
        for (let k = 0; k <= 12; k++) for (const sg of k ? [1, -1] : [1]) {
          const ang = a0 + Math.PI + sg * k * Math.PI / 12, px = cx + Math.cos(ang) * r, py = cy + Math.sin(ang) * r;
          spots.push([px - tw / 2, py + (Math.sin(ang) > 0 ? 13 : -3)]);
        }
        for (const [tx, ty] of spots) {
          if (tx < 6 || tx + tw > W - 6 || !free(tx - 3, ty - 12, tx + tw + 3, ty + 1)) continue;
          take(tx - 3, ty - 12, tx + tw + 3, ty + 1);
          ctx.lineWidth = 3; ctx.strokeStyle = HALO; ctx.lineJoin = "round";
          ctx.strokeText(txt, tx, ty); ctx.fillStyle = `rgba(${YOU},1)`; ctx.fillText(txt, tx, ty); break;
        }
        ctx.restore();
      }
    }
    // era rings of families big enough on screen (the axis of successions)
    if (cam.s > 1.2) {
      ctx.lineWidth = 1; ctx.textAlign = "left"; ctx.textBaseline = "bottom";
      const ERAS = [-2000, -1000, 0, 1000, 1500, 2000];
      // one rule: the family you're in (or, with nothing focused, the one nearest the
      // middle of the screen) always carries its years; every other family's rings stay bare
      const vis = [];
      for (const t of G.trees) {
        const R = t.R * cam.s; if (R < 70) continue;
        const cx = sx(t.x), cy = sy(t.y);
        if (cx + R < 0 || cx - R > W || cy + R < 0 || cy - R > H) continue;
        vis.push([t, R, cx, cy]);
      }
      let home = focus ? focus.root : -1;
      if (home < 0 || !vis.some((v) => v[0].root === home)) {
        let best = Infinity; const mx = insets.left + (W - insets.left - insets.right) / 2, my = insets.top + (H - insets.top - insets.bottom) / 2;
        for (const [t, R, cx, cy] of vis) { const d = Math.hypot(cx - mx, cy - my) / R; if (d < best) { best = d; home = t.root; } }
      }
      for (const [t, R, cx, cy] of vis) {
        const ry = G.info.eras[G.lang[t.root]];
        const strong = t.root === home;
        for (const y of ERAS) {
          if (y <= ry + 50) continue;
          const r = t.scale * (T(y) - T(ry)) * cam.s; if (r < 18) continue;
          ctx.strokeStyle = `rgba(${ink},${RINGED * (strong ? 1 : 0.45)})`; ctx.lineWidth = 0.9;
          ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
        }
        if (strong && focus) { // a graduated rule along the line of descent, every century
          const i = focus.idx, nx0 = sx(G.xy[i * 2]), ny0 = sy(G.xy[i * 2 + 1]);
          const a = Math.atan2(ny0 - cy, nx0 - cx), ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
          ctx.save(); ctx.strokeStyle = `rgba(${ink},0.9)`; ctx.fillStyle = `rgba(${ink},1)`; ctx.font = `10px ${fam}`; ctx.textAlign = "right"; ctx.textBaseline = "middle";
          const lit = focus.order.slice(0, 40).map((j) => [sx(G.xy[j * 2]), sy(G.xy[j * 2 + 1])]);   // a date never sits under a lit mark
          for (let y = Math.ceil((ry + 50) / 100) * 100; y <= 2000; y += 100) {
            const r = t.scale * (T(y) - T(ry)) * cam.s; if (r < 8) continue;
            const big = y % 500 === 0, x = cx + r * ux, yy = cy + r * uy, len = big ? 7 : 4;
            ctx.lineWidth = big ? 0.9 : 0.5; ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + len * px, yy + len * py); ctx.stroke();
            if (big && y < 2000) { const L = eraLabel(y), tw = ctx.measureText(L).width, tx = x + 10 * px, ty = yy + 10 * py; if (free(tx - tw - 5, ty - 6, tx + 5, ty + 6) && !lit.some(([lx, ly]) => lx > tx - tw - 12 && lx < tx + 12 && Math.abs(ly - ty) < 15)) { take(tx - tw - 5, ty - 6, tx + 5, ty + 6); ctx.lineWidth = 3; ctx.strokeStyle = HALO; ctx.strokeText(L, tx, ty); ctx.fillText(L, tx, ty); ctx.strokeStyle = `rgba(${ink},0.9)`; } }
          }
          ctx.restore();
        }
      }
    }
    // region names when zoomed out: across the middle of each group, wrapped, kept on the screen
    regionHits = [];
    {
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      for (const R of G.regions) {
        const rr = R.r * cam.s, open = opened(R); if (rr < 9 || (open ? rr > Math.max(Math.min(W, H) * 0.95, W > H ? W * 0.6 : 0) : cam.s >= 0.9)) continue;   // an open group keeps its name until you are deep inside it
        const cx = sx(R.x), cy = sy(R.y); if (cx + rr < 0 || cx - rr > W || cy + rr < insets.top || cy - rr > H - insets.bottom) continue;
        let words = R.name.toUpperCase().replace(/ & /g, "\u00a0& ").split(" "); const lines = [];
        let fs = Math.max(9, Math.min(17, rr * 0.13)), sp = fs * 0.2; const set = () => { ctx.font = fs + "px " + fam; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = sp + "px"; }; set();
        { let wide = Math.max(...words.map((w) => ctx.measureText(w).width)); const slim = () => words.some((w) => w.includes("-")) && wide > rr * 1.8; if (slim()) { words = words.flatMap((w) => { const k = w.lastIndexOf("-") + 1; return k ? [w.slice(0, k), w.slice(k)] : [w]; }); wide = Math.max(...words.map((w) => ctx.measureText(w).width)); }   // PROTO-INDO- / EUROPEAN
          if (wide > rr * 1.8 && fs > 9) { fs = Math.max(9, fs * rr * 1.8 / wide); sp = fs * 0.2; set(); } }   // set small enough to stay inside its own circle
        const room = Math.max(rr * 1.7, 40);
        for (const w of words) { const l = lines.length && lines[lines.length - 1] + " " + w; if (l && ctx.measureText(l).width <= room) lines[lines.length - 1] = l; else lines.push(w); }
        const w = Math.max(...lines.map((l) => ctx.measureText(l).width)), h = lines.length * fs * 1.25;
        let x = Math.max(w / 2 + 6, Math.min(W - w / 2 - 6, cx)), y0 = Math.max(insets.top + h / 2 + 6, Math.min(H - insets.bottom - h / 2 - 6, open ? cy - rr - h / 2 - 4 : cy));   // an open group's name stands above it, off its families
        const over = (x, v) => G.regions.some((Q) => Q !== R && Math.hypot(Math.max(0, Math.abs(sx(Q.x) - x) - w / 2), Math.max(0, Math.abs(sy(Q.y) - v) - h / 2)) < Q.r * cam.s - 2);
        let inside = null; if (open && over(x, y0)) { const x1 = [0.12, 0.24, 0.36, 0.48].flatMap((d) => [x - d * w, x + d * w]).find((q) => q > w / 2 + 6 && q < W - w / 2 - 6 && !over(q, y0)); if (x1 != null) x = x1; else { const dip = rr * rr - (w / 2 + 4) ** 2; if (dip < 0) inside = [[cx, cy]]; else { const lo = Math.max(insets.top + h / 2 + 6, cy - Math.sqrt(dip) + h / 2 + 4), hi = Math.min(H - insets.bottom - h / 2 - 6, cy + Math.sqrt(dip) - h / 2 - 4); inside = [0, 0.15, 0.3, 0.5, 0.75, 1].map((k) => lo + (hi - lo) * k).flatMap((v) => { const half = Math.sqrt(Math.max(0, rr * rr - (Math.abs(v - cy) + h / 2) ** 2)) - w / 2; const a = Math.max(w / 2 + 6, cx - half), b = Math.min(W - w / 2 - 6, cx + half); return half < 0 || a > b || hi < lo ? [] : [[Math.max(a, Math.min(b, cx)), v]]; }); }
          const at = inside.find(([p, q]) => !over(p, q)); if (!at) continue; [x, y0] = at; } }   // to one side, off its neighbours; no room there: inside, at the top of its own ground
        if (!inside && (Math.abs(x - cx) > rr || Math.abs(y0 - cy) > rr + h)) continue;
        // beside its own middle if a bigger group's name is there already
        const y = (open ? [y0] : [y0, y0 - h * 1.1, y0 + h * 1.1]).find((v) => Math.hypot(x - cx, v - cy) <= rr + (open ? h : 0) && free(x - w / 2 - 4, v - h / 2 - 3, x + w / 2 + 4, v + h / 2 + 3) && (open || !over(x, v))); if (y == null) continue;   // and never on somebody else's ground
        take(x - w / 2 - 4, y - h / 2, x + w / 2 + 4, y + h / 2);
        regionHits.push([x - w / 2 - 6, y - h / 2 - 6, x + w / 2 + 6, y + h / 2 + 6, R]);
        ctx.lineWidth = 3.5; ctx.strokeStyle = HALO; ctx.lineJoin = "round"; ctx.fillStyle = `rgba(${ink},${open ? 0.85 : 0.85 - Math.max(0, cam.s - 0.5)})`;
        lines.forEach((l, k) => { const ly = y - h / 2 + (k + 0.5) * fs * 1.25; ctx.strokeText(l, x + sp / 2, ly); ctx.fillText(l, x + sp / 2, ly); });
      }
      // the whole chart on a low screen: a group too small to hold its name has it beside it, on the outer side
      if (cam.s < fitScale() * 1.15) { const mx = sx(cam.x), my = sy(cam.y), named = new Set(regionHits.map((h) => h[4])); ctx.font = "9px " + fam; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = "1.2px";
        for (const R of G.regions) { if (named.has(R)) continue; const rr = R.r * cam.s, cx = sx(R.x), cy = sy(R.y), t = R.name.toUpperCase(), w = ctx.measureText(t).width, right = cx >= mx, on = (x, v) => G.regions.some((Q) => Math.hypot(Math.max(0, Math.abs(sx(Q.x) - x) - w / 2), Math.max(0, Math.abs(sy(Q.y) - v) - 5)) < Q.r * cam.s + (Q === R ? -1 : 5));
          const spot = [0, -0.5, 0.5, -0.85, 0.85].map((k) => [cx + (right ? 1 : -1) * (Math.sqrt(1 - k * k) * rr + 6 + w / 2), cy + k * rr]).concat([[cx, cy - rr - 9], [cx, cy + rr + 9]]).find(([x, v]) => x - w / 2 > 6 && x + w / 2 < W - 6 && !on(x, v) && free(x - w / 2 - 3, v - 7, x + w / 2 + 3, v + 7)); if (!spot) continue;
          const [x, y] = spot; take(x - w / 2 - 3, y - 7, x + w / 2 + 3, y + 7); regionHits.push([x - w / 2 - 6, y - 10, x + w / 2 + 6, y + 10, R]); ctx.lineWidth = 3; ctx.strokeStyle = HALO; ctx.fillStyle = `rgba(${ink},0.8)`; ctx.strokeText(t, x, y); ctx.fillText(t, x, y); } }
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = "0px";
    }
    // node labels
    // far out only families are named, the biggest first; closer in, the words themselves, living ones before older forms
    const near = cam.s >= 1.2, minS = cam.s < 2 ? 40 : 0;
    const cand = [], heads = new Map();
    const famT = focus && G.tree ? G.tree[focus.idx] : -1; // the family you're in is lettered in full, however small its words
    const lit = focus ? focus.order.slice().sort((a, b) => (a === focus.idx ? -1 : b === focus.idx ? 1 : G.stepLit(a) - G.stepLit(b))) : [];   // the ends of a line find room before what lies between
    for (const i of lit) cand.push(i);
    const alive = (i) => (G.bit[G.lang[i]] & ~hideBits & 15 ? 50 : 0) + G.emph[i] * SHRINK[G.step[i]];
    const wx0 = ctr[0] - W / 2 / cam.s, wx1 = ctr[0] + W / 2 / cam.s, wy0 = ctr[1] - H / 2 / cam.s, wy1 = ctr[1] + H / 2 / cam.s;
    const cells = ((wx1 - wx0) / G.cell) * ((wy1 - wy0) / G.cell);
    for (const t of G.trees) {                 // (info.trees comes biggest first)
      const R = t.R * cam.s; if (R < (W < 500 ? 5 : 6)) continue;
      if (t.x + t.R < wx0 || t.x - t.R > wx1 || t.y + t.R < wy0 || t.y - t.R > wy1) continue;
      heads.set(t.root, R); cand.push(t.root);
    }
    if (near && cells < 60000) {
      const pool = [];
      const cx0 = Math.max(0, Math.floor((wx0 - G.gx0) / G.cell)), cx1 = Math.min(G.gw - 1, Math.floor((wx1 - G.gx0) / G.cell));
      const cy0 = Math.max(0, Math.floor((wy0 - G.gy0) / G.cell)), cy1 = Math.min(G.gh - 1, Math.floor((wy1 - G.gy0) / G.cell));
      for (let gy = cy0; gy <= cy1; gy++) for (let gx = cx0; gx <= cx1; gx++) {
        const c = gx + gy * G.gw;
        for (let k = G.cellStart[c]; k < G.cellStart[c + 1]; k++) { const i = G.cellItems[k]; if (alive(i) >= minS + (G.bit[G.lang[i]] ? 25 : 30) * (minS > 0) || (famT >= 0 && G.tree[i] === famT)) pool.push(i); }
      }
      const fb = (i) => (famT >= 0 && G.tree[i] === famT ? 1e6 : 0) + alive(i);
      pool.sort((a, b) => fb(b) - fb(a));
      for (const i of pool) cand.push(i);
    }
    const max = W < 500 ? 140 : 320;
    const FS = W >= 1100 ? 1.3 : W >= 700 ? 1.15 : 1; // roomy screens letter bigger
    let placed = 0;
    labelHits = [];
    const seen = new Set();
    const texts = []; // names are drawn after every dot, so a dot never sits on top of a name
    ctx.textBaseline = "middle"; ctx.textAlign = "left";
    // a family's name: its familiar word, its oldest form beneath. Read close, the two change places.
    const headLabel = (i, x, y, R) => {
      const j = nameOf(i), own = G.labels[i], word = j >= 0 && G.labels[j] !== own ? G.labels[j] : "", old = !(G.bit[G.lang[i]] > 0), inside = R > 130 * FS;
      if (!word && !near && !(G.bit[G.lang[i]] > 0)) return false;     // no living word to go by: wait until you are close
      const f1 = (inside ? 12.5 : Math.max(11, Math.min(19, 9 + R * 0.13))) * FS, f2 = Math.max(10, f1 * (inside ? 0.88 : 0.74));
      const A = inside && word ? own : word || own, B = word && (inside || R > 20) ? (inside ? word : own) : "", itA = A === own && old, itB = B === own && old;
      const font = (it, s) => (it ? "italic " : "") + s + "px " + fam;
      ctx.letterSpacing = "0.01px"; ctx.font = font(itA, f1); const w1 = ctx.measureText(A).width; ctx.font = font(itB, f2); const w2 = B ? ctx.measureText(B).width : 0;
      const w = Math.max(w1, w2), h = f1 * 1.15 + (B ? f2 * 1.1 : 0), air = near ? 2 : 5, up = near ? Math.max(5, Math.min(12, (1 + G.emph[i] / 40) * Math.min(7, cam.s * 0.3) * 0.5 + 2)) : 0;
      // centred on the family; close in, it stands clear of the mark at the centre
      const spots = up ? [[x - w / 2, y - up - h], [x - w / 2, y + up], [x + up + 2, y - h / 2], [x - up - 2 - w, y - h / 2]] : [[x - w / 2, y - h / 2]];
      if (x > 0 && x < W && w < W - 8) for (const s of spots) s[0] = Math.max(4, Math.min(W - 4 - w, s[0]));   // its family is on the screen: so is all of its name
      const s = spots.find((s) => free(s[0] - air, s[1] - air / 2, s[0] + w + air, s[1] + h + air / 2)); if (!s) return false;
      take(s[0] - air, s[1] - air / 2, s[0] + w + air, s[1] + h + air / 2); if (up) take(x - 4, y - 4, x + 4, y + 4);
      labelHits.push([s[0] - 6, s[1] - 5, s[0] + w + 6, s[1] + h + 5, i]);
      const a = focus ? 0.62 : 1;
      if (cam.s >= READ_ZOOM) drawDot(x, y, Math.max(2, up - 3), i, a);
      texts.push([font(itA, f1), A, s[0] + (w - w1) / 2, s[1] + f1 * 0.58, `rgba(${ink},${a})`]);
      if (B) texts.push([font(itB, f2), B, s[0] + (w - w2) / 2, s[1] + f1 * 1.15 + f2 * 0.5, `rgba(${ink},${0.68 * a})`]);
      return true;
    };
    if (focus) for (let i = G.parent[focus.idx], n = 0; i >= 0 && n < 40; i = G.parent[i], n++) { const x = sx(G.xy[i * 2]), y = sy(G.xy[i * 2 + 1]), r = Math.max(1.5, Math.min(24, (1 + G.emph[i] * SHRINK[G.stepLit(i)] / 40) * Math.max(2.4, Math.min(8, cam.s * 0.34))) * 0.43); if (x > 0 && x < W && y > 0 && y < H) take(x - r, y - r, x + r, y + r); }   // no name over a mark on the line of descent
    const keep = hold ? cand.filter((i, n) => n < lit.length || lettered.has(i)) : [], now = new Set();
    for (const i of hold ? keep.concat(cand) : cand) {
      if (placed >= max) break;
      if (seen.has(i)) continue; seen.add(i);
      const x = sx(G.xy[i * 2]), y = sy(G.xy[i * 2 + 1]);
      if (x < -40 || x > W + 40 || y < -20 || y > H + 20) continue;
      const isLit = focus && focus.lit.has(i);
      if (!isLit && G.quiet(i)) continue;
      if (!isLit && !shown(i)) continue;
      const isWord = G.bit[G.lang[i]] > 0;          // the four languages upright, every older form in italic
      const big = isLit && i === focus.idx;
      if (!isLit && G.names.has(i)) { if (headLabel(i, x, y, heads.get(i) || 0)) { placed++; now.add(i); } continue; }
      const st = big ? 0 : isLit ? G.stepLit(i) : G.step[i]; if (st === 2 && !isLit && cam.s < CLOSE) continue;
      const fs = big ? 15 * FS : (isLit ? 12.5 : Math.min(13, 10.5 + G.emph[i] / 70)) * FS * [1, 0.92, 0.84][st];
      const txt = G.labels[i];
      ctx.letterSpacing = "0.01px";   // any spacing at all switches off the italic's swash ligatures, which garble old spellings
      ctx.font = (big ? "700 " : isWord ? "" : "italic ") + fs + "px " + fam;
      const w = ctx.measureText(txt).width;
      const dot = Math.max(1, Math.min(24, (1 + (big ? G.emph[i] : G.emph[i] * SHRINK[st]) / 40) * (isLit ? Math.max(2.4, Math.min(8, cam.s * 0.34)) : Math.max(0.9, Math.min(7, cam.s * 0.3)))));
      const dr = Math.max(1.5, dot * 0.43), pr = Math.max(big ? 15 : 4, dr + 3);   // a name never sits under a dot, and vice versa
      // try right, then left, then above
      const spots = [[x + pr, y - fs / 2 - 1, x + pr + w, y + fs / 2 + 1], [x - pr - w, y - fs / 2 - 1, x - pr, y + fs / 2 + 1], [x - w / 2, y - pr - fs - 1, x + w / 2, y - pr]];
      // a lit word is never cut by the edge of the screen: it moves to where it fits, above or below its dot if need be
      if (isLit && w < W - 8) { const x0 = Math.max(4, Math.min(W - 4 - w, x - w / 2)); spots.push([x0, y - pr - fs - 1, x0 + w, y - pr], [x0, y + pr, x0 + w, y + pr + fs + 1]); for (let k = spots.length - 1; k >= 0; k--) if (spots[k][0] < 3 || spots[k][2] > W - 3) spots.splice(k, 1); }
      if (!isLit && x > 0 && x < W && w < W - 8) { const x0 = Math.max(4, Math.min(W - 4 - w, x - w / 2)); if (w >= W / 2) spots.push([x0, y - pr - fs - 1, x0 + w, y - pr], [x0, y + pr, x0 + w, y + pr + fs + 1]); const whole = spots.filter((s) => s[0] >= 3 && s[2] <= W - 3); if (whole.length) spots.splice(0, spots.length, ...whole); }   // nor is any word cut whose dot is on the screen
      let ok = null;
      if (cam.s >= READ_ZOOM && !isLit && !free(x - dr, y - dr, x + dr, y + dr)) continue;
      for (const s of spots) if (free(s[0], s[1], s[2], s[3])) { ok = s; break; }
      if (!ok) continue;
      take(ok[0] - 2, ok[1], ok[2] + 2, ok[3]);
      take(x - pr, y - pr, x + pr, y + pr);
      labelHits.push([ok[0] - 4, ok[1] - 4, ok[2] + 4, ok[3] + 4, i]);
      const a = (focus && !isLit ? 0.62 : 1) * (G.affix[i] && !isLit ? 0.6 : 1) * (isLit ? [1, 0.86, 0.72] : [1, 0.74, 0.52])[st];   // on your word's line the steps between stay clearer than the words around it
      if (cam.s >= READ_ZOOM) drawDot(x, y, dr, i, isLit ? 1 : a); // a named dot at full strength
      texts.push([ctx.font, txt, ok[0], (ok[1] + ok[3]) / 2, `rgba(${ink},${a})`]);
      placed++; now.add(i);
      // up close the map reads like the dictionary: a one-line meaning under the label
      if (!focus && cam.s > GLOSS_ZOOM && placed < 60 && !st) {
        const g = glossOf(i);
        if (g) {
          ctx.font = "italic 11px " + fam;
          // whole words only, and never over the edge of the screen: it moves left under its word, or is said shorter
          let gt = g.length > 54 ? g.slice(0, 53).replace(/[\s,;:(]+\S*$/, "") + "…" : g, gw = ctx.measureText(gt).width; const most = Math.min(W - 12, W * 0.62);
          while (gw > most && /\s/.test(gt)) { gt = gt.replace(/[\s,;:(]+\S*$/, "") + "…"; gw = ctx.measureText(gt).width; }
          const gx = Math.max(6, Math.min(ok[0], W - 6 - gw)), gy = ok[3] + 2;
          if (free(gx, gy, gx + gw, gy + 13)) {
            take(gx, gy, gx + gw, gy + 13);
            texts.push([ctx.font, gt, gx, gy + 6.5, `rgba(${ink},${0.62 * a})`]);
          }
        }
      }
    }
    lettered = now;
    // a soft halo keeps text legible over dots and lines
    ctx.lineWidth = 3; ctx.strokeStyle = HALO; ctx.lineJoin = "round";
    for (const [f, t, x, y, col] of texts) { ctx.font = f; ctx.strokeText(t, x, y); ctx.fillStyle = col; ctx.fillText(t, x, y); }
    // search matches, circled where they live; an arrow points to the first when it is off the screen
    ctx.strokeStyle = ctx.fillStyle = `rgba(${YOU},0.9)`;
    (marks || []).slice(0, 12).forEach((m, k) => {
      const top = insets.top + 10, bot = H - insets.bottom - 10, x = sx(G.xy[m * 2]), y = sy(G.xy[m * 2 + 1]);
      if (x > 8 && x < W - 8 && y > top && y < bot) { ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.stroke(); }
      else if (!k) {
        const cx = W / 2, cy = (top + bot) / 2, dx = x - cx, dy = y - cy, r = Math.min((W / 2 - 18) / Math.abs(dx || 1e-6), ((bot - top) / 2 - 18) / Math.abs(dy || 1e-6));
        ctx.save(); ctx.translate(cx + dx * r, cy + dy * r); ctx.rotate(Math.atan2(dy, dx));
        ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-6, -6); ctx.lineTo(-3, 0); ctx.lineTo(-6, 6); ctx.closePath(); ctx.fill(); ctx.restore();
      }
    });
    if (focus) { // where you are standing: a double ring
      const x = sx(G.xy[focus.idx * 2]), y = sy(G.xy[focus.idx * 2 + 1]);
      ctx.strokeStyle = `rgba(${YOU},1)`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 10, 0, 7); ctx.stroke();
      ctx.lineWidth = 0.8; ctx.beginPath(); ctx.arc(x, y, 14, 0, 7); ctx.stroke();
    }
  }

  // the word a family goes by: English if it is shown and has one, else the next language shown
  function nameOf(root) { const n = G.names.get(root); if (n) for (let k = 0; k < 4; k++) if (n[k] >= 0 && !(hideBits & (1 << k))) return n[k]; return -1; }

  // glosses come from the per-node detail chunks; fetched on demand, drawn when they land
  const GLOSS_ZOOM = 9;
  const OPT = { showQuiet: false };
  const READ_ZOOM = 2; // from here every node is a label candidate
  function glossOf(i) {
    const c = Math.floor(i / G.info.chunk);
    const m = G.chunkData && G.chunkData.get(c);
    if (!m) {
      if (!glossWant.has(c) && glossWant.size < 400) { glossWant.add(c); RM.details(i).then(() => { dirty = true; }); }
      return null;
    }
    const d = m[i];
    return d ? d.sd || d.g || null : null;
  }

  // ---- camera ------------------------------------------------------------------------
  function frame() {
    if (anim) {
      const t = Math.min(1, (performance.now() - anim.t0) / anim.dur);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      cam.x = anim.x0 + (anim.x1 - anim.x0) * e; cam.y = anim.y0 + (anim.y1 - anim.y0) * e;
      // zoom along log space, dipping out when travelling far (keeps context)
      const ls = Math.log(anim.s0) + (Math.log(anim.s1) - Math.log(anim.s0)) * e - anim.dip * Math.sin(Math.PI * e);
      cam.s = Math.exp(ls);
      dirty = true;
      if (t >= 1) { const d = anim.done; anim = null; if (d) d(); }
    }
    if (glide) {
      const now = performance.now(), dt = Math.min(40, now - glide.t); glide.t = now;
      cam.x -= (glide.vx * dt) / cam.s; cam.y -= (glide.vy * dt) / cam.s; hold();
      const k = Math.exp(-dt / 330); glide.vx *= k; glide.vy *= k; // the same friction a phone list uses
      dirty = true;
      if (Math.hypot(glide.vx, glide.vy) < 0.015) { glide = null; if (onInteract) onInteract(false); }
    }
    if (!viewport) for (const k in aim) if (insets[k] !== aim[k]) { insets[k] += (aim[k] - insets[k]) * 0.22; if (Math.abs(aim[k] - insets[k]) < 0.5) insets[k] = aim[k]; dirty = true; }
    if (labStale && !anim && !glide && performance.now() - lastInput >= 140) dirty = true; // motion settled: letter afresh
    if (dirty) { dirty = false; draw(); if (onDraw) onDraw(); }
    requestAnimationFrame(frame);
  }
  function flyTo(x, y, s, dur) {
    if (reduced()) dur = 0;
    const dist = Math.hypot(x - cam.x, y - cam.y) * Math.min(cam.s, s);
    const dip = dist > Math.max(W, H) * 1.5 ? Math.min(3, Math.log(dist / Math.max(W, H))) : 0;
    if (anim && anim.done) anim.done(); // a newer flight supersedes the old one
    let done; const p = new Promise((r) => (done = r));
    anim = { t0: performance.now(), dur: dur == null ? 1100 : dur, x0: cam.x, y0: cam.y, s0: cam.s, x1: x, y1: y, s1: s, dip, done };
    if (!anim.dur) { cam.x = x; cam.y = y; cam.s = s; anim = null; done(); }
    dirty = true;
    return p;
  }
  // the map can't be flung off the screen or shrunk to a dot
  function hold() {
    cam.s = Math.max(fitScale() * 0.7, Math.min(80, cam.s));
    const p = within(cam.x, cam.y, cam.s); cam.x = p[0]; cam.y = p[1];
  }
  // the further out, the nearer the middle: with the whole chart in view there is nowhere else to go
  function within(x, y, s) {
    const far = Math.hypot(x, y), lim = focus ? G.info.dust.outer : G.info.radius * Math.max(0.12, Math.min(1, 1.25 - fitScale() / s));
    return far > lim ? [x * lim / far, y * lim / far] : [x, y];
  }
  function fitScale() { return Math.min(W - aim.left - aim.right, H - aim.top - aim.bottom) / (2 * G.info.radius) * 0.98; }

  // ---- interaction ------------------------------------------------------------------------
  function toWorld(px, py) {
    const ctr = [cam.x + (insets.right - insets.left) / 2 / cam.s, cam.y + (insets.bottom - insets.top) / 2 / cam.s];
    return [(px - W / 2) / cam.s + ctr[0], (py - H / 2) / cam.s + ctr[1]];
  }
  function pick(px, py) {
    if (viewport && (py < insets.top || py > H - insets.bottom)) return -1;
    // a word's label is as tappable as its dot (labels are the big targets on a phone)
    for (let k = labelHits.length - 1; k >= 0; k--) {
      const h = labelHits[k];
      if (px >= h[0] && px <= h[2] && py >= h[1] && py <= h[3]) return h[4];
    }
    const [wx, wy] = toWorld(px, py);
    const rad = 22 / cam.s;
    let best = -1, bd = Infinity;
    const cx0 = Math.max(0, Math.floor((wx - rad - G.gx0) / G.cell)), cx1 = Math.min(G.gw - 1, Math.floor((wx + rad - G.gx0) / G.cell));
    const cy0 = Math.max(0, Math.floor((wy - rad - G.gy0) / G.cell)), cy1 = Math.min(G.gh - 1, Math.floor((wy + rad - G.gy0) / G.cell));
    if ((cx1 - cx0) * (cy1 - cy0) > 40000) return -1;
    for (let gy = cy0; gy <= cy1; gy++) for (let gx = cx0; gx <= cx1; gx++) {
      const c = gx + gy * G.gw;
      for (let k = G.cellStart[c]; k < G.cellStart[c + 1]; k++) {
        const i = G.cellItems[k];
        if (G.quiet(i) && !(focus && focus.lit.has(i))) continue;
        if (!shown(i) && !(focus && focus.lit.has(i))) continue;
        // bigger dots are easier to hit
        const d = Math.hypot(G.xy[i * 2] - wx, G.xy[i * 2 + 1] - wy) - (G.emph[i] / 400) * rad;
        if (d < bd) { bd = d; best = i; }
      }
    }
    return bd < rad ? best : -1;
  }
  // what a tap means depends on how close you are: far out it goes into a language group, then a family; a word opens
  // only once its family is large enough to read. → { word } | { family: root } | { region } | null (nothing there)
  // a language group is open once it takes up most of the room there is (frameRegion fits it at 0.475); from then on a tap means a family in it
  const opened = (R) => cam.s > fitScale() * 1.12 && R.r * cam.s >= Math.min(W - insets.left - insets.right, H - insets.top - insets.bottom) * 0.36;
  const READABLE = 62;                             // a family's radius on the screen, in px, from which its words can be told apart
  function at(px, py) {
    const inside = (h) => px >= h[0] && px <= h[2] && py >= h[1] && py <= h[3], [wx, wy] = toWorld(px, py);
    const famOf = (i) => { const t = G.treeOf.get(G.tree[i]); return t && t.R * cam.s < READABLE && !(focus && focus.lit.has(i) && cam.s > 2) ? { family: t.root } : { word: i }; };
    for (let k = labelHits.length - 1; k >= 0; k--) if (inside(labelHits[k])) return famOf(labelHits[k][4]);
    const on = G.regions.find((g) => Math.hypot(g.x - wx, g.y - wy) < g.r); let title = null;
    for (const h of regionHits) if (inside(h) && opened(h[4])) { if (on !== h[4]) return { region: h[4] }; title = { region: h[4] }; }   // an open group's own title; where it lies over the group, what is under it comes first
    if (!title) for (const h of regionHits) if (inside(h) && (!on || on === h[4])) return { region: h[4] };
    if (cam.s < 1.2) {
      const G0 = G.regions.find((g) => Math.hypot(g.x - wx, g.y - wy) < g.r + 6 / cam.s);
      if (G0 && !opened(G0)) return { region: G0 };
      let best = null, bd = 14; for (const t of G.trees) { if (hideBits && nameOf(t.root) < 0) continue; const d = (Math.hypot(t.x - wx, t.y - wy) - t.R) * cam.s; if (d < bd) { bd = d; best = t; if (d < 0) break; } }
      return best ? { family: best.root } : title;
    }
    const i = pick(px, py); return i >= 0 ? famOf(i) : null;
  }
  function bindInput() {
    const pts = new Map();
    let tapped = { t: -1e9, x: 0, y: 0, hit: false };
    let start = null, pinch = null, moved = false, pinched = false, samples = [], spent = false;   // spent: this touch stopped a trace or a sliding map, and is nothing else
    lab.parentElement.addEventListener("pointerdown", (e) => {
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) {}
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (anim && anim.done) anim.done();
      anim = null;
      if (pts.size === 1) { samples = []; pinched = false; spent = false; }
      if (glide) { glide = null; spent = true; if (onInteract) onInteract(false); } // a touch catches the sliding map, and is no tap
      if (focus && focus.tracing) { spent = true; traceToken++; const i = focus.idx; RM.focus(chainEnd(i), { fly: false }); }
      if (pts.size === 1) { start = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, t: performance.now() }; moved = false; }
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: cam.s, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], w: toWorld((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) };
        if (!moved && onInteract) onInteract(true);
        moved = true;
      }
    });
    lab.parentElement.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      lastInput = performance.now();
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size >= 2 && pinch) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        pinched = true;
        cam.s = Math.max(fitScale() * 0.7, Math.min(80, pinch.s * d / pinch.d));
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const w = toWorld(mid[0], mid[1]);
        cam.x += pinch.w[0] - w[0]; cam.y += pinch.w[1] - w[1]; hold();
        dirty = true;
      } else if (start) {
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        if (Math.abs(dx) + Math.abs(dy) > 6) { if (!moved && onInteract) onInteract(true); moved = true; }
        cam.x = start.cx - dx / cam.s; cam.y = start.cy - dy / cam.s; hold();
        const now = performance.now(); samples.push([now, e.clientX, e.clientY]);
        while (samples.length > 2 && now - samples[0][0] > 100) samples.shift();
        dirty = true;
      }
    });
    const up = (e) => {
      const was = pts.has(e.pointerId);
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (pts.size === 0 && moved) {
        // a flick: carry on in that direction at the release speed, then ease to a stop
        const now = performance.now(), last = samples[samples.length - 1], first = samples[0];
        let v = null;
        if (!pinched && last && first && last !== first && now - last[0] < 60) {
          const dt = Math.max(16, last[0] - first[0]);
          v = [(last[1] - first[1]) / dt, (last[2] - first[2]) / dt];
        }
        const reduce = reduced();
        if (v && Math.hypot(v[0], v[1]) > 0.3 && !reduce) { const cap = 4.5, sp = Math.hypot(v[0], v[1]), f = sp > cap ? cap / sp : 1; glide = { vx: v[0] * f, vy: v[1] * f, t: now }; dirty = true; }
        else if (onInteract) onInteract(false);
        samples = [];
      }
      if (pts.size === 1) { const [p] = [...pts.values()]; start = { x: p[0], y: p[1], cx: cam.x, cy: cam.y, t: performance.now() }; return; }
      if (spent) { start = null; if (e.type === "pointerup") { const r = glc.getBoundingClientRect(); tapped = { t: performance.now(), x: e.clientX - r.left, y: e.clientY - r.top, hit: true }; } return; }   // nor is a second tap straight after it
      if (was && start && !moved && performance.now() - start.t < 450 && e.type === "pointerup") {
        if (labStale) { lastInput = 0; draw(); } // names still riding a transform: place them before hit-testing
        const r = glc.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top, now = performance.now(), twice = now - tapped.t < 350 && Math.hypot(x - tapped.x, y - tapped.y) < 24;
        tapped = { t: now, x, y, hit: twice ? tapped.hit : false };
        if (!twice && !(viewport && (y < insets.top || y > H - insets.bottom))) { const hit = at(x, y); tapped.hit = !!hit; if (onTap) onTap(hit); }
      }
      start = null;
    };
    lab.parentElement.addEventListener("pointerup", up); lab.parentElement.addEventListener("pointercancel", up);
    // Trackpad: a two-finger slide moves the map, a pinch (the browser sends it as a wheel with
    // ctrlKey) or ⌘/Ctrl + scroll zooms. A mouse wheel (line-stepped deltas) zooms, as before.
    let wheelT = 0;
    RM.wheel = function (e) {
      if (!G) return;
      lastInput = performance.now();
      if (glide) glide = null;
      if (onInteract) { if (!wheelT) onInteract(true); clearTimeout(wheelT); wheelT = setTimeout(() => { wheelT = 0; onInteract(false); }, 450); }
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      // Chrome and Safari give a mouse wheel's notches in pixels too; there the old measure counts 120 to a notch, for a trackpad three to a pixel
      const notch = e.deltaMode === 0 && !e.ctrlKey && !e.deltaX && e.wheelDeltaY && e.wheelDeltaY % 120 === 0 && Math.abs(e.wheelDeltaY + 3 * e.deltaY) > 1 ? -e.wheelDeltaY / 120 : 0;
      const dx = e.deltaX * unit, dy = notch ? notch * 100 : e.deltaY * unit;
      if (e.ctrlKey || e.metaKey || e.deltaMode !== 0 || notch) {
        const r = glc.getBoundingClientRect();
        const px = e.clientX - r.left, py = e.clientY - r.top;
        const before = toWorld(px, py);
        const k = e.ctrlKey && e.deltaMode === 0 ? 0.01 : 0.0016;   // pinch deltas are small
        cam.s = Math.max(fitScale() * 0.7, Math.min(80, cam.s * Math.exp(-dy * k)));
        const after = toWorld(px, py);
        cam.x += before[0] - after[0]; cam.y += before[1] - after[1];
      } else {
        cam.x += dx / cam.s; cam.y += dy / cam.s;
      }
      hold();
      if (anim && anim.done) anim.done();
      anim = null; dirty = true;
    };
    lab.parentElement.addEventListener("wheel", (e) => { e.preventDefault(); RM.wheel(e); }, { passive: false });
    lab.parentElement.addEventListener("dblclick", (e) => {
      if (tapped.hit) return;                    // the first tap already went somewhere
      const r = glc.getBoundingClientRect();
      const [wx, wy] = toWorld(e.clientX - r.left, e.clientY - r.top);
      flyTo(wx, wy, Math.min(80, cam.s * 2.2), 450);
    });
  }

  function resize() {
    const r = glc.parentElement.getBoundingClientRect();
    if (r.width === W && r.height === H) return;
    // on the whole-map view, keep the whole map framed when the screen changes shape
    const wasFit = G && !focus && !anim && W > 0 && Math.abs(cam.s - fitScale()) < 1e-6 * cam.s + 1e-9;
    W = r.width; H = r.height;
    if (wasFit) cam.s = fitScale();
    for (const c of [und, glc, lab].filter(Boolean)) { c.width = Math.round(W * DPR); c.height = Math.round(H * DPR); c.style.width = W + "px"; c.style.height = H + "px"; }
    dirty = true;
  }

  // ---- focus ------------------------------------------------------------------------------
  function upAll(i) { const out = []; if (G.parent[i] >= 0) out.push(G.parent[i]); const c = G.crossUp.get(i); if (c) for (const p of c) out.push(p); return out; }
  function downAll(i) { const out = []; for (let k = G.kidStart[i]; k < G.kidStart[i + 1]; k++) out.push(G.kids[k]); const c = G.crossDown.get(i); if (c) for (const x of c) out.push(x); return out; }
  RM.lineage = function (i) { const out = []; let x = G.parent[i]; while (x >= 0 && out.length < 40) { out.push(x); x = G.parent[x]; } return out; };

  function buildFocus(idx, extra) {
    const lit = new Set([idx]); const order = [idx];
    const strong = [], weak = [];   // the line of descent; everything else it touches
    const add = (i) => { if (!lit.has(i)) { lit.add(i); order.push(i); } };
    // ancestors (every route), nearest first
    const q = [idx]; const seenA = new Set([idx]);
    while (q.length && seenA.size < 200) {
      const x = q.shift();
      for (const p of upAll(x)) {
        (G.parent[x] === p ? strong : weak).push([x, p, G.parent[x] === p && borrowed(x)]);
        if (!seenA.has(p)) { seenA.add(p); add(p); q.push(p); }
      }
    }
    // what grew out of it (one generation; more for ancestors)
    const kids = downAll(idx);
    const isWord = G.bit[G.lang[idx]] > 0;
    for (const k of kids.slice(0, isWord ? 60 : 120)) { weak.push([k, idx, G.parent[k] === idx && borrowed(k)]); add(k); }
    if (!isWord) for (const k of kids.slice(0, 40)) for (const g of downAll(k).slice(0, 20)) { weak.push([g, k, G.parent[g] === k && borrowed(g)]); add(g); }
    if (extra) for (const e of extra) { strong.push([e[0], e[1]]); add(e[0]); add(e[1]); }
    let root = idx; while (G.parent[root] >= 0) root = G.parent[root];
    // a tie to a family elsewhere on the map is a short stub pointing its way, not a line across everything between
    const here = G.treeOf.get(root), stub = here ? Math.max(3, here.R * 0.22) : 3;
    for (const w of weak) { const a = G.tree[w[0]] === root, b = G.tree[w[1]] === root; if (G.tree[w[0]] !== G.tree[w[1]] && span(w[0], w[1]) > stub * 3) { w[3] = stub; w[4] = b && !a; } }
    return { idx, lit, order, geo: litGeo(strong, weak, order, idx), root, extra: extra || null };
  }

  // ---- tracing a line of descent (the search flight) -----------------------------
  // Frame the whole lineage, light it one generation at a time from the oldest
  // ancestor down to the word, then settle on the word. Any touch skips ahead.
  let traceToken = 0;
  function pathFocus(list) {
    const segs = [];
    for (let k = 1; k < list.length; k++) segs.push([list[k], list[k - 1], borrowed(list[k])]);
    const head = list[list.length - 1];
    return { idx: head, lit: new Set(list), order: list.slice().reverse(), root: list[0], geo: litGeo(segs, [], list, head), tracing: true };
  }
  // a pause that ends at once when the trace is superseded (a touch, another word)
  const sleep = (ms, my) => new Promise((r) => { const t0 = performance.now(), f = () => (my !== traceToken || performance.now() - t0 >= ms ? r() : setTimeout(f, 40)); f(); });
  RM.trace = async function (idx, opts) {
    if (!G || idx < 0) return;
    const onStep = opts && opts.onStep;
    const my = ++traceToken;
    traceTarget = idx;
    const reduce = reduced();
    const chain = [idx].concat(RM.lineage(idx)).slice(0, 9).reverse(); // oldest … word
    if (reduce || chain.length < 3) return RM.focus(idx, { fly: true, fromTrace: true });
    // 1) frame the lineage
    light(pathFocus(chain.slice(0, 1)));
    RM.fit(chain, 950);
    await new Promise((r) => { const f = () => (!anim || my !== traceToken ? r() : setTimeout(f, 30)); f(); });
    // 2) light it generation by generation, slowly enough to read what happened at each step
    const step = (opts && opts.step) || 1300;
    for (let k = 1; k <= chain.length; k++) {
      if (my !== traceToken) return;
      light(pathFocus(chain.slice(0, k)));
      if (onStep) onStep({ i: chain[k - 1], parent: k > 1 ? chain[k - 2] : -1, k, n: chain.length });
      await sleep(k === 1 ? step * 0.8 : step, my);
    }
    if (my !== traceToken) return;
    // 3) settle on the word with its full neighbourhood lit
    await sleep(120, my);
    if (my !== traceToken) return;
    traceTarget = -1;
    if (onStep) onStep(null);
    return RM.focus(idx, { fly: true, dur: 900, fromTrace: true });
  };
  RM.traceLength = function (idx) { return G && idx >= 0 ? Math.min(9, 1 + RM.lineage(idx).length) : 0; };
  RM.setOptions = function (o) { const q = OPT.showQuiet; Object.assign(OPT, o || {}); if (G && OPT.showQuiet !== q) buildBuffers(); dirty = true; };

  // ---- public ------------------------------------------------------------------------------
  RM.init = function (el, opts) {
    onTap = opts && opts.onTap;
    onDraw = opts && opts.onDraw;
    onInteract = opts && opts.onInteract;
    und = document.createElement("canvas"); und.className = "map-under"; el.appendChild(und);
    glc = document.createElement("canvas"); glc.className = "map-gl";
    lab = document.createElement("canvas"); lab.className = "map-labels";
    el.appendChild(glc); el.appendChild(lab);
    gl = glc.getContext("webgl", { antialias: true, premultipliedAlpha: true, alpha: true });
    ctx = lab.getContext("2d");
    if (!gl) { el.classList.add("map-nogl"); return; }
    P_PT = prog(VS_PT, FS_PT); P_LN = prog(VS_LN, FS_LN);
    glc.addEventListener("webglcontextlost", (e) => { e.preventDefault(); ctxLost = true; });
    glc.addEventListener("webglcontextrestored", () => {
      ctxLost = false; B = {};
      P_PT = prog(VS_PT, FS_PT); P_LN = prog(VS_LN, FS_LN);
      if (G) { buildBuffers(); if (focus) { focus.geo = null; light(buildFocus(focus.idx, focus.extra)); } }
      dirty = true;
    });
    resize();
    window.addEventListener("resize", resize);
    if (window.ResizeObserver) new ResizeObserver(resize).observe(el); // the map also changes size without a window resize (installed-app height fix)
    if (document.fonts) document.fonts.addEventListener("loadingdone", () => { dirty = true; });   // names are lettered again once the face arrives
    bindInput();
    load().then(() => {
      buildBuffers();
      cam.s = fitScale(); cam.x = 0; cam.y = 0;
      requestAnimationFrame(frame);
      readyResolve(RM);
      if (opts && opts.onReady) opts.onReady();
    }).catch((err) => { el.classList.add("map-failed"); console.error(err); });
  };
  // a word's point: exact spelling, then case-folded. Of several entries spelled alike, the one with
  // the most descendants (then one with a history) stands for the word.
  const byLang = new Map();
  const outranks = (a, b) => ((G.chief.has(a) - G.chief.has(b)) || G.meta[a * 2 + 1] - G.meta[b * 2 + 1] || G.quiet(b) - G.quiet(a) || (G.parent[a] >= 0) - (G.parent[b] >= 0)) > 0;
  RM.findIn = function (langName, w) {
    if (!G) return -1;
    let m = byLang.get(langName);
    if (!m) {
      byLang.set(langName, (m = { exact: new Map(), lower: new Map() }));
      const li = G.info.langs.indexOf(langName);
      const put = (map, k, i) => { const j = map.get(k); if (j == null || outranks(i, j)) map.set(k, i); };
      if (li >= 0) for (let i = 0; i < G.N; i++) if (G.lang[i] === li) { put(m.exact, G.labels[i], i); put(m.lower, G.labels[i].toLowerCase(), i); }
    }
    const x = m.exact.get(w), y = m.lower.get(String(w).toLowerCase()); return y != null && y !== x && G.chief.has(y) && langName === "English" && w === String(w).toLowerCase() && !(x != null && /^\p{Lu}{2,}$/u.test(G.labels[y])) ? y : x ?? y ?? -1;   // spanish is Spanish, not "to subject to spanishing"; but qv is not QV
  };
  RM.chief = (i) => G.chief.has(i);
  RM.find = function (w) { return RM.findIn("English", w); };
  RM.setInsets = function (o) { Object.assign(appInsets, NONE, o); if (!viewport) { Object.assign(aim, appInsets); if (reduced()) Object.assign(insets, aim); dirty = true; } };
  // a division's window onto the map: frame, letter and hit-test only within [top, H - bottom]
  RM.setViewport = function (v) {
    viewport = v ? { top: v.top || 0, bottom: v.bottom || 0, left: v.left || 0, right: v.right || 0 } : null;
    Object.assign(aim, viewport || appInsets); Object.assign(insets, aim);
    // clip every layer (ground, dots, names) to the window: a compositor clip, nothing redrawn
    const host = glc && glc.parentElement;
    if (host) host.style.clipPath = viewport ? `inset(${viewport.top}px ${viewport.right}px ${viewport.bottom}px ${viewport.left}px)` : "";
    dirty = true;
  };
  // what one division sees: camera, the lit word, its extras, search marks, the walk
  RM.scene = function () {
    return { x: cam.x, y: cam.y, s: cam.s, idx: focus ? focus.idx : -1, extra: focus && focus.extra ? focus.extra : null,
      marks: marks ? marks.slice() : null, trail: trail ? trail.slice() : null };
  };
  RM.setScene = function (sc, dur) {
    if (!G || !sc) return Promise.resolve();
    traceToken++;
    light(sc.idx >= 0 ? buildFocus(sc.idx, sc.extra) : null);
    marks = sc.marks && sc.marks.length ? sc.marks.slice() : null;
    if (sc.trail !== undefined) RM.setTrail(sc.trail);
    dirty = true;
    return flyTo(sc.x, sc.y, sc.s, dur == null ? 450 : dur);
  };
  RM.focus = function (idx, o) {
    if (!G || idx < 0) return Promise.resolve();
    if (!(o && o.fromTrace)) { traceToken++; traceTarget = -1; } // a plain focus supersedes a running trace
    light(buildFocus(idx, null));
    if (!o || o.fly !== false) {
      // the word and its whole line of descent, with room for their names; its whole family where that is still readable
      const aw = W - aim.left - aim.right, ah = H - aim.top - aim.bottom, t = G.treeOf.get(focus.root), pts = [idx, ...RM.lineage(idx).slice(0, 12)];
      dirty = true;
      if (t && Math.min(aw, ah) / (2 * t.R) * 0.86 >= 5.5) return flyTo(t.x, t.y, Math.min(22, Math.min(aw, ah) / (2 * t.R) * 0.86), o && o.dur);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const i of pts) { x0 = Math.min(x0, G.xy[i * 2]); x1 = Math.max(x1, G.xy[i * 2]); y0 = Math.min(y0, G.xy[i * 2 + 1]); y1 = Math.max(y1, G.xy[i * 2 + 1]); }
      const s = Math.max(1.6, Math.min(pts.length > 1 ? 22 : 14, (aw - Math.min(180, aw * 0.45)) / Math.max(2, x1 - x0), (ah - Math.min(110, ah * 0.35)) / Math.max(2, y1 - y0)));
      return flyTo((x0 + x1) / 2, (y0 + y1) / 2, s, o && o.dur);
    }
    dirty = true;
    return Promise.resolve();
  };
  let traceTarget = -1;
  function chainEnd(i) { return traceTarget >= 0 ? traceTarget : i; }
  RM.loaded = function () { return !!(G && B.pos); };
  RM.build = function () { return G && G.info.build; };   // the reader's lexicon stores indices from one build
  RM.setExtra = function (pairs) { // [[a, b]…] drawn at full strength with the focus (a doublet's fork)
    if (!focus) return;
    light(buildFocus(focus.idx, pairs));
  };
  RM.fit = function (idxs, dur) { // frame a set of nodes
    if (!G || !idxs.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of idxs) { const x = G.xy[i * 2], y = G.xy[i * 2 + 1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const availH = H - aim.top - aim.bottom, availW = W - aim.left - aim.right;
    const s = Math.max(0.08, Math.min(28, Math.min(availW / Math.max(8, x1 - x0), availH / Math.max(8, y1 - y0)) * 0.78));
    flyTo((x0 + x1) / 2, (y0 + y1) / 2, s, dur);
  };
  // step-out framing: a node's family (radial tree around its deepest
  // ancestor), then its region (language group)
  RM.frameFamily = function (i) {
    if (!G || i < 0) return Promise.resolve();
    let r = i; while (G.parent[r] >= 0) r = G.parent[r];
    const t = G.treeOf.get(r);
    const avail = Math.min(W - aim.left - aim.right, H - aim.top - aim.bottom);
    if (t) return flyTo(t.x, t.y, Math.max(0.08, Math.min(40, avail / (2 * t.R) * 0.92)), 800);
    const pts = [r]; const q = [r];
    while (q.length && pts.length < 400) { const x = q.shift(); for (let k = G.kidStart[x]; k < G.kidStart[x + 1]; k++) { pts.push(G.kids[k]); q.push(G.kids[k]); } }
    RM.fit(pts, 800); return new Promise((res) => setTimeout(res, 820));
  };
  // the language group a point's family belongs to, or the one under the middle of the screen (i < 0)
  RM.regionOf = function (i) { const x = i >= 0 ? G.xy[i * 2] : cam.x, y = i >= 0 ? G.xy[i * 2 + 1] : cam.y; return G.regions.find((R) => Math.hypot(R.x - x, R.y - y) <= R.r + 2) || null; };
  RM.frameRegion = function (i) {
    if (!G) return Promise.resolve();
    const best = typeof i === "object" ? i : RM.regionOf(i);
    if (!best) return RM.overview();
    const avail = Math.min(W - aim.left - aim.right, H - aim.top - aim.bottom);
    return flyTo(best.x, best.y, avail / (2 * best.r) * 0.95, 850);
  };
  // the next frame out from here for a point: 1 its family, 2 its group of languages, 0 the whole chart
  RM.wider = function (i) {
    if (!G || i < 0) return 0; let r = i; while (G.parent[r] >= 0) r = G.parent[r];
    const s = (anim ? anim.s1 : cam.s) * 0.85, avail = Math.min(W - aim.left - aim.right, H - aim.top - aim.bottom), t = G.treeOf.get(r), R = RM.regionOf(i);
    if (t && avail / (2 * t.R) * 0.92 < s) return 1;
    return R && avail / (2 * R.r) * 0.95 < s ? 2 : 0;
  };
  // how far in you are, with nothing chosen: 0 the whole chart, 1 a language group, 2 closer
  RM.level = function () { if (!G || cam.s <= fitScale() * 1.15) return 0; const R = RM.regionOf(-1), s = R ? Math.min(W - aim.left - aim.right, H - aim.top - aim.bottom) / (2 * R.r) * 0.95 : 0; return cam.s <= Math.max(s, fitScale()) * 1.15 ? 1 : 2; };
  RM.whole = function () { const f = G ? fitScale() : 0; return !G || !(f > 0) || (Math.abs(cam.s / f - 1) < 0.05 && Math.abs(cam.x * f) < 24 && Math.abs(cam.y * f) < 24); };   // the whole chart, in the middle
  RM.zoom = function (k, dx, dy) {   // steps add up while a key is held
    if (!G) return; const from = anim && anim.step ? { x: anim.x1, y: anim.y1, s: anim.s1 } : cam;
    const s = Math.max(fitScale() * 0.7, Math.min(80, from.s * (k || 1))), p = within(from.x + (dx || 0) * W / from.s, from.y + (dy || 0) * H / from.s, s), q = flyTo(p[0], p[1], s, 220);
    if (anim) anim.step = true; return q;
  };
  RM.nameOf = function (i) { const j = G && i >= 0 ? nameOf(i) : -1; return j >= 0 ? G.labels[j] : ""; };   // the familiar word a family goes by, for its oldest form
  RM.named = function (i) { return lettered.has(i); };   // is its name on the screen now
  RM.label = function (i) { return G ? G.labels[i] : ""; };
  // hide languages (bits: 1 English, 2 French, 4 German, 8 Latin); nothing moves
  RM.setHidden = function (bits) {
    bits &= 15; if (bits === hideBits) return;
    hideBits = bits; dirty = true;
    if (G && B.pos) { countSizes(); sizeBuffer(); }   // dots are sized by the languages shown
    if (G && B.pos && hideBits && !B.masked) maskBuffers();
  };
  RM.atOverview = function () { return !!G && !focus && cam.s <= fitScale() * 1.15; };
  RM.treeOf = function (i) { return G && i >= 0 ? G.tree[i] : -1; }; // the root of a point's tree (its family)
  RM.langName = function (i) { return G ? G.info.langs[G.lang[i]] : ""; };
  RM.under = function (i) { return G ? G.under[i] : 0; };         // words of the languages shown that descend from it
  RM.fetchGraph = function (p) { return fetch("graph/" + p + "?v=" + V); }; // files beside the map's, cached with its build

  RM.clearFocus = function () { light(null); };
  RM.overview = function (dur) { if (!G) return Promise.resolve(); traceToken++; light(null); return flyTo(0, 0, fitScale(), dur == null ? 900 : dur); };
  RM.info = function (i) {
    if (!G || i < 0) return null;
    return { idx: i, label: G.labels[i], lang: G.info.langs[G.lang[i]], family: G.info.families[G.meta[i * 2]], fam: G.meta[i * 2],
      year: G.info.eras[G.lang[i]], parent: G.parent[i], isWord: G.lang[i] === 0, mark: G.mark[G.lang[i]], under: G.under[i],
      four: window.Kit.LANGS.find((l) => l.bit === G.bit[G.lang[i]]) || null };   // which of the four languages it is in, if any
  };
  // points spelled the same in the same language (bat the animal, bat the club), biggest first
  RM.spelledAlike = function (i) { const out = [], t = G.labels[i], l = G.lang[i]; for (let j = 0; j < G.N; j++) if (G.lang[j] === l && G.labels[j] === t) out.push(j); return out.sort((a, b) => (outranks(a, b) ? -1 : 1)); };
  RM.families = function () { return G.info.families.map((name, k) => ({ name, color: PAL[k] })); };   // for the key
  RM.colorOf = function (i) { return PAL[G.branch[i]]; };   // the wash of the branch a point belongs to
  RM.setTrail = function (list) { trail = list && list.slice(); dirty = true; };
  RM.setMarks = function (list) { marks = list && list.length ? list.slice() : null; dirty = true; };
  RM.details = function (i) {
    const c = Math.floor(i / G.info.chunk);
    if (!G.chunks.has(c)) {
      G.chunkData = G.chunkData || new Map();
      G.chunks.set(c, fetch("graph/n/" + c + ".json?v=" + V).then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((m) => { G.chunkData.set(c, m); return m; }));
    }
    return window.Kit.keep(G.chunks, c, 160, (k) => { G.chunkData.delete(k); glossWant.delete(k); }).then((m) => m[i] || {});
  };
  // the whole entry of a point marked f: { s: senses, e: etymology text } (graph/f/), read when its card opens
  const entryData = new Map();
  RM.entry = function (i) {
    const c = Math.floor(i / G.info.chunk);
    if (!entryData.has(c)) entryData.set(c, fetch("graph/f/" + c + ".json?v=" + V).then((r) => { if (!r.ok) throw r.status; return r.json(); }).catch(() => { entryData.delete(c); return {}; }));
    return window.Kit.keep(entryData, c, 24).then((m) => m[i] || {});
  };
  // where a node sits on screen right now (CSS px inside the map), for the callout
  RM.screenOf = function (i) {
    if (!G || i < 0) return null;
    const ctr = [cam.x + (insets.right - insets.left) / 2 / cam.s, cam.y + (insets.bottom - insets.top) / 2 / cam.s];
    return [(G.xy[i * 2] - ctr[0]) * cam.s + W / 2, (G.xy[i * 2 + 1] - ctr[1]) * cam.s + H / 2];
  };
  RM.scale = function () { return cam.s; };
  RM.moving = function () { return !!anim || !!glide; };
  RM.children = function (i) { return downAll(i); };
  window.RootMap = RM;
})();
