# Carta: design

What has been decided, so it isn't decided again. Change this file when a decision changes.

## What it is

One map and four divisions. The map is the etymology of four languages on equal footing (English,
Français, Deutsch, Latina) with their ancestors. It is not a progress record. The hand (bottom right) opens
**Explore · Learn · Search · Saved** and nothing else. Each division keeps its own place on the map.

**What matters most:** getting about easily; a map that looks good, where distance and spacing mean something and
each level of zoom shows what makes sense there; entries that are whole and right. It has one reader, who would
rather wait than get something half-done, so quality comes before speed, and nothing has to stay the way it was.

Rules that settle most questions:

- Fewest buttons that still reach everything in two taps. Nothing does a job twice.
- One source, the dictionary. If it lacks something, say so; don't fill the gap from another dataset and
  don't write it. No generated text in the app. Embeddings may place things, never describe them.
- The source is taken to be right. When the map or a card disagrees with it, the import is wrong: fix the import.
- A quick look (callout, a search row, a label) may shorten; the card never does. It shows every sense and the whole
  etymology, in every language.
- The interface never names the dictionary's site. Languages are named in their own language.
- Nothing covers text. Every surface can be closed the way it was opened.

## The look

Joseph Priestley, *A New Chart of History* (1769): one ink on laid paper, hand-washed families, engraved
rules, small capitals, a graduated scale for time. Every element must come from that sheet. There is only
this look; earlier ones (Ortelius, Blueprint, Planisphere, Netscape) are in git history before 2027.

## The map

- **Radius is time** from a family's oldest ancestor, on a log scale. **Neighbours are relations**: inside the region
  of its branch, a family stands by the ones it shares words with, then by those that mean something alike; small
  families gather round the big one they have most to do with, and the outermost take the free seats, so each group fills its circle. The build prints how many neighbours are kin.
- **A family goes by a word you know**, with its oldest form small beneath: *water* over *wed-*. The word is one of the
  family's own, chosen by how common it is and how close to the root's meaning (`build-map-names.js`), in the first of
  the languages shown that has one.
- **Each zoom has its own names**: the whole chart, language groups and the largest families; closer, every family;
  closest, the words. A tap goes one level in (group, family, word), Step out one level back; a word opens only once
  its family is big enough to read. Empty paper or Escape lets go of a word without moving the map.
- **A form hangs from its word** (*children* from *child*, *did* from *do*), unless it has a history of its own.
- **A line never stops early if the dictionary says more.** *Reader* goes by way of its Old English form and then joins *read*, since the
  dictionary calls it "read + -er"; a plural or case form (*days*, *arms*) goes on by its base word. Where a word's own page is unsure but
  a later word's text names a source, the line goes on and the card says perhaps. An English word's line is never lent to its French,
  German or Dutch source.
- **A loanword hangs from the word it was borrowed from** (German *Zoom* from English *zoom*, English *hotel* from
  French), dashed, in the family where the line began, however many languages it passed through. So one family holds
  all four languages, and a borrowing between two living languages counts even though neither is older.
- An open group keeps its name above it until you are deep inside; no name lies on another group's ground, a tap on a title that lies over its own families goes to the family under it, and a tap on a
  name goes to the group it names. A phone on its side puts the callout beside the map.
- **Mark = language**: disc English, ring Français, square Deutsch, triangle Latina; a tinted disc is an older
  form. **Wash and tint = the branch**. **Dashed = borrowed**. **Size = words beneath, in the languages shown.**
- Hiding a language removes its words; nothing moves. A hidden word stays as a faint waypoint when a shown
  word descends through it.
- Derivatives (*sisterly*) fold under their base and appear when it is tapped. Words with no relations, set
  phrases that are just their parts, and slang and new coinages aren't drawn until visited; Search reaches all.
- Every parent is kept (a compound has both); one is the main line, the others cross-links.
- An ending heads its own family and is no word's parent, so a shared *-os* never chains unrelated words together. An
  ending that is a word in disguise (*-cracy*, *-graph*) passes the line on to that word, and a prefix that means
  something (*hydro-*) stays in the family it came from.
- An inflected form (*paid*, *men*) stands with its word, even where the dictionary's line for the form stops short.
- What the map infers from a descendant's entry gives way to what an entry says of itself; a page that says its origin is unknown takes only a source
  its own text names, and that as "perhaps". Where a page tells an ancestor's parts (*from Arabic سُعُودِيّ, from سُعُود + …*), those are its source.
  A Latin case form (*cōnsuētūdinem*) is its word. Where the dictionary says nobody
  knows (*donkey*), the word heads its own family; where it says perhaps, the card says so, at the step the doubt is about.
- What stands for a spelling is its everyday word (*Canada* the country, *saw* the past of *see*): the page with most made from it and most
  senses, whatever its capitals; families and Search go by the same choice (`chief` in `build-map-index.js`). A long list of places or
  people so called counts as one sense, so *lake* and *hope* are the common words.
- The dates on a card say when each language was spoken. Where a line runs against them (Latin from Arabic, Middle English from the later
  Middle French) they are left out.
- Forms between recede: an older form with others under it is drawn smaller and fainter than a root or a living word, and one that hardly changes the word it comes
  from (*\*watar*, *wæter*, *water*; `alike` in `graph/map.pack`, chosen by `scripts/pack-map.js`) most of all: it is named only up close or on a lit line. All stay tappable.
- On the whole chart a language group too small for its name has it beside it. Step out is greyed there.
- *Perhaps* is kept per step: it comes from the words just before that source in the dictionary's text, so a sure step out of a doubtful one says nothing.
- A compound that ends in a participle is built on that participle (*handmade* on *made* of *make*), not on a rarer word so spelled.
- A tie to a family elsewhere is a short stub, not a line across everything between.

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
  one. It marks meaning, not wording: synonyms, other forms and slips of the finger count, and a word even the
  translation renders freely gets no mark. **Skip** teaches nothing and marks nothing. Machine translations are labelled as such.
- Tapped and missed words return on a schedule, with an ease per word; reading past a due word without
  tapping moves it on; five passes and it's learned. The level follows recent checks.
- At most 300 words are being learned at once; the quiz asks only those that are due, and says how many.
- With the keyboard up the excerpt keeps its place above it: the source line goes, long excerpts set smaller. A long answer scrolls
  in its own box. On a phone on its side the two stand side by side, and a word's window shares the right half with your English.
- Nothing you began is lost: leave an excerpt or a story for another and it waits with your English. An example tapped on a
  card opens at once. A new level keeps it too. A story begun again starts over on every device. When nothing loads, the page says so and offers another try; when the device
  has no room left, Learn says so and keeps your work until Carta closes.
- There is one quiz page for all languages.

## Search and Saved

Search is words only, inflected forms understood; the living languages rank above Latin. The word itself comes first, then what it is a form of, so *schon* finds *schon* before *schonen*. A form of a common word comes before
a rare word so spelled (*made* of *make*), a common word before a rare one that is only spelled like its form (*mouse* for *mice*), a spelling far commoner in French or German than in English is looked up there first (*suis*, *wurde*),
a shortened form finds what it is short for (*we're*), a hyphen or a space makes no difference, and endings can be
looked up (*-ment*). Opening a result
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
