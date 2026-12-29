#!/usr/bin/env node
/* Writes every version number in index.html from the contents of the files it names, so nothing is
   bumped by hand: each script and stylesheet (?v=…), the three data folders (CARTA_V), and the build
   ("Check for updates" compares it with the live copy).   npm run stamp | node scripts/stamp.js --check */
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const ROOT = path.join(__dirname, ".."), INDEX = path.join(ROOT, "index.html");
const short = (h) => h.digest("hex").slice(0, 10);
function files(p) { const f = path.join(ROOT, p); if (!fs.statSync(f).isDirectory()) return [p]; return fs.readdirSync(f).sort().flatMap((n) => files(p + "/" + n)); }
// Windows line endings never matter here: the hash is of bytes as served
function hash(...ps) { const h = crypto.createHash("sha1"); for (const p of ps.flatMap(files)) { if (path.basename(p) === ".DS_Store") continue; h.update(p + "\0"); h.update(fs.readFileSync(path.join(ROOT, p))); } return short(h); }
const DATA = { words: ["words", "usage", "eras.json", "quiz-pool.json"], graph: ["graph"], reader: ["reader"] };
function stamp(html) {
  const v = {}; for (const k in DATA) v[k] = hash(...DATA[k]);
  html = html.replace(/window\.CARTA_V = \{[^}]*\}/, "window.CARTA_V = " + JSON.stringify(v).replace(/([:,])"/g, '$1 "').replace("{", "{ ").replace("}", " }"));
  html = html.replace(/((?:src|href)=")([\w.-]+\.(?:js|css))\?v=[^"]*"/g, (_, a, f) => a + f + "?v=" + hash(f) + '"');
  html = html.replace(/(<meta name="carta-build" content=")[^"]*"/, '$1"');
  const build = short(crypto.createHash("sha1").update(html).update(fs.readFileSync(path.join(ROOT, "sw.js"))));
  return html.replace(/(<meta name="carta-build" content=")"/, "$1" + build + '"');
}
if (require.main === module) {
  const now = fs.readFileSync(INDEX, "utf8"), want = stamp(now);
  if (now === want) console.log("index.html is stamped");
  else if (process.argv.includes("--check")) { console.error("index.html is out of date: run `npm run stamp`"); process.exit(1); }
  else { fs.writeFileSync(INDEX, want); console.log("index.html stamped"); }
}
module.exports = { stamp };
