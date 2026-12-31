# Carta: working notes

A static web app with no build step, on GitHub Pages. **Main branch: `claude/visual-etymology-app-093c1d`**;
pushing to it deploys https://williamrrob.github.io/carta/. Work happens on session branches. What the app is
and why: `DESIGN.md` (read it before changing the interface).

Internal names that keep the old name "rootwork" (localStorage keys, `rootwork.sqlite`) do so because
saved progress depends on them.

## The app

| File | What it does |
|---|---|
| `forms.js` | how search folds spelling and undoes English endings; shared with `build-form-index.js` |
| `kit.js` | shared helpers: DOM, storage, language names, dictionary fetches, saved words, speech |
| `graph.js` | `RootMap`: loads and draws the map (WebGL + a label canvas), hit-testing, camera, traces |
| `card.js` | `CartaCard`: callout, word card, captions, pronunciation respelling. One card for every language |
| `app.js` | `Carta`: which word you're at, callout ↔ card, Back / Forward / Step out |
| `divisions.js` | `CartaDiv`: the hand's menu, page/strip swap, Search, Saved and Settings, language line, key |
| `learn.js`, `quiz.js` | Learn's pages and schedule; the one quiz page |
| `check.js` | Learn's Check: which words' meanings came across in your English (needs `reader/en.json`) |
| `sync.js` | merges progress through a private gist |
| `etym-parse.js` | parses etymology prose (browser and build scripts) |
| `style.css` | all styles | 
| `sw.js` | offline copy; versioned files are kept, the page itself is refreshed |

- **The map never resizes.** Pages lie over it; a page opens a window onto it with `RootMap.setViewport`, or
  swaps with it. What stands in front of the map is told to it with `setInsets`, so words land in the clear.
- **Installed on iOS** the viewport is under-reported: index.html sets `--vgap`, and anything fixed to the
  bottom must reach down by it. A new icon needs a new file name. Never touch speech or audio at load (it
  stops the user's music).
- Progress is per device in localStorage: `carta.read.<lc>` (Learn), `rootwork.saved`, `rootwork.sr` (English
  quiz), `carta.marks`, `carta.excerpts`, `carta.div`, `carta.langs`. Anything new that should travel goes into
  `local()`, `writeLocal()` and `merge()` in sync.js; writers call `Kit.touch()`.

## Rules

1. **After editing any served file: `npm run stamp`.** It writes every version number from file contents;
   nothing is bumped by hand. `npm test` fails if it was forgotten.
2. **Before committing: `npm test`** (seconds) and, for anything in the app, `npm run test:app` (a minute; one
   part alone: `node test/app.test.js learn`). Look at phone and desktop screenshots too.
3. **Never open a `words/*.json` shard** (up to 2 MB). `node scripts/word.js get <word> [field]`; writes go
   through word.js too. Questions about the whole dictionary: `npm run build:sqlite`, then `npm run find`.
4. Don't author dictionary content: `node scripts/word.js draft <word>` builds an entry from the source.
5. The dictionary is right; if the app disagrees with it, the import is wrong. Nothing served as an entry is cut
   short (`test/entries.test.js`): only labels, search rows and the callout shorten.
6. Quality before speed: one user, no deadline, nothing to keep compatible except saved progress. Navigation, a
   meaningful map and whole, correct entries come first.
7. Vulgar words are words: neither hidden nor promoted anywhere.
8. No "Wiktionary" in the interface. No second source. No generated text.

## The data

| Served | Made by |
|---|---|
| `graph/map.pack` (what the map draws), `labels.json`, `info.json`, `n/` (each point's details), `f/` (whole entries: every sense and the etymology text, read when a card opens), `doublets.json` | the map build |
| `graph/sorted4.bin` (Search), `graph/forms/` (inflected forms), `graph/ex/` (examples) | `build-division-index.js`, `build-examples-index.js` |
| `reader/<fr|de>/`: `lex.json`, `q/` excerpts by difficulty, `forms/`, `phrases.json`, `works/` | the reader build |
| `reader/<fr|de>/gram/` (each form's readings, a lemma's own forms), `reader/grammar/terms.json` (grammar terms; not shown yet) | `build-grammar.py` |
| `words/`, `usage/`, `eras.json`, `quiz-pool.json` | English entries, usage curves, quiz words |

English words that share a spelling share one record in `words/`. The map build decides which entry it is about;
the others carry `o: 1` and their own meaning (`sd`) in `graph/n/`, and the card leaves the record out.

`graph/*.bin` other than `sorted4.bin` are what the scripts pass between them; the site doesn't get them.

**Rebuilding the map** (about 4 minutes on the Mac once the extracts are there, up to 12 GB of memory; the downloads are ~20 GB from kaikki.org):

1. Download the dictionary extracts into `vendor-data/`: English, French, German, Latin and the ancestor
   languages `count-cited-langs.js` names (≥300 citations; 67 of them). Take each file's link from the
   language's index page. On the Mac they are in `~/carta-work/vendor-data/` (December 2026). The Python steps need
   `pip install wordfreq` and gzipped English, French and German extracts.
2. `[FORMS=1] node scripts/extract-kaikki.js <dump> <out> <k> <n>` → slim records, slice k of n. FORMS=1 for
   English, French and German also keeps inflected forms.
   Then `node --max-old-space-size=4000 scripts/extract-formpages.js <vendor-data dir> <slim dir>/formpages.jsonl` (12 s): the pages
   of the older languages that only say "accusative of …", so a cited *gentem* stands under *gēns*.
3. `npm run build:sqlite`
4. `node --max-old-space-size=6000 scripts/build-lexeme-graph.js <slim dir>` → `g/`. `TRACE="Arabic|قهوة"` prints which entries
   say where a form comes from; in step 5 `TRACEX=<key>` and `TRACEC=<key>` print who carried a line to or from a point.
5. `node --max-old-space-size=6000 scripts/build-map-index.js` → numbers the points. **Every index in
   `graph/` and `reader/` changes**, so the rest must follow.
6. `node scripts/build-map-geometry.js` → where points stand (20 s; safe to run alone after changing it, then pack-map).
7. `python3 scripts/mark-unadapted.py <English dump>` → foreign words English only quotes.
8. The reader: `python3 scripts/build-reader.py pool-from-served all`, then `all`, `add-translated-quotes.py`, `add-dewiktionary.py`,
   `build-works.py de`, `merge-machine-translations.py`, `build-phrases.py` (each file's header says what it takes),
   (`clean-excerpts.py all` straight after the translations: it drops false translations, twins and catalogue numbers; then `adjective-after-noun.py`),
   then `build-grammar.py <slim dir> all`, last, since it reads the served files. It needs the FORMS=1 extraction.
9. `node scripts/build-examples-index.js`, `node scripts/build-division-index.js`, then `build-form-index.js <vendor-data dir>`
   (search by inflected form or other alphabet), `build-english.js` and `build-where.js` (Learn), `node scripts/build-map-names.js` (the
   familiar word each family goes by; `SHOW=1` lists them), `node scripts/pack-map.js`,
   `npm run stamp`, `npm test`.
10. `node scripts/report-lexeme-graph.js <old graph dir>` → counts and checks against the previous map.

`graph/info.json` carries a build stamp; the reader's files carry the same one, and `test/reader-map.test.js`
checks they agree.

**How a word gets its source** (`build-lexeme-graph.js`, `build-map-index.js`): what an entry says of itself comes first, then
lists of descendants, then what other entries say in passing. A cited form is matched to a page by its spelling, long marks,
meaning and the sources the citing text goes on to name; where they disagree it gets a point of its own, so *order* isn't put
under a namesake of *ōrdō*. Where a text says "unknown", nothing else supplies a source. Change a rule, then compare the
lines of common words before and after: most mistakes show up as lines that jump to an unrelated word.

**How the reader reads a word** (`reader_resolve.py`): obsolete and "spelling of" entries lose (peut →
pouvoir); pronouns, articles and prepositions win on an exact match; an inflection wins when its lemma is
frequent (gewesen → sein); else the exact entry. `review/reader-overrides.tsv` settles hand-checked words by
choosing among entries. In quotation data `w` is `[start, length, id, runner-up?]`; −1 unknown, −2 a name.

**English records** (`words/`): `whole-entries.js <English dump>` gives each word every sense, in the dictionary's order, with the
etymology of its first; it removes words the dictionary doesn't have. `entry-text.js` cleans templates and editors' notes out of
any entry's text. `restore-full-text.py <vendor-data dir>` finds cut or garbled text in the extracts and puts the
whole of it back. A name is filed in lower case (*america*); the map's label has it as written.

**Definitions** (`definitions.py`): the extraction keeps every real sense as `gl` ([gloss, flag]: 1 = a grammatical
function, 2 = only points at another word). The shown line drops pointers beside a real meaning and puts meanings
before usage notes. To redo only these: `apply-definitions.py <slim dir> all --apply`, then `npm run stamp`.

`PLAN-GRAMMAR.md`: what is decided for the grammar cards and the quiz rework, which aren't built yet.

`review/`: `ranks.tsv` (word frequency ranks, used by the builds), `reader-overrides.tsv`, `phrase-skip.tsv`,
`decisions.log` (past word-by-word judgements), `parity-graph-report.txt` (the last map build's report).
