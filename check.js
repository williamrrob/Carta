/* check.js — Learn's Check: did the meaning of each word come across in your English?
 *
 *   CartaCheck(en, lex) → { judge(items, text, ref) }      en = reader/en.json, lex = reader/<lc>/lex.json
 *     items: [{ id, senses: [gloss…], cog?: English cognate that means the same, adj? }]   ref: a translation, or ""
 *     → { got: [id…], missed: [id…], open: [id…], mine: Set of your words that carried a meaning }
 *
 * A word is got if one of its senses turns up: the same word in any form (have/had, man/men, stop/stopped, colour/color),
 * a word made from it (happy/happiness), a synonym the dictionary gives, or a slip of the finger. It is missed only if the
 * translation shown carries the sense and yours doesn't; where even that one says it freely, the word is left open: no mark.
 */
(function () {
  "use strict";
  const IRR = {};   // had → have. One line a verb or noun: base, then its forms
  ("be am is are was were been being|have has had having|do does did done|go goes went gone|say said|can could|will would|shall should|may might|make made|take took taken|see saw seen|" +
   "know knew known|think thought|come came|get got gotten|give gave given|find found|tell told|become became|leave left|feel felt|bring brought|begin began begun|keep kept|hold held|" +
   "write wrote written|stand stood|hear heard|let|mean meant|set|meet met|run ran|pay paid|sit sat|speak spoke spoken|lie lay lain|lead led|read|grow grew grown|lose lost|fall fell fallen|" +
   "send sent|build built|understand understood|draw drew drawn|break broke broken|spend spent|cut|rise rose risen|drive drove driven|buy bought|wear wore worn|choose chose chosen|seek sought|" +
   "throw threw thrown|catch caught|deal dealt|win won|forget forgot forgotten|lay laid|sell sold|fight fought|bear bore borne born|teach taught|eat ate eaten|sing sang sung|strike struck stricken|hang hung|" +
   "shake shook shaken|ride rode ridden|feed fed|shoot shot|drink drank drunk|hit|arise arose arisen|fly flew flown|spread|sleep slept|cost|beat beaten|light lit|bind bound|hide hid hidden|bite bit bitten|" +
   "blow blew blown|swear swore sworn|steal stole stolen|tear tore torn|wake woke woken|awake awoke awoken|swim swam swum|sink sank sunk|shine shone|shut|stick stuck|freeze froze frozen|ring rang rung|" +
   "spring sprang sprung|sweep swept|weep wept|creep crept|dig dug|bend bent|lend lent|flee fled|cling clung|swing swung|spin spun|split|quit|bleed bled|breed bred|slide slid|stride strode|tread trod trodden|" +
   "weave wove woven|wind wound|grind ground|forgive forgave forgiven|forbid forbade forbidden|withdraw withdrew withdrawn|undergo underwent undergone|overcome overcame|mistake mistook mistaken|burn burnt|" +
   "learn learnt|dream dreamt|lean leant|leap leapt|spell spelt|smell smelt|spoil spoilt|kneel knelt|slay slew slain|sew sewn|sow sown|show shown|prove proven|saw sawn|swell swollen|melt molten|shrink shrank shrunk|stink stank stunk|" +
   "man men|woman women|child children|foot feet|tooth teeth|goose geese|mouse mice|person people persons|ox oxen|life lives|wife wives|knife knives|leaf leaves|wolf wolves|half halves|self selves|thief thieves|shelf shelves|calf calves|loaf loaves|" +
   "good better best well|bad worse worst badly|much many more most|little less least|far farther further farthest furthest|old elder eldest|die dying dies died|lie lying|tie tying|" +
   "he him his himself|she her hers herself|they them their theirs themselves|i me my mine myself|we us our ours ourselves|you your yours yourself yourselves|it its itself|" +
   "grey gray|programme program|storey story|cheque check|tyre tire|kerb curb|plough plow|sceptic skeptic|mould mold|draught draft|enquire inquire|gaol jail|pyjamas pajamas|mum mom mother mama|dad father papa|" +
   "deep depth|long length|strong strength|wide width|high height|warm warmth|young youth|true truth|dead death die|alive live life living|hot heat|proud pride|free freedom|wise wisdom|poor poverty|able ability|" +
   "believe belief|choose choice|decide decision|speak speech|sell sale|give gift|think thought|see sight|fly flight|lose loss|laugh laughter|marry marriage wedding|descend descent|arrive arrival|refuse refusal|behave behaviour behavior|destroy destruction|receive receipt reception|explain explanation|succeed success|" +
   "ok okay|cannot can|till until|toward towards|among amongst|while whilst|maybe perhaps|movie film|autumn fall|lorry truck|flat apartment|lift elevator|holiday vacation|shop store").split("|")
    .forEach((l) => { const a = l.split(" "); for (const w of a) (IRR[w] = IRR[w] || new Set()).add(a[0]); });
  const CONTR = { "won't": ["will", "not"], "can't": ["can", "not"], "shan't": ["shall", "not"], "let's": ["let", "us"], "i'm": ["i", "be"] };
  const TAIL = { "n't": "not", "'ll": "will", "'ve": "have", "'re": "be", "'d": "would", "'m": "be" };
  const SMALL = new Set(("the a an of to in on at by for from with and or as be is are was were it its this that these those one someone something someplace sth sb somebody oneself used form esp especially etc " +
    "am been being have has had having do does did doing done who whom whose which what when where while why how if then than so not no nor but because there here he she they them their his her him we us you your i me my our " +
    "will would shall should can could may might must all any some more most very much many such other another own too also only just about into out up off over").split(" "));
  const VOWEL = /[aeiouy]/;
  function spell(w) { return w.replace(/our(?=$|s$|ed$|ing$|able$|ful$|ite$)/, "or").replace(/is(e[sd]?|ing|ation)$/, "iz$1").replace(/yse/, "yze").replace(/([bcdt])re$/, "$1er").replace(/ll(ed|ing|er)$/, "l$1").replace(/ae|oe(?=[dlmst])/, "e"); }
  const memo = new Map();
  // every form a word could be a form of: "making" → making, mak, make
  function forms(w0) {
    let o = memo.get(w0); if (o) return o; o = new Set(); memo.set(w0, o);
    const w = w0.toLowerCase(), put = (x) => { if (x.length > 1 || x === "i") { o.add(x); if (x.length > 4) o.add(spell(x)); } };
    const stem = (x) => { if (x.length < 2 || !VOWEL.test(x)) return; put(x); put(x + "e"); if (/([b-df-hj-np-tv-z])\1$/.test(x)) put(x.slice(0, -1)); };
    put(w); if (w.length > 3) {
      if (/ies$|ied$/.test(w)) put(w.slice(0, -3) + "y");
      if (/[^su]s$/.test(w) || /[^aeio]us$/.test(w) === false && /s$/.test(w) && !/ss$/.test(w)) put(w.slice(0, -1));
      if (/(?:s|x|z|ch|sh|o)es$/.test(w)) put(w.slice(0, -2));
      if (/ed$/.test(w)) stem(w.slice(0, -2));
      if (/ing$/.test(w) && w.length > 4) stem(w.slice(0, -3));
      if (/ily$/.test(w)) put(w.slice(0, -3) + "y"); else if (/ly$/.test(w) && w.length > 4) { put(w.slice(0, -2)); put(w.slice(0, -1) + "e"); }
    }
    for (const x of [...o]) if (Object.prototype.hasOwnProperty.call(IRR, x)) for (const b of IRR[x]) o.add(b);
    return o;
  }
  // bigger, happiest: only looked for when the word asked about can be compared
  const compared = (w) => (/i(?:er|est)$/.test(w) ? [w.replace(/i(?:er|est)$/, "y")] : /(?:er|est)$/.test(w) ? [w.replace(/(?:er|est)$/, ""), w.replace(/(?:er|est)$/, "e"), w.replace(/(.)\1(?:er|est)$/, "$1")] : []);
  // happiness, happy → happi; movement, move → mov
  const SUF = /(?:iness|ness|ement|ment|ization|isation|ation|ition|tion|sion|ion|ating|ated|ator|ate|ility|ity|fulness|ful|less|able|ible|ative|itive|tive|ive|ical|ial|al|ious|eous|ous|ance|ence|ancy|ency|ant|ent|ically|ally|er|or|ist|ism|ary|ery|ory|age|ship|hood|dom|ish|ic|en|ing|ed|es|ly|s|y|e|i)$/;
  // words that only look made from another: a flower doesn't flow
  const WHOLE = new Set("flower number matter letter corner tower shower power master butter better bitter finger summer winter river silver order offer proper paper temper former rather either gather mother father brother sister station nation passion mission portion fashion moment comment cement parent patient present content accent talent agent season reason person prison lesson poison country county party story city pity duty body busy early only ugly holy family belly jelly rally tally bully folly silly several general mineral animal capital hospital metal medal total mental dental rental universe university".split(" "));
  function root(w) { let x = spell(w).replace(/z/g, "s"); if (WHOLE.has(x) || WHOLE.has(x.replace(/s$/, ""))) return x.replace(/s$/, ""); for (let n = 0; n < 3; n++) { const y = x.replace(SUF, ""); if (y === x || y.length < 4) break; x = y; } return x; }
  // unhappy is not happy, careless not careful
  const no = (w) => (/^(?:un(?!i|d[eo]r|til|cle)|dis(?!c|t|h|k)|non)[a-z]{4}/.test(w) ? 1 : 0) + (/less(?:ly|ness)?$/.test(w) && w.length > 6 ? 1 : 0);
  function slip(a, b) {   // one letter added, dropped, changed or two swapped; two such in a long word
    const max = b.length >= 9 ? 2 : 1; if (a.length < 4 || b.length < 5 || a[0] !== b[0] || Math.abs(a.length - b.length) > max) return false;
    const d = [...Array(a.length + 1)].map((_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length] <= max;
  }
  const strip = (t) => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'");
  function tokens(text) {   // [as written, [words it stands for]]
    const out = [];
    for (const m of strip(text).match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) || []) {
      const w = m.toLowerCase(), k = w.indexOf("'");
      if (CONTR[w]) out.push([m, CONTR[w]]); else if (/n't$/.test(w)) out.push([m, [w.slice(0, -3), "not"]]);
      else if (k > 0) { const t = w.slice(k); out.push([m, t === "'s" ? [w.slice(0, k)] : TAIL[t] ? [w.slice(0, k), TAIL[t]] : [w.slice(0, k), w.slice(k + 1)]]); }
      else out.push([m, [w]]);
    }
    return out;
  }
  // the words that carry a sense: "to give back (something)" → give, back; a sense of small words only keeps them, if it is among the first and short ("to have", "there is")
  function senseWords(g) {
    const out = []; let n = 0;
    for (const part of strip(g).toLowerCase().replace(/\([^)]*\)/g, " ").split(/[;,/:]|\bor\b/)) {
      const all = part.match(/[a-z]+/g) || [], w = all.filter((x) => !SMALL.has(x) && x.length > 1);
      const bare = all.filter((x) => !/^(?:to|a|an|the)$/.test(x)); if (all.length) n++;
      out.push(...(w.length ? w : n <= 3 && bare.length <= 2 ? bare : []));
    }
    return [...new Set(out)];
  }
  function CartaCheck(en) {
    const syn = (en && en.s) || {}, has = (w) => Object.prototype.hasOwnProperty.call(syn, w), vocab = new Set(((en && en.v) || "").split(" "));
    const real = (w) => { for (const f of forms(w)) if (has(f) || vocab.has(f)) return true; return false; };
    const synMemo = new Map(), syns = (w) => { let s = synMemo.get(w); if (!s) { s = new Set(); for (const f of forms(w)) if (has(f)) for (const x of syn[f].split(" ")) s.add(x); synMemo.set(w, s); } return s; };
    function same(u, g, adj, loose) {
      const U = forms(u), G = forms(g); for (const x of U) if (G.has(x)) return true;
      if (adj) for (const x of compared(u)) if (G.has(x)) return true;
      if (u.length >= 5 && g.length >= 4 || g.length >= 5 && u.length >= 4) { const a = root(u), b = root(g); if (a.length >= 4 && a === b && no(u) === no(g)) return true; }
      if (SMALL.has(u) || SMALL.has(g)) return false;
      const A = syns(g); for (const x of U) if (A.has(x)) return true;
      const B = syns(u); for (const x of G) if (B.has(x)) return true;
      return !!loose && slip(u, g) && !real(u);
    }
    const find = (it, toks, loose) => {
      for (const g of it.words) for (const t of toks) for (const u of t[1]) if (same(u, g, it.adj, loose)) return t[0];
      if (it.cog) { const c = strip(it.cog).toLowerCase(); for (const t of toks) for (const u of t[1]) if (same(u, c, it.adj, loose)) return t[0]; }
      return null;
    };
    return { same, tokens, judge(items, text, ref) {
      const mine = tokens(text), theirs = ref ? tokens(ref) : null, r = { got: [], missed: [], open: [], mine: new Set() };
      for (const it of items) {
        it.words = [...new Set(it.senses.flatMap(senseWords))]; if (!it.words.length) continue;
        let hit = find(it, mine, true); const told = !hit && theirs && find(it, theirs, false);
        // or you put it by another word for the one the translation uses
        if (told) for (const w of strip(told).toLowerCase().match(/[a-z]+/g) || []) for (const t of mine) if (!hit) for (const u of t[1]) if (!SMALL.has(w) && !SMALL.has(u) && same(u, w, it.adj, false)) { hit = t[0]; break; }
        if (hit) { r.got.push(it.id); r.mine.add(hit.toLowerCase()); } else if (theirs && !told) r.open.push(it.id); else r.missed.push(it.id);
      }
      return r;
    } };
  }
  if (typeof module !== "undefined" && module.exports) module.exports = CartaCheck; else window.CartaCheck = CartaCheck;
})();
