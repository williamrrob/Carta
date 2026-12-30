#!/usr/bin/env python3
"""restore-full-text.py: older imports cut long texts (etymologies at 400 characters, examples at 300, the source line of
an excerpt at 110). This finds the whole text in the dictionary extracts and puts it back; nothing is written here.

    python3 scripts/restore-full-text.py <vendor-data dir>            what it would do
    python3 scripts/restore-full-text.py <vendor-data dir> --apply    words/ through word.js; reader/<lc>/q/ in place

A text whose whole can't be found is ended at its last complete sentence (etymology, example) or item (source line),
so nothing stops in the middle of a word."""
import collections, glob, gzip, json, multiprocessing as mp, os, re, subprocess, sys, unicodedata
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
END = re.compile(r"[.!?…)\]”’\"'»]$")
plain = lambda s: "".join(c for c in unicodedata.normalize("NFKD", s or "") if c.isalnum()).lower()
NODE = r"(?:Proto-[\w-]+(?: Germanic| Turkic)?|(?:Ancient |Medieval |Koine )?Greek|(?:Late |Medieval |New |Vulgar )?Latin|English|French|German|Dutch|(?:Old|Middle) (?:High |Low )?\w+) [*-]*[^\s,;.]+(?: \([^)]*\))?[^\s,;.]*"
TREE = re.compile(r"Etymology tree |^" + NODE + " " + NODE + r"(?: |$)|\S(?:bor|inh|der|lbor|cal|influ)\. (?:Proto-|Latin|English|French|Old |Middle )")   # the diagram, run together
norm = lambda s: re.sub(r"\s+", " ", s or "").strip()


def ety_of(r):
    t = r.get("etymology_text") or ""
    k = re.search(r"(?m)^Etymology tree$", t)
    if k:
        t = t[k.start():]   # the diagram some open with (as in extract-kaikki.js)
        L = t.split("\n")[1:]; lang = r.get("lang") or ""; end = -1
        for k, l in enumerate(L):
            if l.startswith(lang + " ") and plain(l[len(lang) + 1:]) == plain(r.get("word")): end = k
        if end < 0:
            while end + 1 < len(L) and re.match(r"^[A-Z][\w'’-]*(?: [A-Z][\w'’-]*){0,3} [*-]?[^\s,;]+(?: \([^)]*\))?[^\s,;]*(?: ▲)?$", L[end + 1]): end += 1
        t = "\n".join(L[end + 1:])
    return norm(t)


def cut_texts():
    """word → {"e": text, "g": {i: text}, "x": {i: text}} for every text that looks cut"""
    need = {}
    for f in glob.glob(os.path.join(ROOT, "words", "*.json")):
        for w, r in json.load(open(f, encoding="utf-8")).items():
            o = {}; e = r.get("e") or ""
            if TREE.search(e[:400]) or 396 <= len(e) <= 400 or (len(e) > 110 and (e.endswith("…") or not END.search(e))): o["e"] = e
            g = {i: d["g"] for i, d in enumerate(r.get("d") or []) if len(d.get("g") or "") >= 90 and not END.search(d["g"])}
            x = {i: d["x"] for i, d in enumerate(r.get("d") or []) if 296 <= len(d.get("x") or "") <= 300}
            if g: o["g"] = g
            if x: o["x"] = x
            if o: need[w] = o
    return need


def scan_words(a):
    path, start, end, need = a; found = []
    with open(path, "rb") as f:
        f.seek(max(0, start - 1)); start and f.readline()
        while f.tell() < end:
            line = f.readline()
            if not line: break
            r = None   # the entry's own "word" may stand after those of its relations
            if any(w in need or w.lower() in need for w in (json.loads(b'"' + m + b'"') for m in set(re.findall(rb'"word": ?"((?:[^"\\]|\\.)*)"', line)))): r = json.loads(line)
            if not r or not r.get("word"): continue
            if r["word"] not in need: r["title"], r["word"] = r["word"], r["word"].lower()   # names are filed in lower case
            if r["word"] not in need: continue
            n = need[r["word"]]
            if "e" in n:
                t = ety_of(r); c = n["e"].rstrip("…").rstrip()
                if TREE.search(c[:400]):
                    if not TREE.search(t[:400]): found.append((r["word"], "e", 0, 2 if t else 1, t))
                elif len(t) > len(c) and t.startswith(c): found.append((r["word"], "e", 0, 2, t))
                elif (n["e"].endswith("…") or 396 <= len(n["e"]) <= 400) and len(t) > 60 and t[:25] == c[:25] and not t.endswith("…"): found.append((r["word"], "e", 0, 1, t))   # reworded since
            for s in r.get("senses") or []:
                g = norm((s.get("glosses") or [""])[-1])
                for i, c in n.get("g", {}).items():
                    if len(g) > len(c) + 1 and g.startswith(c): found.append((r["word"], "g", i, 2, g))
                if "x" in n:
                    for ex in s.get("examples") or []:
                        t = norm(ex.get("text"))
                        for i, c in n["x"].items():
                            if len(t) > len(c) and t.startswith(c): found.append((r["word"], "x", i, 2, t))
    return found


def refs_cut():
    need = set()
    for lc in ("fr", "de"):
        for f in glob.glob(os.path.join(ROOT, "reader", lc, "q", "*.json")):
            for q in json.load(open(f, encoding="utf-8")):
                if len(q.get("r") or "") in (109, 110): need.add(q["r"].rstrip())
    return need


def scan_refs(a):
    path, start, end, need = a; found = {}
    gz = path.endswith(".gz"); f = gzip.open(path, "rb") if gz else open(path, "rb")
    if not gz: f.seek(max(0, start - 1)); start and f.readline()
    heads = collections.defaultdict(list)
    for n in need: heads[n[:40]].append(n)
    while gz or f.tell() < end:
        line = f.readline()
        if not line: break
        if b'"ref"' not in line: continue
        for m in re.finditer(rb'"ref": ?"((?:[^"\\]|\\.)*)"', line):
            if len(m.group(1)) < 100: continue
            t = json.loads(b'"' + m.group(1) + b'"')
            for v in (t, t.strip(), norm(t)):
                for n in heads.get(v[:40], ()):
                    if len(v) > len(n) and v.startswith(n) and len(v) > len(found.get(n, "")): found[n] = norm(v)
    return found


def last_whole(t, marks):
    k = max(t.rfind(m) for m in marks)
    return t[:k + (1 if marks[0].startswith(".") else 0)].rstrip(" ,;:") if k > len(t) * 0.4 else None


def main():
    V, apply = sys.argv[1], "--apply" in sys.argv
    need = cut_texts(); refs = refs_cut()
    kinds = collections.Counter(k for o in need.values() for k in o for _ in (o[k] if isinstance(o[k], dict) else [0]))
    en = os.path.join(V, "kaikki-English.jsonl"); size = os.path.getsize(en); P = 9
    jobs = [(en, size * k // P, size * (k + 1) // P, need) for k in range(P)]
    rj = []
    for L in ("French", "German", "English"):
        p = os.path.join(V, f"kaikki-{L}.jsonl")
        if L != "English": n = max(1, os.path.getsize(p) // 400_000_000); rj += [(p, os.path.getsize(p) * k // n, os.path.getsize(p) * (k + 1) // n, refs) for k in range(n)]
    for p in glob.glob(os.path.join(V, "*Deutsch*.jsonl.gz")) + glob.glob(os.path.join(V, "*Fran*ais*.jsonl.gz")): rj.append((p, 0, 0, refs))
    with mp.Pool(9) as pool:
        A = pool.map_async(scan_words, jobs, 1); B = pool.map_async(scan_refs, rj, 1)
        got = [x for r in A.get() for x in r]; R = {}
        for r in B.get():
            for k, v in r.items():
                if len(v) > len(R.get(k, "")): R[k] = v
    best = {}
    for w, k, i, q, t in got:
        if q > best.get((w, k, i), (0, ""))[0]: best[(w, k, i)] = (q, t)
    E, D, tally = {}, collections.defaultdict(dict), collections.Counter()
    for w, o in need.items():
        if "e" in o:
            b = best.get((w, "e", 0))
            if b: E[w] = b[1]; tally["etymologies restored"] += 1
            elif 396 <= len(o["e"]) <= 400 and not END.search(o["e"]):
                t = last_whole(o["e"], (". ", "; ", "), ")); tally["etymologies ended at a sentence"] += 1
                if t: E[w] = t
        for k in "gx":
            for i, c in o.get(k, {}).items():
                b = best.get((w, k, i))
                if b: D[w][(i, k)] = b[1]; tally[{"g": "definitions", "x": "examples"}[k] + " restored"] += 1
                elif k == "x" and not END.search(c): D[w][(i, k)] = re.sub(r"\s+\S*$", "", c) + " …"; tally["examples ended at a word"] += 1
    print("looked cut:", dict(kinds), "· source lines:", len(refs)); print(dict(tally), "· source lines found whole:", len(R))
    for w in list(E)[:3]: print("  ", w, "…", E[w][-90:])
    for w in list(D)[:6]: print("  ", w, {k: v[-70:] for k, v in D[w].items()})
    if not apply: return
    def bulk(field, vals):
        ks = list(vals)
        for k in range(0, len(ks), 20000): subprocess.run(["node", os.path.join(ROOT, "scripts", "word.js"), "bulk-field", field], input=json.dumps({w: vals[w] for w in ks[k:k + 20000]}), text=True, check=True)
    if E: bulk("e", E)
    if D:
        whole = {}
        for f in glob.glob(os.path.join(ROOT, "words", "*.json")):
            for w, r in json.load(open(f, encoding="utf-8")).items():
                if w in D:
                    d = r["d"]
                    for (i, k), t in D[w].items(): d[i][k] = t
                    whole[w] = d
        bulk("d", whole)
    n = 0
    for lc in ("fr", "de"):
        for f in glob.glob(os.path.join(ROOT, "reader", lc, "q", "*.json")):
            Q = json.load(open(f, encoding="utf-8")); hit = 0
            for q in Q:
                if len(q.get("r") or "") in (109, 110):
                    c = q["r"].rstrip(); t = R.get(c) or last_whole(c, (", ", ": ", ". ", " "))
                    if t and t != q["r"]: q["r"] = t; hit += 1
            if hit: n += hit; open(f, "w", encoding="utf-8").write(json.dumps(Q, ensure_ascii=False, separators=(",", ":")))
    print("source lines mended:", n)


if __name__ == "__main__": main()
