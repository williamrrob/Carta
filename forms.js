/* forms.js — how a word is folded for search, and how a form leads back to its word. The page and
   scripts/build-form-index.js both use it, so the index and the query can't disagree. */
(function (root) {
  "use strict";
  const fold = (s) => String(s).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘ʼ`´]/g, "'").replace(/ß/g, "ss").replace(/œ/g, "oe").replace(/æ/g, "ae").replace(/ς/g, "σ");
  // the words an English form could be of, by the regular rules: boxes → boxe, box; stopped → stoppe, stopp, stop
  function regular(f) {
    const o = [], un = (s) => { o.push(s, s + "e"); if (/([b-df-hj-np-tv-z])\1$/.test(s)) o.push(s.slice(0, -1)); };
    let m;
    if ((m = f.match(/^(.+)'s?$/))) o.push(m[1]);
    if ((m = f.match(/^(.+i)es$/))) o.push(m[1].slice(0, -1) + "y");
    if ((m = f.match(/^(.+[^s])s$/))) o.push(m[1]);
    if ((m = f.match(/^(.+(?:s|x|z|ch|sh|o))es$/))) o.push(m[1]);
    if ((m = f.match(/^(.+i)(?:ed|er|est)$/))) o.push(m[1].slice(0, -1) + "y");
    if ((m = f.match(/^(.{2,})(?:ed|er|est|ing)$/))) un(m[1]);
    return [...new Set(o)];
  }
  const shardOf = (k) => (/^[a-z]/.test(k) ? k[0] : k.codePointAt(0) > 255 ? "u" + (k.codePointAt(0) >> 8).toString(16) : "_");
  // other ways the same word may be typed: maedchen for Mädchen, uinum for vinum
  function respelled(q) {
    const o = [], de = q.replace(/ae|oe|ue/g, (x) => x[0]); if (de !== q) o.push(["German", de]);
    const la = q.replace(/\bu(?=[aeiou])/g, "v").replace(/([aeiou])u(?=[aeiou])/g, "$1v").replace(/j/g, "i"); if (la !== q) o.push(["Latin", la]);
    const vu = q.replace(/\bv(?![aeiou])/g, "u").replace(/j/g, "i"); if (vu !== q && vu !== la) o.push(["Latin", vu]);
    return o;
  }
  const api = { fold, regular, shardOf, respelled };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.CartaForms = api;
})(typeof window !== "undefined" ? window : this);
