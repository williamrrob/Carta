#!/usr/bin/env python3
"""adjective-after-noun.py - French: a spelling that is both a noun and a form of an adjective (centrale "power plant", or of
central) is the adjective where it stands right after a noun: "Asie centrale". Only chooses between the two readings the
excerpt already carries. Run after clean-excerpts.py.

    python3 scripts/adjective-after-noun.py"""
import json, os, glob
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "reader", "fr")
lex = json.load(open(os.path.join(R, "lex.json"), encoding="utf-8"))
def pos(i): return (lex[i][2] or "").split(",") if isinstance(i, int) and 0 <= i < len(lex) and lex[i] else []
n, seen = 0, {}
for p in sorted(glob.glob(os.path.join(R, "q", "*.json")) + glob.glob(os.path.join(R, "works", "*.json"))):
    raw = open(p, encoding="utf-8").read(); d = json.loads(raw); hit = 0
    def excerpts(o):
        if isinstance(o, dict):
            if isinstance(o.get("t"), str) and isinstance(o.get("w"), list): yield o
            for v in o.values(): yield from excerpts(v)
        elif isinstance(o, list):
            for v in o: yield from excerpts(v)
    for q in excerpts(d):
        w, t = q["w"], q["t"]
        # offsets count UTF-16 units, as JavaScript does
        u = t.encode("utf-16-le")
        cut = lambda a, b: u[a * 2:b * 2].decode("utf-16-le", "replace")
        for k in range(1, len(w)):
            y, z = w[k], w[k - 1]
            if len(y) < 4 or y[3] is None or len(z) < 3: continue
            if pos(y[2])[:1] != ["noun"] or pos(y[3])[:1] != ["adj"] or lex[y[2]][0] == lex[y[3]][0]: continue
            if cut(z[0] + z[1], y[0]).strip() or cut(z[0] + z[1], y[0]) == "": continue
            before = pos(z[2]); s0, s1 = cut(z[0], z[0] + z[1]), cut(y[0], y[0] + y[1])
            if s1[:1].isupper() or s0.lower() in ("pas", "plus", "point", "nouvelle", "nouvelles", "bonne", "belle", "petite", "grande", "vieille", "jeune", "docteur"): continue   # "pas partie", "nouvelle armée"
            if before[:1] not in (["noun"], ["name"], ["proper noun"]) or "verb" in before or "prep" in before or "adj" in before: continue
            y[2], y[3] = y[3], y[2]; hit += 1
            s = cut(z[0], y[0] + y[1]); seen[s] = seen.get(s, 0) + 1
    if hit:
        n += hit
        with open(p, "w", encoding="utf-8") as f: json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
print("adjectives after a noun:", n, "·", " | ".join(sorted(seen, key=lambda s: -seen[s])[:40]))
