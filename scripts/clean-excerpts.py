#!/usr/bin/env python3
"""clean-excerpts.py: a last pass over the excerpts Learn shows (reader/<lc>/q/), in place. Run after every step that adds
excerpts or translations, before build-phrases, build-examples-index and build-where.

    python3 scripts/clean-excerpts.py [fr|de|all] [--dry]

  * a "translation" that is the title of the English edition, a note to the source's editors, or not English is dropped
  * an editor's label before the words ("übertragen: „…“") goes; the words and their places are untouched otherwise
  * the source line keeps author, title, publisher, year and page; ISBNs, links and catalogue notes go
  * of two excerpts that are the same sentence, the one with a published translation stays, else the longer"""
import collections, glob, json, os, re, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
LABEL = re.compile(r"^\s*(?:\[[^\]]{1,40}\]\s*)?(?:übertragen|bildlich|umgangssprachlich|veraltet|veraltend|scherzhaft|ironisch|figürlich|salopp|gehoben|abwertend|sprichwörtlich|poetisch|au figuré|figuré|par extension|littéraire)\s*:\s*", re.I)
EN = set("the of and to in is was that it he she for with his her as on not be had have at by they you this are from but were which an we there all would who their been has when if will no more what so out up my your one do me them him can could than into some then".split())
OTHER = {"de": set("der die das und ist nicht ein eine mit den von zu auf sich dem des im er sie es wir ich war als auch wie bei nach".split()), "fr": set("le la les des une est dans que qui pas pour sur au avec il elle ne se ce son sa je nous vous était plus par".split())}
words = lambda s: re.findall(r"[^\W\d_]+", s.lower())
SMALL = set("a an the of and or in on to for with at by from as but without into".split())


def is_title(en, t):
    """Intrigue and Love; Youth Without God / The Age of the Fish"""
    w = re.findall(r"[A-Za-z][\w'’-]*", en)
    return len(w) >= 2 and not re.search(r"[.!?…”\"]\s*$", en) and all(x[0].isupper() or x.lower() in SMALL for x in w) and len(en) < len(t) * 0.8 and len(words(t)) >= 5


def good_en(en, t, lc, uses):
    if re.search(r"please add|translation of this quotation|^\W*$|^\W*(?:Sous-entendu|c’est-à-dire|C'est-à-dire|Remarque|Anmerkung)\b|^[⁰¹²³⁴-⁹]", en, re.I): return None
    if re.match(r"^[^.!?]{4,60}: The (?:Story|Life|Tale|History) of [^.!?]{3,60}\.?$", en): return None
    en = re.sub(r"\s*\[(?:lit(?:erally)?\b|since\b|plural\]|singular\]|the general|detached|note\b)[^\]]*\]", "", en)      # the translator talking to other translators
    en = re.sub(r"\s*\[(?:plural|singular|literal|sic)\]", "", en)
    en = re.sub(r"\s*https?://\S+", "", en).strip()
    if uses > 1 or is_title(en, t): return None
    if len(re.findall(r"[\u0370-\u05ff\u0900-\uffef]", en.replace("\u2019", ""))) > len(en) * 0.2: return None
    w = words(en); a = sum(x in EN for x in w); b = sum(x in OTHER[lc] for x in w)
    if b > a and b >= 3 or a == 0 and len(w) >= 7: return None
    if len(en) > 60 and len(en) > 2.6 * len(t): return None      # the page's whole passage, not this sentence
    return en


def clean_ref(r, has_en, lc):
    s = re.sub(r"\s*\^\(→ WP\)|\^\.(?:pdf|djvu)[^)]*\)|^\{\{|[{}]", "", r); s = re.sub(r"\^\(([^()]*)\)", r"\1", s)
    s = re.sub(r"\.?\s*br />.*$", "", s)
    s = re.sub(r"\s*\((?:[^()]*,\s*)?URL\b[^()]*\)\.?|,?\s*\(Please provide[^)]*\)", "", s)
    s = re.sub(r"\s*Alte Version im Internet-Archiv abrufbar\.?.*$", "", s)
    s = re.sub(r"\s*#?\*(?:\s.*)?$", "", s) if not re.search(r"\*\*\*?$", s) else s
    s = re.sub(r"[,;]?\s*(?:→\s*)?(?:\(?lire (?:en ligne|dans Wikisource|sur \S+)\)?|dans la bibliothèque Wikisource)|\s*→\s*$|\s+sur Wikisource\b", "", s)
    s = re.sub(r"[.,;]?\s*\(?(?:online,?\s*)?(?:abgerufen|aufgerufen) am [^);]*\)?|[.,;]?\s*\(?[Cc]onsulté le [^);]*\)?", "", s, flags=re.I)
    s = re.sub(r"[.,;]?\s*(?:https?:\s*/\s*/\s*|www\.)[^\s,;)]+", "", s)
    s = re.sub(r"[.,;]?\s*\(?(?:Zitiert|Zitert|zit\.) nach (?:Google[- ]Books|DWDS|Deutsche[ms] Textarchiv|Wikisource|Projekt Gutenberg)[^()]*\)?\.?", "", s, flags=re.I)
    s = re.sub(r"\s*(?:Fehler bei|Erstes Vorkommen|Kursiv|›[^‹]*‹ kursiv|Im Original|Die Kursiv|Dort |Hier )[^.]*(?:korrigiert|gedruckt|hervorgehoben|übernommen|kursiv)\b[^.]*\.?.*$", "", s)
    s = re.sub(r"\s*(?:Englisch|Französisch|Schwedisch|Norwegisch|Dänisch|Italienisch|Spanisch|Russisch|Niederländisch|Isländisch|Original(?:ausgabe)?|Erstmals|Erstausgabe)(?: (?:erschienen|erstmals))? \d{4}(?: (?:erschienen|veröffentlicht))?\.?(?=\s|$)", "", s)
    s = re.sub(r",?\s*(?:DNB|OCLC|DOI)\s*:?\s*[\dXx/.\-]+", "", s)
    s = re.sub(r"[.,;]?\s*[Cc]onsulté le\s*$|[.,;]?\s*\((?:[Zz]iti?ert nach Google[^()]*|(?:Zu lesen|E-Book|Online) bei Google Books)\)?|[.,;]?\s*E-Book bei Google Books\.?|[.,;]?\s*zitiert nach Google\s*(?:Books)?\.?$|,\s*Wikisource(?=\))|\s*→ (?:Lire|lire|consulter|voir)\b.*$|[.,]?\s*(?:Texte )?(?:de l’édition de \d{4} )?procurée?(?: en ligne)? par Wikisource\b.*$|\s*\(zit\. nach Wikisource[^)]*\)|\^,?_fr[^,]*", "", s)
    s = re.sub(r"(,|;)\s*republished as\b.*$", "", s) if not has_en else s
    if not has_en: s = re.sub(r"[;,]?\s*English translation (?:from|by|under|of)\b.*$", "", s)
    s = re.sub(r",?\s*\(?\s*(?:sourced from\s*)?https?://[^\s,)]+\)?", "", s)
    s = re.sub(r",?\s*→\s*[A-Z]{3,5}\b", "", s)
    s = re.sub(r",?\s*\(?(?:e-?)?(?:ISBN|ISSN)(?:-?1[03])?\s*:?\s*(?:[\dXx][\d\-–‑ Xx]{6,}[\dXx])?\)?", "", s)
    s = re.sub(r"\s*\([^()]*;\s*(?:Nr\.?\s*|Bd\.?\s*|Band\s*)?\d+[^()]*\)", "", s)                               # (Suhrkamp-Taschenbuch ; 3442)
    s = re.sub(r"\s*\((?:Zitiert nach Google Books|Google Books)[;, ]*(?:Zitat\s*)?(Seite [^()]*?)\.?\)", r", \1", s)
    s = re.sub(r"\s*\((?:Zitiert nach|Google Books|Fehlschreibung|Originaltitel|Diese[rs]? |Kursiv)[^()]*(?:\([^()]*\)[^()]*)*\)?", "", s)
    s = re.sub(r"\s*(?:Kein(?:e)? (?:Abschreib|Schreib|Tipp|Druck)fehler|(?:Druck|Schreib|Tipp)fehler korrigiert|Kursiv gedruckt|Hervorhebung)[^.]*\.?", "", s)
    s = re.sub(r"\s\d+\.(?:[–-]\d+\.)?(?:,? (?:neubearbeitete|erweiterte|überarbeitete|durchgesehene|unveränderte|korrigierte|aktualisierte|und|Tausend\.?))* Auflage\.?(?=\s|,|$)(?!\s*\d{4})", "", s)
    m = re.match(r"^((?:[^,:\d“”«»()]{3,60},\s*){4,}[^:,\d“”«»()]{3,60}):", s)
    if m: s = m.group(1).split(",")[0] + (" u. a.:" if re.search(r"Verlag|Seite|Auflage", r) else " et al.:") + s[m.end():]
    s = re.sub(r"\s+([,.)])(?!\.)" if lc == "fr" else r"\s+([,.;:)])(?!\.)", r"\1", s); s = re.sub(r"([,;:])(?:\s*[,;:])+", r"\1", s); s = re.sub(r"\.(?:\s*\.)+(?!\.)", ".", s) if "..." not in s else s
    s = re.sub(r",\s*zitiert nach Google Books(?=\))", "", s)
    s = re.sub(r"\(\s*\)", "", s); s = re.sub(r"\s+", " ", s).strip()
    # a page or link that was cleared away leaves its lead-in behind: "…, page", "…, sourced from"
    s = re.sub(r"(?:[\s,;:(–-]+(?:pages?|pp?\.|S\.|Seite|vol\.|sourced from|retrieved(?: from| on)?|accessed(?: on)?|cited (?:in|from)|quoted (?:in|from)|available (?:at|from)|from|via|see|at|in|on|by))+[\s,.;:]*$", "", s)
    return re.sub(r"[\s,;:]+$", "", s) or r


def strip_label(q):
    m = LABEL.match(q["t"])
    if not m: return False
    t, n = q["t"], m.end(); end = len(t.rstrip())
    if t[n:n + 1] in "„“»«\"›‹" and t[end - 1] in "“”«»\"‹›": n += 1; end -= 1
    n += len(t[n:end]) - len(t[n:end].lstrip())
    q["t"] = t[n:end].rstrip()
    q["w"] = [[x[0] - n] + x[1:] for x in q["w"] if x[0] >= n and x[0] + x[1] <= end]
    for k in ("mt", "en"):
        if q.get(k): q[k] = re.sub(r"^\s*(?:figurative(?:ly)?|transferred|metaphorical(?:ly)?|colloquial(?:ly)?|in a figurative sense)\s*:\s*", "", q[k], flags=re.I).strip().strip("„“”\"")
    return True


MARK = [(re.compile(r"\s*\^\(\[\d+\]\)"), ""), (re.compile(r"\s*\^?\(*\^?\(*\[?\s*(?:sans S )?sic\s*\]?\)+|\^\(\[(?:note|sic)[^\]]*\]\)|\{\{\}\}|\^\((?:\d{1,3}|[*†])\)"), ""), (re.compile(r"\^\(([a-zà-ÿ]{1,4})\)"), r"\1"), (re.compile(r"(?<=\w)\^(?=\s|$)"), "")]
def marks(q):
    """editorial marks inside the words go, and every word's place moves with them"""
    hit = False
    for rx, to in MARK:
        while True:
            m = rx.search(q["t"])
            if not m or m.end() == m.start(): break
            new = m.expand(to); a, b = m.start(), m.end(); d = len(new) - (b - a); hit = True
            q["t"] = q["t"][:a] + new + q["t"][b:]; W = []
            for x in q["w"]:
                s, e = x[0], x[0] + x[1]
                if e <= a: W.append(x)
                elif s >= b: W.append([s + d] + x[1:])
            q["w"] = W
    return hit


def twins(qs):
    """indices to drop: the same sentence twice, give or take quotation marks, spelling and a clause more"""
    W = [words(q["t"]) for q in qs]; by = collections.defaultdict(list)
    for i, w in enumerate(W):
        if len(w) >= 5:
            for key in {("a",) + tuple(w[:5]), ("b",) + tuple(w[-5:]), ("c",) + tuple(w[2:7])}: by[key].append(i)
    drop = set()
    rank = lambda i: (bool(qs[i].get("en")), bool(qs[i].get("c")), -abs(len(qs[i]["t"]) - 140) if len(qs[i]["t"]) > 260 else len(qs[i]["t"]), -i)
    for v in by.values():
        if len(v) < 2 or len(v) > 60: continue
        for x in range(len(v)):
            for y in range(x + 1, len(v)):
                i, j = v[x], v[y]
                if i in drop or j in drop: continue
                A, B = set(W[i]), set(W[j])
                if len(A & B) >= .85 * min(len(A), len(B)) and min(len(A), len(B)) >= .4 * max(len(A), len(B)): drop.add(min(i, j, key=rank))
    return drop


def main(lc, dry):
    D = os.path.join(ROOT, "reader", lc); files = sorted(glob.glob(os.path.join(D, "q", "*.json")), key=lambda p: int(os.path.basename(p)[:-5]))
    bands = [json.load(open(f, encoding="utf-8")) for f in files]; qs = [q for b in bands for q in b]
    uses = collections.defaultdict(set)
    for q in qs:
        if q.get("en"): uses[q["en"]].add(q["t"])
    n = collections.Counter(); seen = collections.defaultdict(list)
    for q in qs:
        if q.get("en"):
            e = good_en(q["en"], q["t"], lc, len(uses[q["en"]]))
            if e != q["en"]:
                n["translations dropped" if e is None else "translations trimmed"] += 1; seen["en"].append(q["en"][:70])
                if e is None: del q["en"]
                else: q["en"] = e
        if strip_label(q): n["labels"] += 1
        if marks(q): n["marks"] += 1
        r = clean_ref(q.get("r") or "", bool(q.get("en")), lc)
        if r != (q.get("r") or ""): n["source lines"] += 1; seen["r"].append((q["r"], r)); q["r"] = r
    drop = twins(qs); n["twins"] = len(drop)
    i = 0
    for b in bands:
        keep = []
        for q in b:
            if i not in drop: keep.append(q)
            i += 1
        b[:] = keep
    print(lc, dict(n))
    if dry:
        for a, b in seen["r"][::max(1, len(seen["r"]) // 14)]: print("  ", a[:260], "\n    →", b[:260])
        print("  en:", list(dict.fromkeys(seen["en"]))[:60]); L = sorted(len(q.get("r") or "") for b in bands for q in b); print("   longest lines", L[-5:], "over 200:", sum(x > 200 for x in L)); return
    for f, b in zip(files, bands): json.dump(b, open(f, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    p = os.path.join(D, "index.json"); idx = json.load(open(p, encoding="utf-8")); ab = {}
    for bi, b in enumerate(bands):
        for q in b:
            a = ab.setdefault(q["a"], [])
            if not a or a[-1] != bi: a.append(bi)
    idx["ab"] = ab; idx["quotes"] = sum(map(len, bands)); json.dump(idx, open(p, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    a = [x for x in sys.argv[1:] if not x.startswith("--")]
    for lc in (["fr", "de"] if not a or a[0] == "all" else [a[0]]): main(lc, "--dry" in sys.argv)
