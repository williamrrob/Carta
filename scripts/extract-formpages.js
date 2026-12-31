#!/usr/bin/env node
/*
 * extract-formpages.js — the pages of the older languages that are only an inflected form of another word
 * (Latin prōductus, "perfect passive participle of prōdūcō"; Old English mǣst, "superlative of miċel"; Old French deu, past
 * participle of devoir). They are no entries of their own, but a word that comes from one comes, through it, from its lemma.
 *
 *   node scripts/extract-formpages.js <dir of kaikki-*.jsonl> <out.jsonl>
 *
 * One line a page: { l: language code, w: title, h: the headword with its long marks, of: lemma, g: what it says }
 * build-lexeme-graph.js reads it from the extraction directory (formpages.jsonl).
 */
"use strict";
const fs = require("fs"), path = require("path"), readline = require("readline");
const [DIR, OUT] = process.argv.slice(2);
const LANGS = ["Latin", "Old_English", "Middle_English", "Old_French", "Middle_French", "Old_High_German", "Middle_High_German", "Old_Norse", "Ancient_Greek", "Old_Saxon", "Middle_Dutch", "Old_Dutch", "Italian", "Spanish", "Portuguese", "Dutch", "Old_Occitan"];
(async () => {
  const out = fs.createWriteStream(OUT), n = {};
  for (const L of LANGS) {
    const f = path.join(DIR, `kaikki-${L}.jsonl`); if (!fs.existsSync(f)) { process.stderr.write(`no ${L}\n`); continue; }
    for await (const line of readline.createInterface({ input: fs.createReadStream(f), crlfDelay: Infinity })) {
      if (!line.includes('"form_of"')) continue;
      const r = JSON.parse(line), ss = r.senses || []; if (!r.word || !ss.length || !ss.every((s) => (s.form_of || []).length)) continue;
      const h = (r.forms || []).find((x) => (x.tags || []).includes("canonical")), seen = new Set();
      for (const s of ss) { const of = s.form_of[0].word; if (!of || of === r.word || seen.has(of)) continue; seen.add(of); out.write(JSON.stringify({ l: r.lang_code, w: r.word, ...(h && h.form !== r.word ? { h: h.form } : {}), of, g: ((s.glosses || [])[(s.glosses || []).length - 1] || "").slice(0, 90) }) + "\n"); n[L] = (n[L] || 0) + 1; }
    }
    process.stderr.write(`${L}: ${n[L] || 0}\n`);
  }
  out.end();
})();
