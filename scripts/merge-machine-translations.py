#!/usr/bin/env python3
"""
merge-machine-translations.py — puts the Mac's machine translations of Learn's excerpts into
reader/<lc>/q/ as `mt` (never `en`: `en` is the dictionary's own, published English).

The translations come from ~/carta-work/translate (Apple Translate / TranslateGemma runs), one JSON
line per excerpt: {"id": "<lc>:<sha1(text)[:16]>", "en": "…"}. The id is the excerpt's text, so the
merge holds even after the excerpt files are rebuilt; an excerpt that already has `en` is left alone.

  python3 scripts/merge-machine-translations.py <out.jsonl> [more.jsonl …]
Then bump V in learn.js.
"""
import glob, hashlib, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
mt = {}
for p in sys.argv[1:]:
    for line in open(p, encoding="utf-8"):
        try: d = json.loads(line)
        except ValueError: continue
        en = (d.get("en") or "").strip()
        if d.get("id") and en and not en.startswith("ERR"): mt[d["id"]] = en
for lc in ("fr", "de"):
    added = 0
    for f in sorted(glob.glob(os.path.join(ROOT, "reader", lc, "q", "*.json"))):
        qs = json.load(open(f, encoding="utf-8")); ch = False
        for q in qs:
            k = lc + ":" + hashlib.sha1(q["t"].encode()).hexdigest()[:16]
            if k in mt and not q.get("en") and q.get("mt") != mt[k]: q["mt"] = mt[k]; ch = True; added += 1
        if ch:
            with open(f, "w", encoding="utf-8") as o: json.dump(qs, o, ensure_ascii=False, separators=(",", ":"))
    print(f"{lc}: {added} excerpts given a machine translation")
