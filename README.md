# Carta

A map of where words come from. Every English, French, German and Latin word in the dictionary, and
every older form their histories name (Latin *hospitālis*, Old French *hostel*, Proto-Indo-European
*\*gʰóstis*), is one point; the lines between them are lines of descent.

**https://williamrrob.github.io/carta/** (on an iPhone: Share → *Add to Home Screen*)

- **Explore**: the map. Tap a word for its callout, open it for its card: meanings, where it came from,
  what came from it, its doublets, examples in print. Hide or show any of the four languages.
- **Learn**: French and German excerpts to put into English, with the words you miss coming back on a
  schedule; quizzes; Kafka's stories entire; an English vocabulary quiz.
- **Search**: any word or inflected form in the four languages.
- **Saved**: words and excerpts you kept, words you're learning, settings, sync between devices.

**Reading the map.** A family is drawn around its oldest known ancestor. Distance from that centre is
time, so long branches are long histories. The mark says the language: disc English, ring Français,
square Deutsch, triangle Latina; a tinted disc is an older form. A dashed line is a borrowing. A bigger
mark has more words beneath it.

## Run it

There is no build step: `python3 -m http.server 8099`, then open http://localhost:8099.

`npm test` checks the files agree with each other (seconds, no dependencies). `npm install && npm run
test:app` drives the app in a real browser at phone and desktop size (about a minute). After changing any
served file run `npm run stamp`; it writes the version numbers that make phones fetch the new files.

How it works and how the data is made: [CLAUDE.md](CLAUDE.md). Why it is the way it is:
[DESIGN.md](DESIGN.md).

## Sources

Dictionary: Wiktionary, through the [kaikki.org](https://kaikki.org) extracts (CC BY-SA). Usage over time:
Google Books Ngrams. Whole works: public-domain texts. Type: Libre Caslon, under the SIL Open Font License
(`fonts/OFL.txt`).
