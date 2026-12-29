# Carta: design

What has been decided, so it isn't decided again. Change this file when a decision changes.

## What it is

One map and four divisions. The map is the etymology of four languages on equal footing (English,
Français, Deutsch, Latina) with their ancestors. It is not a progress record. The hand (bottom right) opens
**Explore · Learn · Search · Saved** and nothing else. Each division keeps its own place on the map.

Rules that settle most questions:

- Fewest buttons that still reach everything in two taps. Nothing does a job twice.
- One source, the dictionary. If it lacks something, say so; don't fill the gap from another dataset and
  don't write it. No generated text in the app. Embeddings may place things, never describe them.
- The interface never names the dictionary's site. Languages are named in their own language.
- Nothing covers text. Every surface can be closed the way it was opened.

## The look

Joseph Priestley, *A New Chart of History* (1769): one ink on laid paper, hand-washed families, engraved
rules, small capitals, a graduated scale for time. Every element must come from that sheet. There is only
this look; earlier ones (Ortelius, Blueprint, Planisphere, Netscape) are in git history before 2027.

## The map

- **Radius is time** from a family's oldest ancestor, on a log scale. **Neighbours are relations**: families
  that share compounds stand together, inside the region of their branch.
- **Mark = language**: disc English, ring Français, square Deutsch, triangle Latina; a tinted disc is an older
  form. **Wash and tint = the branch**. **Dashed = borrowed**. **Size = words beneath, in the languages shown.**
- Hiding a language removes its words; nothing moves. A hidden word stays as a faint waypoint when a shown
  word descends through it.
- Derivatives (*sisterly*) fold under their base and appear when it is tapped. Words with no relations, set
  phrases that are just their parts, and slang and new coinages aren't drawn until visited; Search reaches all.
- Every parent is kept (a compound has both); one is the main line, the others cross-links.
- An affix heads its own family, so a shared ending never chains unrelated roots together.

## Word, callout, card

Tapping a mark shows the **callout**: language, donor language if borrowed, word, pronunciation, first
meaning, line of descent, and two actions, **Open** and **N doublets** (draws the fork on the map). The
**card** is the same for every language: meanings, *Where it came from* (each step opens that form),
*What came from it*, doublets, examples, usage over time. The fifteen Latin short forms (*e.g.*, *cf.*, *etc.*)
also say what they stand for and list the set; that short table is hand-kept in `card.js`. Pronunciation is a plain English respelling made by
rule from the dictionary's IPA, with one fixed hint per foreign sound.

## Learn

- Landing: a row per language. Translate, quiz (only words that are due), and Kafka under Deutsch.
- The excerpt stands above your English; there is no second box. Dotted words are new to you. Tapping one
  opens a window onto the map between the two, and makes it a word you're learning.
- **Check** marks your English against the excerpt's words and shows the published translation if there is
  one. **Skip** teaches nothing and marks nothing. Machine translations are labelled as such.
- Tapped and missed words return on a schedule, with an ease per word; reading past a due word without
  tapping moves it on; five passes and it's learned. The level follows recent checks.
- There is one quiz page for all languages.

## Search and Saved

Search is words only, inflected forms understood; the living languages rank above Latin. Opening a result
swaps the page for the map and leaves it as a strip at the foot; the other results stay marked. Saved holds
words, excerpts, words being learned, and Settings (slang layer, reading speed, reset a level, updates, sync).

## Open

- **Grammar cards and the quiz rework**: decided in `PLAN-GRAMMAR.md`, not built. A word's forms and its form line
  (*dem*: dative singular, masculine or neuter) already show in Learn's window and under Check.
- **Match**: a mode for pairing doublets or cognates (proposed, not designed).
- Latin excerpts; English → Français/Deutsch/Latina translation, checked through the form tables.
- English cognates in Learn from the graph (they are still carried from an older build).
- Words only the German edition has (*Weichling*) as points of their own; today they land on a part.
- Personal and place names: whether they belong on the map.
- The sync token sits in the browser's storage, readable by any page on williamrrob.github.io.
