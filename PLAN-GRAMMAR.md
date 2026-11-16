# Grammar terms: Phase 0 measurements and decisions (Nov 16 2026)

Brief: grammar terms in Learn (B) and the Quiz rework (C). Nothing here changes the app yet.
Source: kaikki FR/DE dumps re-extracted with `FORMS=1 node scripts/extract-kaikki.js` (now keeps `ft`:
[lemma, tags] per form-of sense; and on lemmas `st` own-form tags, `gn` gender, `po` plural-only, `pl`
plural, `sp` separable split, `vc` strong/weak/irregular, `pp` [past, past participle]).
Latin: not measured; Learn has no Latin texts yet (needs the Latin pool, HANDOFF "Still open" 3).

## Decisions with Will (Nov 16)

- **Vocabulary and grammar are separate tracks.** In the vocab deck every inflected form counts as its
  lemma (bat, gebeten → bitten; dem → der; aimez → aimer). Naming a form (case, tense, mood) is a separate
  grammar quiz, later.
- **Nouns on the card and in the inlay: article and plural.** *das Gesetz, die Gesetze*. Plural-only:
  *die Leute*. Gender that differs by meaning: separate rows where the dictionary has separate entries
  (der Teil / das Teil); where it doesn't, both (*der or das Teil*). French nouns starting with a vowel: the
  indefinite article, *un arbre, des arbres*.
- **Separable verbs show the split** from the dictionary's own marking (`aus.sprechen`): *aussprechen
  (aus … sprechen)*, with principal parts as the dictionary prints them (*sprach aus, ausgesprochen*).

- **Quiz has two modes over one deck:** flashcards (Show, then Got it / Missed) and multiple choice (four
  definitions). Same words, same schedule; switching is a choice on the deck page, remembered.

- **Sentence-role terms** (subject, object, clause types…) get term cards like the rest: the dictionary's
  definition, etymology and names in the other languages; no form line or marked examples (nothing marks
  a word's role). Listed in Terms after the counted terms.

- **Rounds (Nov 16, after looking at Quizlet and Kornell 2009):** a round is the words whose interval has
  passed, at least 10 (topped up with the most-missed) and at most 20; a missed word comes back no sooner
  than 5 cards later; the round ends when every word has been right once. Near the end, when fewer than 5 words are
  left unanswered-right, they cycle among themselves (Quizlet's three-word rounds of stubborn words). The mode switch stays (no
  automatic fade from multiple choice to flashcards).
- **Later, not now:** a working set like Quizlet Learn's: a pool drawn from for several rounds, a finished word
  replaced by a new one.

## Numbers

Coverage of the data the cards need (lemma entries):
- German nouns 59,625: gender 58,961 (99%), plural listed 51,514 (86%).
- French nouns 54,172: gender 54,157 (~100%), plural listed 47,706 (88%).
- German verbs 10,981: weak 7,987, strong 2,434, irregular 452; separable split marked 4,263
  (by the head template's `.`), principal parts listed on 10,650.

Readings in running text (a word's readings = the dictionary's form-of tags for that surface under the
lemma the reader already resolved, plus the lemma's own table when the word *is* the lemma):

| | Kafka shelf (DE) | all German Learn texts | all French Learn texts |
|---|---|---|---|
| resolved words | 31,460 | 360,287 | 998,515 |
| with ≥1 tagged reading | 18,994 (60%) | 223,409 (62%) | 330,162 (33%) |
| nouns/articles/pronouns/adjectives with a case | 11,388 | 141,121 | (no case in French) |
| … whose readings all agree on case | 2,778 (24%) | 28,663 (20%) | — |
| verbs with tense/mood | 5,412 | 57,895 | 149,278 |
| … all readings agree on tense+mood | 2,898 (54%) | 31,603 (55%) | 125,107 (84%) |

So a German case question has ~2,800 eligible words in Kafka alone (dem yes, der no); enough.

Tag inventory over the Kafka shelf (tag occurrences across all readings): singular 36,023, plural 16,841,
nominative 15,131, accusative 12,954, third-person 9,495, dative 8,545, feminine 8,418, genitive 7,906,
masculine 7,493, definite 7,410, first-person 6,763, neuter 5,758, predicative 5,372, present 3,666,
strong 3,427, preterite 2,761, subjunctive-i 2,694, weak 2,417, indicative 2,374, subjunctive 2,346,
mixed 2,265, infinitive 1,334, subjunctive-ii 1,092, participle 935, past 837, imperative 513,
second-person 453, comparative 350, superlative 267. French (all texts): plural, singular, feminine,
third-person, indicative, masculine, present, past, participle, second-person, imperfect, infinitive,
first-person, subjunctive, imperative, historic (passé simple), conditional, future.

Not flattened today (word resolved to its own entry though the dictionary also lists it as a form):
Kafka 1,505 of 31,460 (4.8%). Mostly real separate words (schon ≠ schonen, mehr, fast, sich); the ones to
flatten are pronoun/article entries that are declined forms (den, denen → der). Proposed rule: when the
resolved entry is an article, pronoun or determiner and the dictionary lists the surface as a form of
another lemma, the deck counts that lemma.

Term cards (54 English grammar terms checked): 51 have an English grammar sense (kaikki `topics`
grammar/linguistics), 49 with an etymology. Not in the dictionary as grammar senses: gerundive, past
historic, separable. Names in the other languages from the grammar sense's translations: German 42,
French 41, Latin 30 of 51. Order needs care: the first translation listed is not always the noun
(dative → "Dativ-", subjunctive → "subjunktiv" before Konjunktiv); take the noun sense's list.

Added download: form readings for every surface in Learn's texts, tags interned: German 0.35 MB gzip
(358 distinct readings, 33,540 surface–lemma pairs), French 0.30 MB (107 readings). Sharded by first
letter like reader/<lc>/forms/, a page loads a small part. Current reader/<lc>/forms/: 2.0 MB each.

## Side fix found here (Part A)

Definitions now also drop a "; "-part like "accusative masculine singular of der" when the sense has
other parts (den: "that; whom").

## Next

Check-in B (mockups: design canvas "Carta · Priestley · grammar and quiz", https://claude.ai/artifact/HDj2b2NWyJpqc9BsqcBBfK, generator review/design/grammar-mocks.py): show Will these numbers and phone mockups of the form line, term card, Terms list, the Quiz
card (recall first, forms on the revealed side), round header and the deck page. Build nothing until then.
Examples on term cards: German and French from Learn's texts; Latin when Learn has Latin texts; no English.
