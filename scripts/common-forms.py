#!/usr/bin/env python3
"""common-forms.py - how common the French and German spellings are, and the same spellings in English (Zipf scale, from the
wordfreq package). scripts/build-form-index.js reads it to put the likelier word first. Run once; the result is kept.

    python3 scripts/common-forms.py > review/common-forms.json"""
import json, sys
from wordfreq import top_n_list, zipf_frequency
out = {}
for lc in ("fr", "de"):
    o = out[lc] = {}
    for w in top_n_list(lc, 60000):
        z = zipf_frequency(w, lc)
        if z < 3 or not w[0].isalpha():
            continue
        o[w] = [round(z, 2), round(zipf_frequency(w, "en"), 2)]
json.dump(out, sys.stdout, ensure_ascii=False, separators=(",", ":"))
