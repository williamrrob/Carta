#!/usr/bin/env python3
"""
build-works.py — whole works for Learn, read in order (Learn → Deutsch → Kafka).

The texts are plain files in works/<lc>/<author>/ (public domain; Kafka's from the
dh-kafka-project corpus on GitHub). Paragraphs are the text's own; a paragraph longer than
MAXW words is cut at sentence ends into pieces of about that size (Kafka's parables are often
one long paragraph). Words are resolved exactly as for the excerpts, against the SERVED
dictionary (reader/<lc>/lex.json + forms/), so taps land on the same map points.

  python3 scripts/build-works.py [de]
Writes reader/<lc>/works/<author>.json: [{id, t: title, ps: [excerpt, …]}], each excerpt in the
q/ format ({t, a, r, w}). Then run scripts/build-phrases.py (it sets phrases in these too) and
bump V in learn.js.
"""
import json, os, re, sys, importlib.util

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
spec = importlib.util.spec_from_file_location("atq", os.path.join(ROOT, "scripts", "add-translated-quotes.py"))
ATQ = importlib.util.module_from_spec(spec); spec.loader.exec_module(ATQ)
from reader_resolve import Resolver

MAXW = 90
# reading order: shortest and plainest first, The Metamorphosis last
WORKS = {"de": {"kafka": ("Franz Kafka", [
    ("gibs_auf", "Gibs auf!"), ("kleine_fabel", "Kleine Fabel"), ("das_naechste_dorf", "Das nächste Dorf"),
    ("die_wahrheit_über_sancho_pansa", "Die Wahrheit über Sancho Pansa"), ("der_aufbruch", "Der Aufbruch"),
    ("prometheus", "Prometheus"), ("von_den_gleichnissen", "Von den Gleichnissen"),
    ("eine_kaiserliche_botschaft", "Eine kaiserliche Botschaft"), ("heimkehr", "Heimkehr"),
    ("auf_der_galerie", "Auf der Galerie"), ("das_schweigen_der_sirenen", "Das Schweigen der Sirenen"),
    ("vor_dem_gesetz", "Vor dem Gesetz"), ("der_nachbar", "Der Nachbar"), ("ein_landarzt", "Ein Landarzt"),
    ("das_urteil", "Das Urteil"), ("ein_hungerkünstler", "Ein Hungerkünstler"), ("die_verwandlung", "Die Verwandlung"),
])}}

# a sentence ends at . ! ? (or … ) once any closing quote/dash after it is past, before a capital or an opening quote
SENT = re.compile(r"[.!?…][«»“”\"']?(?=\s+[»«„“\"–—-]?\s*[A-ZÄÖÜ])")

def pieces(par):
    words = par.split()
    if len(words) <= MAXW * 1.5: return [par]
    sents, a = [], 0
    for m in SENT.finditer(par): sents.append(par[a:m.end()].strip()); a = m.end()
    sents.append(par[a:].strip()); sents = [x for x in sents if x]
    out, buf = [], []
    for s in sents:
        if buf and len(" ".join(buf + [s]).split()) > MAXW: out.append(" ".join(buf)); buf = []
        buf.append(s.strip())
    if buf:
        if out and len(" ".join(buf).split()) < MAXW / 3: out[-1] += " " + " ".join(buf)   # no stub at the end
        else: out.append(" ".join(buf))
    return out

def run(lc):
    tmp, lex = ATQ.synth_root(lc)
    R = Resolver(lc, tmp)
    os.makedirs(os.path.join(ROOT, "reader", lc, "works"), exist_ok=True)
    for slug, (author, works) in WORKS[lc].items():
        out = []; unk = tot = 0
        for fid, title in works:
            text = open(os.path.join(ROOT, "works", lc, slug, fid + ".txt"), encoding="utf-8").read()
            paras = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n\s*\n|\n", text) if p.strip()]
            ps = []
            for p in paras:
                for t in pieces(p):
                    ws = []
                    for s, e, ids in R.tokens(t):
                        raw = t[s:e]
                        if ids is None:
                            if raw[:1].isupper() and s > 0 and not re.search(r"[.!?…:«»„“\"—–]\s*$", t[:s]) and R.is_name(raw): ws.append([s, e - s, -2]); continue
                            ws.append([s, e - s, -1]); unk += 1; tot += 1; continue
                        ws.append([s, e - s, ids[0]] + ([ids[1]] if len(ids) > 1 and not R.E[ids[0]].get("nm") else [])); tot += 1
                    ps.append({"t": t, "a": author, "r": author + ": " + title, "w": ws})
            out.append({"id": fid, "t": title, "ps": ps})
        path = os.path.join(ROOT, "reader", lc, "works", slug + ".json")
        with open(path, "w", encoding="utf-8") as f: json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
        print(f"{lc}/{slug}: {len(out)} works, {sum(len(w['ps']) for w in out)} paragraphs, {unk} of {tot} words unknown")

if __name__ == "__main__":
    for lc in (sys.argv[1:] or ["de"]): run(lc)
