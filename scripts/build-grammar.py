#!/usr/bin/env python3
"""build-grammar.py — grammar data for Learn (PLAN-GRAMMAR.md), from the dictionary only.

    python3 scripts/build-grammar.py <dir with slim-<Lang>-<k>.jsonl made with FORMS=1> [de|fr|all]
        [--english vendor-data/kaikki-English.jsonl] [--latin-slim <dir with slim-Latin-*.jsonl>]

Reads the served reader/<lc>/ files (lex.json, q/, works/) and writes, per language:
  reader/<lc>/gram/tags.json   {"t": [tag…], "r": [[tag index…]…]}         every distinct reading
  reader/<lc>/gram/<k>.json    {surface: {lex row: [reading index…]}}      readings of the forms in Learn's texts,
                               sharded by the folded first letter (a–z, else "_"), like reader/<lc>/forms/
  reader/<lc>/gram/lemma.json  {lex row: {g, pl, po, sp, pp, dl}}          gender, plural(s), plural-only, separable
                               split ("aus.sprechen"), principal parts [past, past participle], and dl: the row the
                               vocab deck counts it as (den → der: article/pronoun/determiner rows that the
                               dictionary lists as a form of another such word)
  reader/<lc>/gram/ex.json     {"c": {term: count}, "x": {term: [[sentence, start, length, title, author]…]}}
and once, language-neutral:
  reader/grammar/terms.json    [{t, k: [tags], g, e, n: {de, fr, la}, role?}]   the term cards
Nothing is written by hand: glosses, etymologies and names are the English dictionary's.
"""
import json, os, re, sys, glob, collections, unicodedata, subprocess, difflib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
from definitions import tidy

args = [a for a in sys.argv[1:] if not a.startswith("--")]
opt = lambda k, d=None: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
SLIM = args[0]
WHICH = args[1] if len(args) > 1 else "all"
ENGLISH = opt("--english", os.path.join(ROOT, "..", "vendor-data", "kaikki-English.jsonl"))
LATIN = opt("--latin-slim", os.path.join(ROOT, "..", "vendor-data"))
LANG = {"de": "German", "fr": "French"}

# tag → the term whose card it opens (several tags can share one card)
TERM = {"nominative": "nominative", "accusative": "accusative", "dative": "dative", "genitive": "genitive",
        "vocative": "vocative", "ablative": "ablative", "locative": "locative",
        "singular": "singular", "plural": "plural", "masculine": "masculine", "feminine": "feminine", "neuter": "neuter",
        "first-person": "first person", "second-person": "second person", "third-person": "third person",
        "present": "present", "past": "past", "preterite": "preterite", "imperfect": "imperfect", "perfect": "perfect",
        "pluperfect": "pluperfect", "future": "future", "conditional": "conditional", "indicative": "indicative",
        "subjunctive": "subjunctive", "subjunctive-i": "subjunctive", "subjunctive-ii": "subjunctive",
        "imperative": "imperative", "infinitive": "infinitive", "participle": "participle", "gerund": "gerund",
        "supine": "supine", "comparative": "comparative", "superlative": "superlative", "predicative": "predicative",
        "attributive": "attributive", "strong": "strong", "weak": "weak", "active": "active", "passive": "passive",
        "reflexive": "reflexive", "historic": "past historic"}
ROLE = ["subject", "object", "direct object", "indirect object", "predicate", "clause", "main clause",
        "subordinate clause", "relative clause"]
EVERYDAY = {"present", "past", "future", "perfect", "strong", "weak", "active", "passive", "subject", "object", "clause",
            "singular", "reflexive"}   # also everyday words: an entry meaning just "the present" may mean "now"
NOUN_DROP = {"definite", "indefinite", "strong", "weak", "mixed"}      # declension columns of a noun's table
KEEP = set(TERM) | {"mixed", "definite", "indefinite", "dependent", "formal", "informal", "impersonal"}


def fold(s):
    s = unicodedata.normalize("NFD", s.lower())
    return "".join(c for c in s if unicodedata.category(c) != "Mn").replace("ß", "ss").replace("œ", "oe").replace("æ", "ae")


def shard(s):
    k = fold(s)[:1]
    return k if "a" <= k <= "z" else "_"


def sentence(t, s, n):
    a = max(t.rfind(c, 0, s) for c in ".!?;") + 1
    ends = [t.find(c, s + n) for c in ".!?;"]
    ends = [e for e in ends if e >= 0]
    b = min(ends) + 1 if ends else len(t)
    while a < s and t[a] in " »«\"'„“”–—": a += 1
    return t[a:b].strip(), s - a


def excerpts(lc):
    D = os.path.join(ROOT, "reader", lc)
    for f in sorted(glob.glob(os.path.join(D, "works", "*.json"))):
        author = os.path.basename(f)[:-5]
        for w in json.load(open(f, encoding="utf-8")):
            for p in w["ps"]: yield 0 if author == "kafka" else 1, w["t"], p.get("a", ""), p
    for f in sorted(glob.glob(os.path.join(D, "q", "*.json")), key=lambda p: int(os.path.basename(p)[:-5])):
        for q in json.load(open(f, encoding="utf-8")): yield 2, "", q.get("a", ""), q


# ---- English term cards, shared by every language
def english_terms():
    words = sorted(set(TERM.values()) | set(ROLE))
    pat = "|".join(re.escape(w) for w in words)
    out = subprocess.run(["grep", "-E", f'"word": "({pat})", "lang": "English", "lang_code": "en"', ENGLISH],
                         capture_output=True, text=True).stdout
    by = collections.defaultdict(list)
    for line in out.splitlines():
        r = json.loads(line); by[r["word"]].append(r)
    latin = set(); lnouns = []
    for p in glob.glob(os.path.join(LATIN, "slim-Latin-*.jsonl")):
        for line in open(p, encoding="utf-8"):
            if '"l":"la"' not in line: continue
            r = json.loads(line); latin.add(r["w"])
            if r.get("p") == "noun" and r.get("g"): lnouns.append((r["w"], r["g"]))
    return by, latin, lnouns


def pick(words, have, lc):
    ok = [w for w in words if w and not w.endswith("-") and " " not in w and "(" not in w]
    if lc == "de": ok = [w for w in ok if w[:1].isupper()] or ok
    for w in ok:
        if w in have: return w
    return ok[0] if ok else None


def main():
    langs = ["de", "fr"] if WHICH == "all" else [WHICH]
    eng, latin, lnouns = english_terms()
    nouns_la = lnouns
    heads = {}                      # lc → set of headwords, for checking a term's name exists
    nouns = collections.defaultdict(list)   # lc → [(noun, its first gloss)], for names whose own meaning is the term
    g_of = {}
    tcount = collections.defaultdict(dict)
    for lc in langs:
        L = LANG[lc]
        ft = collections.defaultdict(list); st = {}; lem = {}; heads[lc] = set()
        for p in glob.glob(os.path.join(SLIM, f"slim-{L}-*.jsonl")):
            for line in open(p, encoding="utf-8"):
                r = json.loads(line)
                if r.get("l") != lc: continue
                heads[lc].add(r["w"])
                if r.get("p") == "noun" and r.get("g"): nouns[lc].append((r["w"], r["g"])); g_of[(lc, r["w"])] = r["g"]
                for lemma, t in r.get("ft", []): ft[r["w"]].append((lemma, t))
                if r.get("st"): st.setdefault(r["w"], set()).update(r["st"])
                x = {k: r[k] for k in ("gn", "pl", "po", "sp", "pp") if r.get(k)}
                if x: lem.setdefault((r["w"], r.get("p")), x)
        D = os.path.join(ROOT, "reader", lc)
        lex = json.load(open(os.path.join(D, "lex.json"), encoding="utf-8"))
        rows_of = collections.defaultdict(list)
        for i, row in enumerate(lex): rows_of[row[0]].append(i)
        nounish = lambda i: "noun" in (lex[i][2] or "") and "adj" not in (lex[i][2] or "")

        def readings(s, i):
            title = lex[i][0]
            rd = set()
            for cand in {s, s.lower(), s[:1].lower() + s[1:]}:
                rd |= {t for lm, t in ft.get(cand, []) if lm == title}
                if cand == title: rd |= st.get(title, set())
            out = set()
            for t in rd:
                tags = [x for x in t.split() if x in KEEP]
                if nounish(i): tags = [x for x in tags if x not in NOUN_DROP]
                if tags: out.add(" ".join(sorted(tags)))
            return sorted(out)

        R = {}; tagsl = []; tix = {}
        def rid(r):
            if r not in R:
                for t in r.split():
                    if t not in tix: tix[t] = len(tagsl); tagsl.append(t)
                R[r] = len(R)
            return R[r]
        shards = collections.defaultdict(dict); used = set()
        ex = collections.defaultdict(list); count = collections.Counter()
        seen_pair = {}
        for rank, title, author, p in excerpts(lc):
            t = p["t"]
            for x in p["w"]:
                if len(x) < 3 or x[2] < 0: continue
                s = t[x[0]:x[0] + x[1]]; i = x[2]; used.add(i)
                key = (s, i)
                if key not in seen_pair: seen_pair[key] = readings(s, i)
                rd = seen_pair[key]
                if not rd: continue
                shards[shard(s)].setdefault(s, {})[str(i)] = [rid(r) for r in rd]
                terms = {TERM[g] for r in rd for g in r.split() if g in TERM}
                # an example marks a word whose readings all agree on the term
                agree = {tm for tm in terms if all(any(TERM.get(g) == tm for g in r.split()) for r in rd)}
                for tm in terms: count[tm] += 1
                for tm in agree:
                    if len(ex[tm]) < 400:
                        sen, off = sentence(t, x[0], x[1])
                        if 20 <= len(sen) <= 140: ex[tm].append((rank, len(sen), [sen, off, x[1], title, author]))
        G = os.path.join(D, "gram"); os.makedirs(G, exist_ok=True)
        for f in glob.glob(os.path.join(G, "*.json")): os.remove(f)
        dump = lambda name, obj: json.dump(obj, open(os.path.join(G, name), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
        rlist = [None] * len(R)
        for r, k in R.items(): rlist[k] = [tix[t] for t in r.split()]
        dump("tags.json", {"t": tagsl, "r": rlist})
        for k, m in shards.items(): dump(k + ".json", m)
        # lemma facts for the rows Learn's texts use
        lemma = {}; dl = 0
        FUNC = re.compile(r"article|pron|det")
        for i in sorted(used):
            row = lex[i]; o = {}
            for pos in (row[2] or "").split(","):
                x = lem.get((row[0], pos))
                if x:
                    if "gn" in x and pos == "noun": o["g"] = x["gn"]
                    if "pl" in x and pos == "noun": o["pl"] = x["pl"]
                    if "po" in x and pos == "noun": o["po"] = 1
                    if "sp" in x and pos == "verb": o["sp"] = x["sp"]
                    if "pp" in x and pos == "verb": o["pp"] = x["pp"]
            if FUNC.search(row[2] or ""):
                mine = set((row[2] or "").split(","))
                for lm, t in ft.get(row[0], []):
                    if {"comparative", "superlative"} & set(t.split()): continue      # mehr is not counted as viel
                    tgt = [j for j in rows_of.get(lm, []) if mine <= set((lex[j][2] or "").split(","))]   # mein (det) is not ich (pron)
                    if tgt and lm != row[0]: o["dl"] = tgt[0]; dl += 1; break
            if o: lemma[str(i)] = o
        dump("lemma.json", lemma)
        exo = {}
        for tm, a in ex.items():
            a.sort(key=lambda z: (z[0], z[1])); out = []; ss = set()
            for _, _, e in a:
                if e[0] in ss: continue
                ss.add(e[0]); out.append(e)
                if len(out) >= 6: break
            exo[tm] = out
        dump("ex.json", {"c": dict(count), "x": exo})
        tcount[lc] = count
        size = sum(os.path.getsize(f) for f in glob.glob(os.path.join(G, "*.json")))
        print(f"{lc}: readings {len(R)}, surfaces {sum(len(m) for m in shards.values())}, lemma rows {len(lemma)} "
              f"(deck counts as another word: {dl}), terms with examples {len(exo)}, gram/ {size / 1e6:.2f} MB")
    # ---- term cards
    cards = []
    for tm in sorted(set(TERM.values())) + ROLE:
        rs = eng.get(tm, [])
        gl, ety, names = "", "", collections.defaultdict(list)
        for r in rs:
            for s in r.get("senses", []):
                if not set(s.get("topics") or []) & {"grammar", "linguistics"}: continue
                g = tidy(s["glosses"][-1])
                if r["pos"] in ("noun", "adj") and len(g) > len(gl): gl = g
                if not ety and r.get("etymology_text"): ety = r["etymology_text"]
                for t in s.get("translations", []) or []:
                    if t.get("lang_code") in ("de", "fr", "la") and t.get("word"): names[t["lang_code"]].append(t["word"])
        if not gl: continue
        e1 = re.split(r"(?<=[.])\s", ety.strip(), 1)[0] if ety else ""
        n = {}
        # an entry whose whole meaning is the term ("the dative (case)") settles the name; one that only says "the
        # present" may mean "now", so it counts only with a grammar word or when the translations name it too
        whole = re.compile(rf"^(?:the |a )?{re.escape(tm)}(?: (case|mood|tense|voice))?$", re.I)
        for lc, have in (("de", heads.get("de", set())), ("fr", heads.get("fr", set())), ("la", latin)):
            first = lambda g: tidy(g).split(";")[0].split(",")[0].strip()
            ms = [(w, whole.match(first(g))) for w, g in (nouns_la if lc == "la" else nouns.get(lc, [])) if " " not in w]
            mean = [w for w, m in ms if m]
            sure = [w for w, m in ms if m and (m.group(1) or "grammar" in g_of.get((lc, w), "") or tm not in EVERYDAY)]
            near = lambda ws: sorted(ws, key=lambda w: -difflib.SequenceMatcher(None, fold(w), tm.split()[0]).ratio())
            tr = near([w for w in names.get(lc, []) if w in mean])
            w = (tr or near(sure) or [None])[0] or pick(names.get(lc, []), have, lc)
            if w: n[lc] = w
        tags = sorted(t for t, v in TERM.items() if v == tm)
        c = {"t": tm, "k": tags, "g": gl, "e": e1, "n": n}
        if tm in ROLE: c["role"] = 1
        cards.append(c)
    os.makedirs(os.path.join(ROOT, "reader", "grammar"), exist_ok=True)
    json.dump(cards, open(os.path.join(ROOT, "reader", "grammar", "terms.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    miss = sorted((set(TERM.values()) | set(ROLE)) - {c["t"] for c in cards})
    print(f"terms: {len(cards)} cards; no grammar sense in the dictionary: {miss}")
    print("names: " + ", ".join(f"{lc} {sum(1 for c in cards if lc in c['n'])}" for lc in ("de", "fr", "la")))


main()
