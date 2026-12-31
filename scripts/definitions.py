"""definitions.py — the definition line shown in Learn (inlay, Check's word list, Quiz), built from
the dictionary's own senses. Nothing is written here: senses are chosen, ordered, de-bracketed and
shortened at sense or word boundaries.

Input: the `gl` lists extract-kaikki.js writes for each part-of-speech record of an entry,
[[gloss, flag], ...] with flag 0 = plain meaning, 1 = auxiliary use, 2 = only points at another word.

    define([[["to have; to own (to possess …)", 0], ["forms the perfect aspect (have)", 1]]])
    → "to have; to own; to have, get; …; forms the perfect aspect"

Rules (Carta brief A, Nov 2026):
  - senses that only point at another word are dropped when the entry has a real meaning;
  - plain meanings come before usage notes ("Used to indicate…") and auxiliary uses
    (haben: "to have" before "forms the perfect aspect");
  - senses are taken round-robin across parts of speech (ein: "one; a, an; …");
  - bracketed notes are removed with a depth counter (nested brackets, stray closers);
  - a word already shown is not shown again (nach: "according to" once; haben: "get" once);
  - the first auxiliary use keeps a place after the plain meanings (werden: "…; will, to be going to");
  - a sense longer than SENSE_MAX is cut at a comma or word boundary; senses are added while the
    line stays within LINE_MAX (the first sense always shows).
"""
import re

SENSE_MAX = 80
LINE_MAX = 120
MAX_SENSES = 4

OPEN = {"(": ")", "[": "]"}
CLOSE = {")", "]"}


def strip_brackets(s):
    """Remove every (…) and […] span, nested or not; drop stray closers and unclosed openers."""
    out, depth = [], 0
    for c in s:
        if c in OPEN:
            depth += 1
        elif c in CLOSE:
            if depth: depth -= 1
            # a closer at depth 0 is stray: drop it
        elif depth == 0:
            out.append(c)
    return "".join(out)


def fix_quotes(s):
    """Drop curly quotes that have lost their partner, and straight double quotes when odd."""
    if s.count("“") != s.count("”"):
        s = s.replace("“", "").replace("”", "")
    if s.count('"') % 2:
        s = s.replace('"', "")
    return s


def tidy(s):
    s = fix_quotes(strip_brackets(s))
    s = re.sub(r"\s+", " ", s)
    s = re.sub(r"\s+([,;:.!?])", r"\1", s)
    s = re.sub(r"([,;])\s*(?=[,;])", "", s)          # ", ," left where a note was
    s = re.sub(r"“\s*”|‘\s*’", "", s)
    return s.strip(" ,;:")


def balanced(s):
    d = 0
    for c in s:
        if c in OPEN: d += 1
        elif c in CLOSE:
            d -= 1
            if d < 0: return False
    return d == 0 and s.count("“") == s.count("”") and s.count('"') % 2 == 0


def clean(g):
    """For a definition with no senses to rebuild from (German-edition rows, old builds)."""
    return tidy(g or "")


POINTER = re.compile(r"^(?!(?:in|on|at|by|as)\b)(?:[\w-]+\s+){0,5}(?:form|spelling|ellipsis|contraction|clipping|abbreviation|misconstruction|misspelling|variant|synonym)\s+of\b"
                     r"|^used other than figuratively|:\s*see\b", re.I)


_G = (r"(?:nominative|accusative|dative|genitive|vocative|ablative|masculine|feminine|neuter|singular|plural|first|second|third|"
      r"person|strong|weak|mixed|definite|indefinite|present|past|preterite|imperfect|subjunctive|indicative|imperative|"
      r"participle|comparative|superlative|inflection|and|or)")
ARTICLE_LABEL = re.compile(rf"^(?:{_G}[\s/,-]*)+(?:definite|indefinite) article$", re.I)   # der: "nominative masculine singular definite article, the"
FORM_PTR = re.compile(rf"^(?:{_G}[\s/,-]*)+of\s+\S+$", re.I)   # "accusative masculine singular of der"


# a word defined by what it is made from: "agent noun of lehren: one who teaches, teacher" says it itself; the
# meaning in brackets is kept ("female equivalent of Lehrer (“teacher”)")
MADE = re.compile(r"^((?:[\w-]+\s+){0,3}(?:noun|equivalent|diminutive|augmentative|gerund|form|frequentative|causative|nominali[sz]ation) of [^\s:;(]+)\s*(?:[:;]\s*(.+)|\(\s*[“\"‘](.+?)[”\"’][^)]*\))\s*$", re.S)


def own_words(g):
    m = MADE.match(g or "")
    if not m: return g
    return m.group(2) if m.group(2) else m.group(1) + ": " + m.group(3)


def is_pointer(g):
    t = tidy(g)
    return bool(POINTER.search(t) or FORM_PTR.match(t))


AUX = re.compile(r"\b(?:forms|used to form)\b", re.I)   # a grammatical function, not a meaning
MODALS = {"can", "may", "must", "shall", "will", "should", "would", "might", "could", "ought"}
USAGE = re.compile(r"^used\b(?! to form)", re.I)   # "Used to indicate temperatures…": how it is used, not what it means


def _cut(s, n):
    if len(s) <= n: return s
    head = s[:n]
    k = max(head.rfind(", "), head.rfind("; "))
    if k >= n // 2: return head[:k]
    k = head.rfind(" ")
    return fix_quotes((head[:k] if k > 0 else head).rstrip(" ,;:")) + "…"


def define(records):
    """records: one [[gloss, flag], ...] list per part of speech, in page order."""
    recs = [[(tidy(own_words(g)), 2 if is_pointer(g) else 1 if AUX.search(g) else 3 if USAGE.match(tidy(g)) else 0)
             for g, f in (r or []) if g and not g.rstrip().endswith(":")] for r in records or []]
    recs = [[(re.sub(r"(?<=[a-z])\.$", "", g), f) for g, f in r] for r in recs]   # one-sentence glosses: no closing period
    recs = [[(g, f) for g, f in r if g] for r in recs]
    order = []
    for j in range(max((len(r) for r in recs), default=0)):   # round-robin across parts of speech
        for r in recs:
            if j < len(r): order.append(r[j])
    if not order: return ""
    if any(f != 2 for _, f in order): order = [x for x in order if x[1] != 2]
    order.sort(key=lambda x: {0: 0, 3: 1, 1: 2, 2: 3}[x[1]])   # stable: meanings, usage notes, auxiliary uses
    seen, senses = set(), []
    for g, f in order:
        parts, verb = [], g.startswith("to ")
        ps = [x for x in g.split(";") if x.strip()]
        if len(ps) > 1: ps = [x for x in ps if not FORM_PTR.match(x.strip())] or ps   # den: "that; whom; accusative … of der"
        for part in ps:
            items = [i.strip() for i in part.split(",") if i.strip()]
            if len(items) > 1: items = [i for i in items if not ARTICLE_LABEL.match(i)] or items
            keep = []
            for i in items:
                if verb and not i.startswith("to ") and " " not in i and i.casefold() not in MODALS: i = "to " + i   # "to have, get": get is a verb too
                k = _key(i)
                if k not in seen: seen.add(k); keep.append(i)
            if keep: parts.append(", ".join(keep))
        if parts: senses.append((_cut(fix_quotes("; ".join(parts)), SENSE_MAX), f))
    if not senses: return ""
    # plain meanings first; the first auxiliary use always keeps a place at the end (werden: future tense)
    aux = next((s for s, f in senses if f == 1), None)
    plain = [s for s, f in senses if f != 1] or [aux]
    if plain[0] == aux: aux = None
    room = LINE_MAX - (len(aux) + 2 if aux else 0)
    line, n = plain[0], 1
    for s in plain[1:]:
        if n >= MAX_SENSES - (1 if aux else 0): break
        if len(line) + 2 + len(s) > room: continue                # too long here: a shorter later sense may fit
        line += "; " + s; n += 1
    if aux: line += "; " + aux
    return fix_quotes(line)


def _key(item):
    return re.sub(r"^(?:to|a|an|the)\s+(?=\S)", "", item.casefold())
