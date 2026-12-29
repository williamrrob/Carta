#!/usr/bin/env python3
"""apply-definitions.py — rewrite the definition column of reader/<lc>/lex.json from the dictionary's
senses (scripts/definitions.py), without rebuilding the graph or the reader.

    python3 scripts/apply-definitions.py <slim dir> [fr|de|all] [--apply] [--sample word,word,…]

<slim dir> holds slim-<Language>-<k>.jsonl from scripts/extract-kaikki.js (which now carries `gl`,
every sense). Rows are matched by title, part of speech and etymology number; ids, map indexes and
everything else in a row are untouched. Rows added from the German edition (flag 4) and rows with no
matching senses only get their brackets and quotes cleaned. Dry run by default: prints counts, the
sample words, and writes the full before/after list to review/definitions-<lc>.tsv.

A full rebuild (build-lexeme-graph.js → build-reader.py) gives the same text: build-reader.py calls
definitions.define() on the `gl` the graph build now passes through.
"""
import json, os, random, re, sys, glob, collections

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
from definitions import define, clean, balanced, is_pointer

LANG = {"fr": "French", "de": "German"}
args = [a for a in sys.argv[1:] if not a.startswith("--")]
APPLY = "--apply" in sys.argv
SAMPLE = []
if "--sample" in sys.argv: SAMPLE = sys.argv[sys.argv.index("--sample") + 1].split(",")
SLIM = args[0]
which = args[1] if len(args) > 1 else "all"


def metrics(lex):
    m = collections.Counter()
    for r in lex:
        g = r[1] or ""
        if not balanced(g): m["unbalanced"] += 1
        if any(is_pointer(x) for x in g.split("; ")) and not all(is_pointer(x) for x in g.split("; ")): m["pointer beside a meaning"] += 1
        if re.search(r"(?<!\w)" + re.escape(r[0]) + r"(?!\w)", g, re.I): m["own headword"] += 1
        if re.match(r"(forms|used to form)\b", g, re.I): m["opens with a function"] += 1
        if g.endswith("…"): m["ends in …"] += 1
        m["chars"] += len(g)
    m["rows"] = len(lex)
    return m


for lc in (["fr", "de"] if which == "all" else [which]):
    by = collections.defaultdict(list)
    files = sorted(glob.glob(os.path.join(SLIM, f"slim-{LANG[lc]}-*.jsonl")), key=lambda p: int(re.search(r"-(\d+)\.jsonl$", p).group(1)))
    for p in files:
        with open(p, encoding="utf-8") as f:
            for line in f:
                r = json.loads(line)
                if r.get("l") == lc and r.get("gl"): by[r["w"]].append(r)
    path = os.path.join(ROOT, "reader", lc, "lex.json")
    lex = json.load(open(path, encoding="utf-8"))
    before = metrics(lex)
    old = [r[1] for r in lex]
    rebuilt = cleaned = nomatch = 0
    for r in lex:
        if r[7] & 4:                                   # German-edition row: no senses here
            r[1] = clean(r[1]); cleaned += 1; continue
        pos = set((r[2] or "").split(","))
        cands = [x for x in by.get(r[0], []) if x.get("p") in pos]
        if len(r) > 8:                                 # homograph: etymology number, or a build index
            v = str(r[8])
            c2 = [x for x in cands if str(x.get("n")) == v]
            cands = c2 or [x for x in cands if not x.get("n")]
        if cands:
            ns = sorted({x.get("n") or 0 for x in cands})
            cands = [x for x in cands if (x.get("n") or 0) == ns[0]]
            g = define([x["gl"] for x in cands])
            if g: r[1] = g; rebuilt += 1; continue
        r[1] = clean(r[1]); nomatch += 1
    after = metrics(lex)
    changed = [i for i, r in enumerate(lex) if r[1] != old[i]]
    print(f"{lc}: {len(lex)} rows; rebuilt from senses {rebuilt}, German-edition rows cleaned {cleaned}, no senses found {nomatch}; changed {len(changed)}")
    for k in ("unbalanced", "pointer beside a meaning", "own headword", "opens with a function", "ends in …"):
        print(f"   {k:24s} {before[k]:6d} → {after[k]:6d}")
    print(f"   {'mean length':24s} {before['chars'] / before['rows']:6.1f} → {after['chars'] / after['rows']:6.1f}")
    os.makedirs(os.path.join(ROOT, "review"), exist_ok=True)
    with open(os.path.join(ROOT, "review", f"definitions-{lc}.tsv"), "w", encoding="utf-8") as f:
        for i in changed: f.write(f"{lex[i][0]}\t{old[i]}\t{lex[i][1]}\n")
    for w in SAMPLE:
        for i, r in enumerate(lex):
            if r[0] == w: print(f"   {w} [{r[2]}]: {old[i]!r}\n      → {r[1]!r}")
    if APPLY:
        with open(path, "w", encoding="utf-8") as f: json.dump(lex, f, ensure_ascii=False, separators=(",", ":"))
        print(f"   wrote {path}")
