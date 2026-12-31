/* entry-text.js — an entry's own text as the card shows it: the source's words, without the page's machinery (notes to its
   editors, unexpanded templates, pointers to other sites). Used by build-map-index.js and whole-entries.js. */
"use strict";
const SITE = /\b(?:wiktionary|wikipedia|wikisource|scriptorium|(?:this|the) etymology is (?:missing|incomplete)|please add to it|see the talk page|discuss this|(?:this )?entry needs|\(this etymology)/i;
function whole(s, word) {
  let x = String(s || "").replace(/ ?\[Term\?\]/g, "");
  for (let was = null; was !== x;) { was = x; x = x.replace(/\s*\{\{[^{}]*\}\}/g, ""); }
  x = x.replace(/\s*\{\{[^{}]*$/, "").replace(/\}\}/g, "").replace(/<\/?[a-z][^>]*>/gi, "");
  if (SITE.test(x) && !/wiki/i.test(word || "")) {
    // drop just the sentences that speak of the site
    const parts = x.match(/(?:[^.!?]|[.!?](?!\s+[A-Z“"(*]|\s*$))+(?:[.!?]+["”)]*\s*|$)/g) || [x];
    x = parts.filter((p) => !SITE.test(p)).join("");
  }
  return x.replace(/\(\s*\)/g, "").replace(/\s+([,.;:])/g, "$1").replace(/[ \t]+/g, " ").trim();
}
module.exports = { whole };
