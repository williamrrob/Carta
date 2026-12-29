#!/usr/bin/env python3
"""
add-dewiktionary.py — fills German gaps in Learn from the GERMAN Wiktionary (kaikki's de-extract).

Carta's German comes from the English Wiktionary, whose German coverage is thin: everyday words
like Weichling, Bedienerin, Rücksichtnahme, Wohnzimmertür have no entry there, so the reader took
them for names or unknowns. The German Wiktionary has them, usually with an English translation
in its translation table and a Herkunft (origin) that names the word's parts. Same project, same
extractor (kaikki), so the one-source rule holds; nothing here is written by Carta.

  curl -O https://kaikki.org/dewiktionary/Deutsch/kaikki.org-dictionary-Deutsch.jsonl.gz
  python3 scripts/add-dewiktionary.py kaikki.org-dictionary-Deutsch.jsonl.gz

What it does to reader/de/ (served files; the map's graph/ is untouched):
  lex.json   + one row per German Wiktionary lemma the English edition lacks (same title absent),
             flags 4 ("from the German edition"); gloss = its English translations, else its parts
             with their English senses ("Wohnzimmer ‘living room’ + Tür ‘door’"), else its German
             definition (flags 8: Check skips it). Map index = the word it is built on (Weichling →
             weich, Wohnzimmertür → Tür), so tapping it opens that family. Row[9] = "weich + -ling".
  forms/     + inflected forms of every lemma (Weichlinge, Entschlüsse → Entschluss) not served yet.
  q/, works/ every word left unknown (-1) or taken for a name (-2) is resolved again.
Rows are appended, so every existing id stays valid. Afterwards: scripts/build-phrases.py de,
node scripts/build-examples-index.js, node scripts/build-division-index.js, npm run stamp.
A full rebuild (build-reader.py) doesn't know these rows yet: run this again after one.
"""
import collections, glob, gzip, json, os, re, sys, unicodedata, importlib.util
from wordfreq import zipf_frequency

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
spec = importlib.util.spec_from_file_location("atq", os.path.join(ROOT, "scripts", "add-translated-quotes.py"))
ATQ = importlib.util.module_from_spec(spec); spec.loader.exec_module(ATQ)
from reader_resolve import Resolver
from definitions import clean

D = os.path.join(ROOT, "reader", "de")
POS = {"Substantiv": "noun", "Adjektiv": "adj", "Verb": "verb", "Adverb": "adv", "Lokaladverb": "adv", "Temporaladverb": "adv",
       "Modaladverb": "adv", "Präposition": "prep", "Konjunktion": "conj", "Subjunktion": "conj", "Numerale": "num",
       "Interjektion": "intj", "Partikel": "particle", "Indefinitpronomen": "pron", "Personalpronomen": "pron",
       "Demonstrativpronomen": "pron", "Pronominaladverb": "adv", "Suffix": "suffix", "Präfix": "prefix"}
FORM = {"Deklinierte Form", "Konjugierte Form", "Partizip I", "Partizip II", "Komparativ", "Superlativ",
        "Dekliniertes Gerundivum", "Erweiterter Infinitiv"}
NAMES = {"Toponym", "Nachname", "Vorname", "Eigenname", "Straßenname"}
# words in a Herkunft that describe, not name a part
META = re.compile(r"^(?:Determinativkompositum|Kompositum|Komposition|Possessivkompositum|Kopulativkompositum|Ableitung|Derivat(?:em|ion)?|"
                  r"Ableitungsmorphem|Fugenelement|Substantiv|Adjektiv|Verb|Stamm|Wortstamm|Suffix|Präfix|Partizip|Konversion|"
                  r"Zusammenrückung|Zusammensetzung|Lehnwort|Kurzwort|Rückbildung|Diminutiv|Movierung|Nominalisierung|Infinitiv|"
                  r"(?:alt|mittel|früh|neu)?(?:hoch|nieder)?deutsch|althochdeutsch|mittelhochdeutsch|lateinisch|französisch|englisch|griechisch|"
                  r"italienisch|indogermanisch|germanisch|gotisch|Etymologie|Bedeutung)$", re.I)
INFLECT = ("nominative", "genitive", "dative", "accusative", "plural", "singular", "present", "past", "participle", "comparative", "superlative")

def first_sense(g):
    return re.split(r"[;,(]", g or "")[0].strip()

def main(dump):
    lex = json.load(open(os.path.join(D, "lex.json"), encoding="utf-8"))
    n0 = len(lex)
    titles = {}
    for i, r in enumerate(lex):
        if r[0] not in titles or (titles[r[0]] is not None and lex[titles[r[0]]][7] & 1 and not r[7] & 1): titles[r[0]] = i
    lemmas = {}; forms = collections.defaultdict(list); names = set()
    with gzip.open(dump, "rt", encoding="utf-8") as f:
        for line in f:
            d = json.loads(line); w = d.get("word") or ""; pt = d.get("pos_title")
            if not w or len(w) > 40: continue
            if pt in NAMES: names.add(w); continue
            if pt in FORM:
                for s in d.get("senses") or []:
                    for fo in s.get("form_of") or []:
                        l = fo.get("word")
                        if l and l not in forms[w]: forms[w].append(l)
                continue
            if pt not in POS or " " in w: continue
            for fo in d.get("forms") or []:   # its own inflection table (Weichlinge, Weichlings)
                x = fo.get("form") or ""
                if x and x != w and " " not in x and any(t in INFLECT for t in fo.get("tags") or []) and w not in forms[x]: forms[x].append(w)
            en = []
            for t in d.get("translations") or []:
                if t.get("lang_code") == "en" and t.get("word") and (t.get("sense_index") or "1").split(",")[0].strip() in ("1", "1a", ""):
                    if t["word"] not in en: en.append(t["word"])
            if not en:
                for t in d.get("translations") or []:
                    if t.get("lang_code") == "en" and t.get("word") and t["word"] not in en: en.append(t["word"])
            ety = " ".join(d.get("etymology_texts") or [])
            parts = [a for a, _ in (d.get("etymology_links") or []) if a and not META.match(a) and not a[0].isdigit()]
            de_g = ((d.get("senses") or [{}])[0].get("glosses") or [""])[0]
            if w in lemmas:   # a second entry for the same word (another sense or origin): fill what the first lacked
                L0 = lemmas[w]
                if not L0["en"]: L0["en"] = en[:4]
                if not L0["parts"]: L0["ety"], L0["parts"] = ety, parts
                if not L0["de"]: L0["de"] = de_g
                continue
            lemmas[w] = {"p": POS[pt], "en": en[:4], "ety": ety, "parts": parts, "de": de_g}
    print(f"German Wiktionary: {len(lemmas)} lemmas, {len(forms)} inflected forms, {len(names)} names")

    # only what Learn's texts use: the words still unknown (or taken for names) in an excerpt or a work, and
    # their inflected forms. All of it would be 12 MB more for the phone to load, for words no excerpt has.
    seen = set()
    for f in sorted(glob.glob(os.path.join(D, "q", "*.json"))) + sorted(glob.glob(os.path.join(D, "works", "*.json"))):
        data = json.load(open(f, encoding="utf-8"))
        for q in ([q for w in data for q in w["ps"]] if data and "ps" in data[0] else data):
            for y in q["w"]:
                if y[2] < 0:
                    raw = q["t"][y[0]:y[0] + y[1]]
                    seen.update((raw, raw[:1].upper() + raw[1:], raw[:1].lower() + raw[1:]))
    need = {w for w in seen if w in lemmas and w not in titles}
    for surf in seen:
        for l in forms.get(surf, ()):
            if l in lemmas and l not in titles: need.add(l)
    forms = {s_: ls for s_, ls in forms.items() if s_ in seen}
    lemmas = {w: L for w, L in lemmas.items() if w in need}
    print(f"used by Learn's texts: {len(lemmas)} new words, {len(forms)} forms")

    # ---- new rows: lemmas the served dictionary lacks ----
    def gloss_of(t):
        i = titles.get(t)
        return first_sense(lex[i][1]) if i is not None and not lex[i][7] & 1 else ""
    def map_of(t):
        i = titles.get(t)
        return lex[i][6] if i is not None and lex[i][6] is not None and lex[i][6] >= 0 else -1
    new = 0; by_kind = collections.Counter(); added = {}
    for w, L in lemmas.items():
        if w in titles: continue

        ety = L["ety"]
        # its parts, as the Herkunft names them: only words (or affixes) the dictionary knows
        parts = []
        if re.search(r"kompositum|zusammengesetzt|zusammensetzung|ableitung|derivat", ety, re.I):
            compound = bool(re.search(r"kompositum|zusammengesetzt|zusammensetzung", ety, re.I))
            for a in L["parts"]:
                if a.startswith("-") or a.endswith("-"):
                    if not compound: parts.append(a)   # a compound's linking -s-/-e- isn't a part
                    continue
                if a in titles or a in lemmas: parts.append(a)
            parts = parts[:3]
        compound = bool(re.search(r"kompositum|zusammengesetzt|zusammensetzung", ety, re.I))
        base = None
        if parts:
            words = [p for p in parts if not (p.startswith("-") or p.endswith("-"))]
            if words: base = words[-1] if compound else words[0]
        flags = 4
        if L["en"]: g = "; ".join(L["en"]); by_kind["English translation"] += 1
        elif parts and all(gloss_of(p) or p.startswith("-") or p.endswith("-") for p in parts):
            g = " + ".join(p + (" ‘" + gloss_of(p) + "’" if gloss_of(p) else "") for p in parts); by_kind["its parts"] += 1
        elif L["de"]:   # German quotes → the app's
            g = re.sub(r"„([^“”„]*)[“”]", r"“\1”", L["de"])[:160]; flags |= 8; by_kind["German definition"] += 1
        else: continue
        mi = map_of(base) if base else -1
        row = [w, clean(g), L["p"], round(zipf_frequency(w, "de") * 10), "", 0, mi, flags, "", " + ".join(parts) if parts else ""]
        added[w] = len(lex); lex.append(row); new += 1
    titles.update(added)
    print(f"+{new} words ({dict(by_kind)}); {sum(1 for w in added if lex[added[w]][6] >= 0)} placed on their base word's map point")

    # ---- forms: surfaces the served shards lack ----
    shards = {}
    for fn in os.listdir(os.path.join(D, "forms")): shards[fn[:-5]] = json.load(open(os.path.join(D, "forms", fn), encoding="utf-8"))
    def key(s):
        c = unicodedata.normalize("NFKD", s.lstrip("^"))[:1].lower()
        return c if "a" <= c <= "z" else "_"
    have = set(); [have.update(m) for m in shards.values()]
    nf = 0
    for surf, ls in forms.items():
        if surf in have or surf in titles: continue
        ids = [titles[l] for l in ls if l in titles]
        if not ids: continue
        shards.setdefault(key(surf), {})[surf] = ids[:2]; nf += 1
    for k, m in shards.items():
        with open(os.path.join(D, "forms", k + ".json"), "w", encoding="utf-8") as o: json.dump(m, o, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(D, "lex.json"), "w", encoding="utf-8") as o: json.dump(lex, o, ensure_ascii=False, separators=(",", ":"))
    idx = json.load(open(os.path.join(D, "index.json"), encoding="utf-8"))
    idx["formShards"] = sorted(shards)
    json.dump(idx, open(os.path.join(D, "index.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"+{nf} inflected forms")

    # ---- the excerpts and works: unknowns and "names" again ----
    tmp, lex2 = ATQ.synth_root("de")
    R = Resolver("de", tmp)
    SENT_END = re.compile(r"[.!?…:«»„“\"—–]\s*$")
    fixed = collections.Counter(); still = 0
    def redo(q):
        nonlocal still
        t = q["t"]; ch = False
        for y in q["w"]:
            if y[2] >= 0: continue
            s, n = y[0], y[1]; raw = t[s:s + n]
            initial = s == 0 or bool(SENT_END.search(t[:s]))
            ids = R.ids(raw, initial)
            if ids is None and raw.endswith("s") and raw[:1].isupper() and raw[:-1] in names: continue   # Gregors: still a name
            if ids is None: still += 1; continue
            fixed["name→word" if y[2] == -2 else "unknown→word"] += 1
            y[2:] = [ids[0]] + ([ids[1]] if len(ids) > 1 else []); ch = True
        return ch
    for f in sorted(glob.glob(os.path.join(D, "q", "*.json"))) + sorted(glob.glob(os.path.join(D, "works", "*.json"))):
        data = json.load(open(f, encoding="utf-8"))
        qs = [q for w in data for q in w["ps"]] if data and "ps" in data[0] else data
        if any([redo(q) for q in qs]):
            with open(f, "w", encoding="utf-8") as o: json.dump(data, o, ensure_ascii=False, separators=(",", ":"))
    print(f"excerpt words resolved again: {dict(fixed)}; {still} still unknown or names")

if __name__ == "__main__":
    main(sys.argv[1])
