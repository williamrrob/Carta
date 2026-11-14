#!/usr/bin/env python3
"""
mark-unadapted.py — sorts a word's "In English" list into words English really made its own and
foreign words English writing only uses as they are (Gemütlichkeit, Gleichschaltung, Weltansicht).

The English Wiktionary lists both as English entries. A word moves to the second list ("ux" in the node
details, shown as "Used as-is in English") when the dictionary itself says it was taken over unchanged:
  - its etymology starts with an unadapted borrowing ({{ubor}}, "Unadapted borrowing from …"), or
  - it was borrowed straight from German or French with exactly the source's spelling, and is a
    capitalised noun (English doesn't capitalise common nouns) or carries ä/ö/ü/ß/é/è/ç…,
and it is rare in English (wordfreq zipf < 3): kindergarten, lager and angst stay English.

  curl -O https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz
  python3 scripts/mark-unadapted.py kaikki.org-dictionary-English.jsonl.gz
Rewrites graph/n/*.json in place (en, ne, ux). Run after every build-graph-layout.js; bump V in graph.js.
"""
import glob, gzip, json, os, re, sys
from wordfreq import zipf_frequency

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHAIN = {"inh", "bor", "der", "lbor", "slbor", "ubor", "obor", "cal", "calque", "clq", "pcal", "sl", "psm", "uder"}
FOREIGN = re.compile(r"[äöüßÄÖÜéèêëàâçîïôûœ]")

def unadapted_words(dump):
    out = set()
    with gzip.open(dump, "rt", encoding="utf-8") as f:
        for line in f:
            if '"bor"' not in line and '"ubor"' not in line and "Unadapted borrowing" not in line: continue
            d = json.loads(line)
            if d.get("lang_code") != "en": continue
            w = d.get("word") or ""
            ts = [t for t in d.get("etymology_templates") or [] if t.get("name") in CHAIN and (t.get("args") or {}).get("1") == "en"]
            first = ts[0] if ts else None
            ubor = (first and first["name"] == "ubor") or (d.get("etymology_text") or "").startswith("Unadapted borrowing")
            same = first and first["name"] in ("bor", "ubor") and (first.get("args") or {}).get("2") in ("de", "fr") \
                and (first.get("args") or {}).get("3") == w and (w[:1].isupper() or FOREIGN.search(w))
            if (ubor or same) and zipf_frequency(w, "en") < 3.0: out.add(w)
    return out

def main(dump):
    ux = unadapted_words(dump)
    print(f"{len(ux)} English entries are foreign words used as they are")
    moved = nodes = 0
    for f in glob.glob(os.path.join(ROOT, "graph", "n", "*.json")):
        m = json.load(open(f, encoding="utf-8")); ch = False
        recs = m.values() if isinstance(m, dict) else m
        for d in recs:
            if not d or not d.get("en") and not d.get("ux"): continue
            allw = (d.get("en") or []) + (d.get("ux") or [])
            en = [w for w in allw if w not in ux]; x = [w for w in allw if w in ux]
            if x or "ux" in d:
                ne = d.get("ne", len(d.get("en") or []))
                d["ne"] = max(len(en), ne - (len(x) - len(d.get("ux") or [])))
                d["en"] = en
                if x: d["ux"] = x
                else: d.pop("ux", None)
                if not en: d.pop("en", None)
                ch = True; moved += len(x); nodes += 1
        if ch:
            with open(f, "w", encoding="utf-8") as o: json.dump(m, o, ensure_ascii=False, separators=(",", ":"))
    print(f"{moved} words moved to 'Used as-is in English' on {nodes} points")

if __name__ == "__main__":
    main(sys.argv[1])
