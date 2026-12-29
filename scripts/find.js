#!/usr/bin/env node
/* Questions about the English dictionary, asked of rootwork.sqlite (npm run build:sqlite makes it, ~15 s)
 * instead of the large files in words/:
 *   node scripts/find.js meaning <text…>     words whose definitions or history mention it
 *   node scripts/find.js rel <word>          its synonyms, antonyms and related words
 *   node scripts/find.js revsyn <word>       words that list it as a synonym
 *   node scripts/find.js missing <syn|ant|rel|ex|ety|ipa>
 *   node scripts/find.js stats | q "<SELECT …>"          --limit N (200 unless given; 0 = all) */
"use strict";
const fs = require("fs"), path = require("path"), { DatabaseSync } = require("node:sqlite");
const DB = path.join(__dirname, "..", "rootwork.sqlite");
if (!fs.existsSync(DB)) { console.error("rootwork.sqlite missing — run: npm run build:sqlite"); process.exit(1); }
const db = new DatabaseSync(DB, { readOnly: true }), argv = process.argv.slice(2);
let limit = 200; const li = argv.indexOf("--limit"); if (li >= 0) { limit = parseInt(argv[li + 1], 10) || 0; argv.splice(li, 2); }
const [cmd, ...rest] = argv, noRel = (k) => `NOT EXISTS(SELECT 1 FROM rel r WHERE r.word=w.word AND r.kind='${k}')`;
const GAP = { syn: noRel("syn"), ant: noRel("ant"), rel: noRel("rel"), ex: "NOT EXISTS(SELECT 1 FROM senses s WHERE s.word=w.word AND s.example IS NOT NULL)", ety: "COALESCE(w.ety,'')=''", ipa: "COALESCE(w.ipa,'')=''" };
const ask = (sql, ...p) => { const rows = db.prepare(sql + (limit ? " LIMIT " + limit : "")).all(...p); for (const r of rows) console.log(Object.values(r).join("\t")); console.error("(" + rows.length + (limit && rows.length === limit ? "+, --limit to see more" : "") + ")"); };
if (cmd === "meaning") ask("SELECT word FROM fts WHERE body MATCH ? ORDER BY rank", rest.join(" "));
else if (cmd === "rel") ask("SELECT kind, target FROM rel WHERE word=? ORDER BY kind", rest[0]);
else if (cmd === "revsyn") ask("SELECT DISTINCT word FROM rel WHERE kind='syn' AND target=? ORDER BY word", rest[0]);
else if (cmd === "missing" && GAP[rest[0]]) ask("SELECT w.word FROM words w WHERE " + GAP[rest[0]] + " ORDER BY w.word");
else if (cmd === "stats") for (const t of ["words", "senses", "rel"]) console.log(t + "\t" + db.prepare("SELECT COUNT(*) c FROM " + t).get().c);
else if (cmd === "q") ask(rest.join(" "));
else { console.error("commands: meaning rel revsyn missing stats q"); process.exit(1); }
