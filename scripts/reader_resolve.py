"""
reader_resolve.py — word → dictionary entry for the reader, over the SAME entries as the map
(g/lex-<lc>.jsonl and g/forms-<lc>.json, written by scripts/build-lexeme-graph.js).

  R = Resolver(lc, root)        # loads the lexicon, forms, frequencies
  R.token_parts(raw, initial)   # → [(start, end, [entry ids, best first] | None)] within raw
  R.readings(surface, initial)  # → [(entry id, how)] best first (how: "title" | "form" | "alt")

Ranking (no context, so it's a best guess; runners-up are kept for the tap card):
  1 an entry tagged obsolete/archaic/rare/dated, glossed "… spelling of", or a person/place name
    loses to any other reading (peut "obsolete spelling of put" → pouvoir);
  2 a closed-class entry (pronoun, article, preposition, conjunction, particle) with that exact
    spelling wins (es "it", not a form of der; mein, unser, devant);
  3 an inflection reading wins when its lemma's OTHER forms are at least 0.8× as frequent as this
    spelling and more frequent than the exact entry's own other forms (sein keeps "to be/his"
    against the pronoun form of es). Ratio examples:
    spelling (est 0.9 → être, donne 2.5 → donner, gewesen → sein; livre 0.75 stays "book", fils 0.26
    stays "son"). Frequency can't see meaning (bois 2.3 → boire, though "wood" is commoner), hence
    the hand-checked overrides and the runner-up shown on the tap card;
     In German a capitalised word that has a noun entry is never taken for a verb's form (Stellung, Treffen);
  4 otherwise the exact entry.
  review/reader-overrides.tsv (lc, surface, entry key) settles words checked by hand: it only
  chooses among existing entries.
Contractions: whole word if the dictionary has it (aujourd'hui, au, zum, peut-être); else French
elision (l', qu', jusqu'…), then hyphen parts (dit-il, a-t-elle: the euphonic t gets no entry),
German 's → es (war's), apocope hätt' → hätte, ß → ss (verdroß), each only onto a known word.
"""
import json, os, re, collections, unicodedata
from wordfreq import zipf_frequency

LETTER = "A-Za-zÀ-ÖØ-öø-ÿŒœÆæßſ"
# a word: letters (editorial [D]ie brackets allowed), joined by - ’ ' ; may end in ’/' (d' être, hätt')
WORD = re.compile(r"(?:[" + LETTER + r"]|\[[" + LETTER + r"]+\])+(?:[-’'](?:[" + LETTER + r"]|\[[" + LETTER + r"]+\])+)*[’']?")
ELIDE = re.compile(r"^(l|d|j|m|n|s|t|c|qu|jusqu|lorsqu|puisqu|quoiqu)'", re.I)
ELIDED = {"l": ["le", "la"], "d": ["de"], "j": ["je"], "m": ["me"], "n": ["ne"], "s": ["se", "si"], "t": ["te"], "c": ["ce"],
          "qu": ["que"], "jusqu": ["jusque"], "lorsqu": ["lorsque"], "puisqu": ["puisque"], "quoiqu": ["quoique"]}
CLOSED = {"pron", "det", "article", "prep", "conj", "particle", "postp", "contraction"}
DEMOTE_TAGS = {"obsolete", "archaic", "rare", "dated", "nonstandard", "misspelling"}
SENT_END = re.compile(r"[.!?…:;«»„“‚‘›‹\"(\[—–]\s*$")

def norm(s):
    """the form looked up: long s, curly apostrophe and editorial brackets normalised (same length
    is not kept: offsets always refer to the raw text)."""
    return s.replace("ſ", "s").replace("’", "'").replace("ʼ", "'").replace("[", "").replace("]", "")

# German capitalises every noun, so an unknown capitalised word is usually a compound the
# dictionary lacks (Weinhandlung = Wein + Handlung), not a name. Split it into two dictionary
# words: the last part a noun, the first any entry (a linking -s/-es/-n/-en/-e/-er allowed).
# A first part that is itself in the dictionary wins; the longest last part breaks ties
# (Literatur + Zeitschrift, not Literaturzeit + Schrift). Returns (first, last) as dictionary
# titles, or None. Same rule in learn.js (compoundOf).
LINK = ("", "s", "es", "n", "en", "e", "er")
# A last part may also be an inflected noun (Grab + Hände, Kartoffel + Feldern): noun_form(T)
# says whether T is a form of a noun. NOUN_END: German noun suffixes, enough on their own to say
# "a word, not a name" (Verspottung, Herzklopfens is caught by the split).
NOUN_END = re.compile(r"(ung|heit|keit|schaft|tion|ität|nis|tum|ismus|chen|lein)(en|s|e|n|ses|sen|se)?$")
def compound_parts(w, titles_lower, nouns, noun_form=None, _depth=0):
    best = None
    for k in range(3, len(w) - 3):
        h, t = w[:k], w[k:]
        T = t[:1].upper() + t[1:]
        if T not in nouns and not (noun_form and noun_form(T)): continue
        hl = h.lower()
        for cut in LINK:
            if cut and not hl.endswith(cut): continue
            hh = hl[:len(hl) - len(cut)] if cut else hl
            if len(hh) < 3: continue
            if hh in titles_lower:
                return (titles_lower[hh], T)          # k ascends: the first direct hit has the longest last part
            if _depth == 0 and best is None and compound_parts(hh[:1].upper() + hh[1:], titles_lower, nouns, noun_form, 1):
                best = (h[:1].upper() + h[1:], T)
    return best

class Resolver:
    def is_name(self, raw):
        """an unknown capitalised word: a name, unless (German) it splits into dictionary words"""
        if self.lc != "de": return True
        if NOUN_END.search(raw): return False
        return not compound_parts(raw, self.titles_lower, self.nouns, lambda T: any(l in self.nouns for l in self.forms.get(T, ())))

    def __init__(self, lc, root):
        self.lc = lc
        self.E = []                                   # entries (dicts from g/lex-<lc>.jsonl)
        with open(os.path.join(root, "g", f"lex-{lc}.jsonl"), encoding="utf-8") as f:
            for line in f:
                if line.strip(): self.E.append(json.loads(line))
        self.by_title = collections.defaultdict(list)
        for i, e in enumerate(self.E): self.by_title[e["t"]].append(i)
        with open(os.path.join(root, "g", f"forms-{lc}.json"), encoding="utf-8") as f: self.forms = json.load(f)
        fp = os.path.join(root, "g", f"formpos-{lc}.json")
        self.formpos = json.load(open(fp, encoding="utf-8")) if os.path.exists(fp) else {}
        for fm, ls in self.forms.items():             # some links carry a gloss: "laufen 'to run'" → laufen
            self.forms[fm] = [l if l in self.by_title else re.split(r"\s+['‘’“(]", l)[0].strip() for l in ls]
        if lc == "fr":   # a regular plural the form pages give only as a verb's (notions "we noted")
            for t in list(self.by_title):
                if len(t) > 3 and t[-1] not in "sxz" and t.islower() and t + "s" in self.forms and t not in self.forms[t + "s"] and any("noun" in (self.E[i].get("p") or []) for i in self.by_title[t]): self.forms[t + "s"].append(t)
        self.forms_of = collections.defaultdict(set)  # lemma title → its forms
        for fm, ls in self.forms.items():
            for l in ls: self.forms_of[l].add(fm)
        self.forms_or_titles = set(self.forms) | set(self.by_title)
        self.titles_lower = {}
        for t in self.by_title: self.titles_lower.setdefault(t.lower(), t)
        self.nouns = {e["t"] for e in self.E if "noun" in (e.get("p") or [])}
        self.over = {}
        p = os.path.join(root, "review", "reader-overrides.tsv")
        self.over_missing = []
        if os.path.exists(p):
            for line in open(p, encoding="utf-8"):
                if line.startswith("#") or not line.strip(): continue
                c = line.rstrip("\n").split("\t")
                if len(c) < 3 or c[0] != lc: continue
                hint = (c[3] if len(c) > 3 else "").lower()
                cands = self.by_title.get(c[2], [])
                pick = next((i for i in cands if hint and hint in " ".join(self.E[i].get("g") or []).lower()), cands[0] if cands else None)
                if pick is None: self.over_missing.append(c[1]); continue
                self.over[c[1]] = pick
        self._z = {}; self._agg = {}; self._cache = {}

    # ---- frequencies ------------------------------------------------------------------------
    def z(self, w):
        v = self._z.get(w)
        if v is None: v = self._z[w] = zipf_frequency(w, self.lc)
        return v
    def agg_other(self, lemma, surface, rivals=()):
        """frequency of a lemma's forms other than this spelling (and the lemma itself). A form it
        shares with a rival reading (verres: verre and verrer; Tage: Tag and tagen) is counted for
        neither, and in German a lower-case form that is also a capitalised noun form isn't counted
        for the verb (wordfreq can't tell tage from Tage)."""
        k = (lemma, surface, rivals)
        v = self._agg.get(k)
        if v is None:
            shared = set()
            for r in rivals:
                if r != lemma: shared |= self.forms_of.get(r, set()) | {r}
            tot = 0.0
            for fm in self.forms_of.get(lemma, set()) | {lemma}:
                if fm == surface or fm.lower() == surface.lower() or (fm in shared and fm != lemma): continue
                if self.lc == "de" and fm[:1].islower() and (fm[:1].upper() + fm[1:]) in self.forms_or_titles: continue
                tot += 10 ** self.z(fm)
            v = self._agg[k] = tot
        return v

    def demoted(self, i):
        e = self.E[i]
        if e.get("nm"): return True
        if DEMOTE_TAGS & set(e.get("q") or []): return True
        gs = e.get("g") or [""]
        # "alternative form of X", but not "anything in the form of a tree" (arbre) or "a form of dance"
        return all(re.search(r"\bspelling of\b|(?:^|\b(?:alternative|obsolete|archaic|dated|rare|old|older|variant|inflected|contracted|apocopic|elided|shortened|short|colloquial|dialectal|letter-case|unstressed|standard|nonstandard|emphatic|combining)\s+)form of\b(?! (?:address|an?|the|one)\b)|\bobsolete\b|\barchaic\b", re.sub(r"\([^)]*\)", " ", g), re.I) for g in gs)

    def alt_target(self, i):
        """the main spelling an old/variant spelling points to, if it is a known word"""
        e = self.E[i]
        for t in ([e["ao"], e["ao"].split(" ")[0]] if e.get("ao") else []) + [self.spelling_target(i)]:
            if t and (t in self.by_title or t in self.forms): return t
        return None

    def spelling_target(self, i):
        g = re.sub(r"\([^)]*\)", " ", (self.E[i].get("g") or [""])[0])
        m = re.search(r"\b(?:spelling|letter-case form|form) of (?!(?:an?|the|one)\b)([^\s,.;:()]+)", g)
        return m.group(1) if m and m.group(1) in self.by_title or (m and m.group(1) in self.forms) else None

    def entries_for(self, title):
        """entries with this title, best first: non-names, non-demoted, then the first etymology"""
        ids = self.by_title.get(title, [])
        return sorted(ids, key=lambda i: (self.demoted(i), i))

    def entry_of_form(self, form, lemma):
        """the lemma's entry this form belongs to, by its part of speech: will is the verb wollen's, not the adjective's
        (wollen "woolen"); neuve the adjective neuf's, not the numeral's. None: no entry of that kind."""
        ids = self.entries_for(lemma); ps = set((self.formpos.get(form) or {}).get(lemma) or [])
        if not ids or not ps: return ids[0] if ids else None
        fit = [i for i in ids if ps & set(self.E[i].get("p") or [])]
        if not fit and ps & {"det", "pron", "article"}: fit = [i for i in ids if {"det", "pron", "article"} & set(self.E[i].get("p") or [])]
        if not fit and ps & {"adj", "verb"}: fit = [i for i in ids if {"adj", "verb"} & set(self.E[i].get("p") or [])]   # a participle
        return fit[0] if fit else None

    # ---- readings ----------------------------------------------------------------------------
    def readings(self, s, initial=False, depth=0):
        key = (s, initial)
        if key in self._cache: return self._cache[key]
        if depth > 3: return []          # spelling links that loop (A spelling of B, B of A)
        variants = [s]
        low = s.lower()
        if low != s: variants = [low, s] if initial else [s, low]
        if self.lc == "de" and s[:1].islower(): variants.append(s[:1].upper() + s[1:])   # a noun written lower case
        best = {}                                    # entry → (score, order, how): the best way it was reached
        def add(i, how, score):
            if i not in best or score < best[i][0]: best[i] = (score, best[i][1] if i in best else len(best), how)
        fs = 10 ** self.z(s)
        for vi, v in enumerate(variants):
            vpen = vi * 0.5
            if v != s and s[:1].islower(): vpen = 4          # a capitalised noun for a lower-case word: last resort
            if v != s and s[:1].isupper() and not initial and self.lc == "de": vpen = 4   # mid-sentence capital: a noun
            title = self.entries_for(v)
            # how strong the exact entries are in their own right: their other inflections
            # (sein: ist, sind, war… — so a pronoun form "sein" of es doesn't take it)
            tstrength = max([self.agg_other(v, v) / fs if fs > 0 else 0] if any(not self.demoted(i) for i in title) else [0])
            for i in title:
                e = self.E[i]
                tgt = self.alt_target(i) if self.demoted(i) else None
                if tgt and tgt != v and self.demoted(i) and not e.get("nm"):  # an old spelling (daß → dass, gewußt → wissen)
                    for j, how in self.readings(tgt, False, depth + 1)[:2]: add(j, "alt", 2.5 + vpen)
                    add(i, "title", 5 + vpen); continue
                if self.demoted(i): add(i, "title", 5 + vpen); continue
                closed = bool(CLOSED & set(e.get("p") or []))
                add(i, "title", (0.5 if closed else 2) + vpen)
            lemmas = []; via = {}
            for l in self.forms.get(v, []):
                fm0 = v
                # a form of a form (devenue → devenu → devenir): follow up to three hops to an entry
                for _ in range(3):
                    if (self.by_title.get(l) and (fm0 is None or self.entry_of_form(fm0, l) is not None)) or l not in self.forms: break
                    fm0, l = l, self.forms[l][0]
                if l not in lemmas: lemmas.append(l); via[l] = fm0
            rivals = tuple(sorted(set(lemmas) | ({v} if title else set())))
            if title: tstrength = max(tstrength, self.agg_other(v, v, rivals) / fs if fs > 0 else 0)
            # German: a capitalised word with a noun entry of its own is that noun (Stellung, Anzug), not the verb
            # that lists it as a form
            noun = self.lc == "de" and v[:1].isupper() and any("noun" in (self.E[i].get("p") or []) and not self.demoted(i) for i in title)
            for l in lemmas:
                ratio = self.agg_other(l, v, rivals) / fs if fs > 0 else 1
                j0 = self.entry_of_form(via.get(l) or v, l)
                for j in ([j0] if j0 is not None else self.entries_for(l)[:1]):
                    closed_l = bool(CLOSED & set(self.E[j].get("p") or []))   # cette → ce, des → un
                    add(j, "form", (0.6 if closed_l else 1 if ratio >= 0.8 and ratio > tstrength and not (noun and l[:1].islower()) else 3) + vpen - min(ratio, 50) / 1000)
            if v in self.over and not (v != s and self.lc == "de" and not initial and s in self.nouns):   # wolle → wollen says nothing about Wolle
                add(self.over[v], "override", -1)
        # a capitalised word that the dictionary has as a person or place: the name (Paris, Jean, Dieu),
        # except at a sentence start where the lower-case word is a pronoun/article/preposition (Le)
        if s[:1].isupper() and self.lc == "fr":
            names = [i for i in self.by_title.get(s, []) if self.E[i].get("nm")]
            low_closed = any(v[0] <= 1.1 for i, v in best.items() if not self.E[i].get("nm"))   # a strong common reading (Le, Cette, On)
            if names and not low_closed:
                for i in names: add(i, "name", -0.5)
        r = self._cache[key] = [(i, v[2]) for i, v in sorted(best.items(), key=lambda kv: (kv[1][0], kv[1][1]))]
        return r

    def known(self, s, initial=False): return bool(self.readings(s, initial))

    # ---- tokens and contractions -----------------------------------------------------------------
    def tokens(self, text):
        out = []
        for m in WORD.finditer(text):
            s, e = m.start(), m.end()
            initial = s == 0 or bool(SENT_END.search(text[max(0, s - 3):s])) or text[:s].strip() == ""
            for part in self.token_parts(text[s:e], initial):
                out.append([s + part[0], s + part[1], part[2], initial])
        self.in_context(text, out)
        for s, e, ids, _ in out: yield (s, e, ids)

    # ---- the words around it ---------------------------------------------------------------------
    FR_ART = set("un une des du au aux mon ma mes ton ta tes son sa ses notre nos votre vos leurs ce cet cette ces chaque quelques plusieurs quel quelle quels quelles".split())
    FR_CLIT = set("le la les l' leur".split())
    FR_SUBJ = set("je j' tu il elle on nous vous ils elles ne n' me m' te t' se s' qui y en".split())
    DE_ART = set("der die das den dem des ein eine einen einem einer eines kein keine keinen keinem keiner mein meine meinen meinem meiner dein deine sein seine seinen seinem seiner ihr ihre ihren ihrem ihrer unser unsere unseren unserem unserer euer eure dieser diese dieses diesen diesem jeder jede jedes jeden jedem welcher welche welches".split())
    FR_BEFORE_VERB = set("je j' tu il on ils elles ne n' me m' te t' se s' qui y".split())
    def pos_of(self, i): return set(self.E[i].get("p") or [])
    def prefer(self, tok, text, want, avoid=(), lemma=None, form=False, hint=None):
        """put the best reading of a wanted part of speech first, if there is one that is neither old nor a name"""
        w = norm(text[tok[0]:tok[1]]).rstrip("'")
        for i, how in self.readings(w, tok[3]):
            if hint and hint not in " ".join(self.E[i].get("g") or []): continue
            if lemma and self.E[i]["t"] != lemma or form and how not in ("form", "override"): continue
            if not want & self.pos_of(i) or self.demoted(i) or self.NOISE.search((self.E[i].get("g") or [""])[0]): continue
            tok[2] = [i] + [x for x in tok[2] if x != i][:1]; return True
        return False
    def in_context(self, text, T):
        """what stands next to a word settles some of its readings: after an article a French word is no verb (les joues,
        un combat); a German capital inside a sentence is a noun; weiß is "knows" unless something is said to be white;
        gehört belongs to hören only beside haben or werden"""
        low = [norm(text[t[0]:t[1]]).lower() for t in T]
        gap = lambda k: text[T[k - 1][1]:T[k][0]] if k else "."
        near = lambda k: k > 0 and not re.search(r"[^\s'’]", gap(k))
        for k, t in enumerate(T):
            if not t[2]: continue
            i = t[2][0]; e = self.E[i]; p = self.pos_of(i)
            nxt = k + 1 if k + 1 < len(T) and not re.search(r"[^\s'’]", text[t[1]:T[k + 1][0]]) else None
            if self.lc == "fr" and low[k] in ("cher", "chère", "chers", "chères") and (nxt or k > 0): self.prefer(t, text, {"adj"}); continue   # Cher père, not the river
            if e.get("nm"): continue
            if self.lc == "fr":
                if low[k] == "a" and t[3] and nxt and text[t[0]] == "A" and text[t[1]:T[nxt][0]].isspace() and low[nxt] not in ("été", "eu"):   # A la fin: À without its accent
                    j = next(iter(self.entries_for("à")), None)
                    if j is not None: t[2] = [j]
                    continue
                if low[k] == "m" and text[t[1]:t[1] + 1] in ("ᵐ", "ˡ"):   # Mᵐᵉ, Mˡˡᵉ
                    j = self.by_title.get("Mme" if text[t[1]] == "ᵐ" else "Mlle")
                    if j: t[2] = [j[0]]
                    continue
                if low[k] == "plante" and nxt and low[nxt] in ("des", "du", "de") and re.match(r"\s+(?:des?|du|de (?:ses|mes|leurs|vos|nos|tes))\s+pieds?\b", text[t[1]:]): self.prefer(t, text, {"noun"}, hint="foot"); continue
                if low[k] == "m" and text[t[1]:t[1] + 1] == "." and self.by_title.get("M."): t[2] = [self.by_title["M."][0]]; continue
                a = low[k - 1] if near(k) else ""; b = low[k - 2] if a and near(k - 1) else ""
                if low[k] in ("été", "étés"):
                    if a in self.FR_ART or a in ("l'", "d'", "en", "cet", "plein", "dernier", "prochain", "bel") or low[k] == "étés": self.prefer(t, text, {"noun"}, lemma=low[k][:3])
                    continue
                if low[k] == "revenus" and a not in self.FR_ART and a not in ("les", "de", "d'", "leurs"):
                    j = next((x for x in self.entries_for("revenir") if "verb" in self.pos_of(x)), None)
                    if j is not None: t[2] = [j] + t[2][:1]
                    continue
                if low[k] in ("parti", "partis") and (a in self.FR_ART or a in ("le", "les", "de", "grand", "bon", "meilleur")): self.prefer(t, text, {"noun"}); continue
                if low[k] == "enceinte" and (a in self.FR_ART or a in ("l'", "d'", "vaste", "double", "première")): self.prefer(t, text, {"noun"}); continue
                # after il, qui, se… a word that could be a noun or a verb is the verb: il porte, qui court
                if p <= {"noun", "adj"} and a in self.FR_BEFORE_VERB and self.prefer(t, text, {"verb"}, form=True): continue
                if p != {"verb"} or not near(k) or e["t"] == low[k]: continue
                if a in self.FR_ART or (a in self.FR_CLIT and b not in self.FR_SUBJ): self.prefer(t, text, {"noun", "adj"})
            else:
                raw = text[t[0]:t[1]]
                if raw[:1].isupper() and not t[3] and "noun" not in p and not (CLOSED | {"num", "name"}) & p: self.prefer(t, text, {"noun"})
                a = low[k - 1] if near(k) else ""; cap = nxt is not None and text[T[nxt][0]].isupper()
                # rechts "on the right" has an entry of its own: written small it isn't the noun Recht
                if raw[:1].islower() and e["t"][:1].isupper():
                    j = next((x for x in self.entries_for(raw) if not self.demoted(x) and not self.E[x].get("nm")), None)
                    if j is not None: t[2] = [j]; i = j; e = self.E[i]; p = self.pos_of(i)
                # die Falle is the trap; in diesem Falle, zu Tode: the old dative, after a word that shows one
                if raw[:1].isupper() and raw.endswith("e") and e["t"] == raw[:-1]:
                    j = next((x for x in self.entries_for(raw) if "noun" in self.pos_of(x) and not self.demoted(x) and not self.E[x].get("nm")), None)
                    if j is not None:
                        for m in range(k - 1, max(-1, k - 6), -1):
                            if re.search(r"[.!?;:]", text[T[m][1]:t[0]]): break
                            if low[m] in ("im", "am", "zum", "vom", "beim") or re.match(r"(?:d|ein|kein|mein|dein|sein|ihr|unser|eur|dies|jen|jed|welch|solch|manch)em$", low[m]): break
                            if re.match(r"(?:die|der|zur|(?:ein|kein|mein|dein|sein|ihr|unser|eur|dies|jen|jed|welch)er?e?)$", low[m]) and low[m] not in ("ein", "kein", "mein", "dein", "sein", "unser"): t[2] = [j, i]; break
                if low[k] == "den" and near(k): self.prefer(t, text, {"article"}); continue   # after a comma it may be the relative
                if low[k] == "den" and cap: self.prefer(t, text, {"article"}); continue
                if low[k] == "einer" and raw[:1].islower() and nxt is not None and low[nxt] not in ("der", "von", "ist", "war", "hat", "aus", "in", "auf", "und", "nach"): self.prefer(t, text, {"article"}); continue
                if low[k] == "laut" and raw[:1].islower() and not (cap or nxt is not None and low[nxt] in ("dem", "der", "den", "einem", "einer", "seinem", "seiner", "ihrem", "ihrer")): self.prefer(t, text, {"adj"}); continue
                if low[k] in ("lieber", "liebe", "liebes", "lieben") and cap and (t[3] or a in self.DE_ART or not a): self.prefer(t, text, {"adj"}); continue
                clause = [low[j] for j in range(max(0, k - 12), min(len(T), k + 8)) if not re.search(r"[.!?;:,]", text[min(t[1], T[j][1]):max(t[0], T[j][0])])]
                if low[k] == "weiß" and raw[:1].islower():
                    be = {"ist", "sind", "war", "waren", "wird", "wurde", "wurden", "werden", "sein", "bin", "bleibt", "blieb"} & set(clause)
                    if be or (near(k) and low[k - 1] in ("schwarz", "ganz", "rein", "in", "so", "und")): self.prefer(t, text, {"adj"})
                    else:
                        j = next((x for x in self.entries_for("wissen") if "verb" in self.pos_of(x)), None)
                        if j is not None: t[2] = [j] + [x for x in t[2] if x != j][:1]
                elif low[k] == "gehört":
                    aux = {"habe", "hast", "hat", "haben", "habt", "hatte", "hatten", "hätte", "hätten", "wird", "werden", "wurde", "wurden", "worden"} & set(clause)
                    j = next((x for x in self.entries_for("hören" if aux else "gehören") if "verb" in self.pos_of(x)), None)
                    if j is not None: t[2] = [j] + [x for x in t[2] if x != j][:1]

    NOISE = re.compile(r"\bletter\b|abbreviation|initialism|acronym|symbol|\bspelling of\b|letter-case|surname|given name", re.I)
    def ids(self, w, initial):
        """[best, runner-up?]: the runner-up only when it is a plausible other reading (not obsolete,
        not a name, a letter or an abbreviation)"""
        r = self.readings(w, initial)
        if not r: return None
        out = [r[0][0]]
        for i, how in r[1:]:
            e = self.E[i]
            if self.demoted(i) or e.get("nm") or self.NOISE.search((e.get("g") or [""])[0]): continue
            out.append(i); break
        return out

    def token_parts(self, raw, initial=False):
        """[(start, end, ids|None)] relative to raw; ids None = not a dictionary word (a name, a typo)"""
        w = norm(raw)
        trail = w.endswith("'")
        core = w.rstrip("'")
        # 1 the whole word (aujourd'hui, peut-être, au, zum); an apostrophe at the end is an elision
        #   (d' être) or an apocope (hätt') — tried below
        if not trail and self.known(w, initial): return [(0, len(raw), self.ids(w, initial))]
        if trail and self.lc == "fr":
            m = ELIDE.match(w)
            if m and len(m.group(0)) == len(w): return [(0, len(raw), self.elided(m.group(1), initial))]
        if trail and self.lc == "de":
            for cand in (core + "e", core):
                if self.known(cand, initial): return [(0, len(raw), self.ids(cand, initial))]
        if self.known(core, initial): return [(0, len(core), self.ids(core, initial))]
        # 2 French elision: l'homme, qu'est-ce, jusqu'à
        if self.lc == "fr":
            m = ELIDE.match(core)
            if m and len(m.group(0)) < len(core):
                n = len(m.group(0))
                return [(0, n, self.elided(m.group(1), initial))] + [(a + n, b + n, x) for a, b, x in self.token_parts(raw[n:], False)]
        # 3 German 's (war's, geht's) → es
        if self.lc == "de" and re.search(r"'s$", core) and len(core) > 2:
            head = core[:-2]
            if self.known(head, initial):
                return [(0, len(head), self.ids(head, initial)), (len(head), len(core), self.ids("es", False))]
        # 4 hyphen parts: dit-il, a-t-elle (the euphonic t: no entry), donne-moi, jour-là
        if "-" in core:
            out = []; pos = 0
            for k, seg in enumerate(raw[:len(core)].split("-")):
                a, b = pos, pos + len(seg); pos = b + 1
                if not seg: continue
                if norm(seg).lower() == "t" and 0 < k: out.append((a, b, None)); continue
                out += [(a + x, a + y, ids) for x, y, ids in self.token_parts(seg, initial and k == 0)]
            if any(p[2] for p in out): return out
        # 5 ß → ss (verdroß), only onto a known word
        if self.lc == "de" and "ß" in core:
            alt = core.replace("ß", "ss")
            if self.known(alt, initial): return [(0, len(core), self.ids(alt, initial))]
        r = self.inflected(core, initial)
        return [(0, len(core), r)]

    SEP = sorted("ab an auf aus bei dar durch ein fest fort her heraus herein herum hervor herab heran herauf herunter "
                 "hin hinaus hinein hinauf hinunter hinab los mit nach nieder vor voran voraus vorbei vorüber weg weiter "
                 "zu zurück zusammen empor entgegen davon dahin daher dazu umher heim fehl frei hoch statt teil".split(), key=len, reverse=True)
    def inflected(self, w, initial):
        """last resorts, each only onto a known entry: French plural -s/-x; German adjective endings
        (blitzenden → blitzend), separable verbs (herauskam → heraus + kommen = herauskommen,
        auszubeuten → ausbeuten)"""
        if self.lc == "fr":
            if len(w) > 3 and w[-1] in "sx" and self.known(w[:-1], initial): return self.ids(w[:-1], initial)
            return None
        lw = w.lower()
        for suf in ("en", "em", "er", "es", "e"):
            b = w[:-len(suf)]
            if len(b) >= 4 and w.endswith(suf) and self.known(b, initial): return self.ids(b, initial)
        for p in self.SEP:
            if not lw.startswith(p) or len(lw) - len(p) < 3: continue
            rest = lw[len(p):]
            if rest.startswith("zu") and self.known(p + rest[2:], False): return self.ids(p + rest[2:], False)
            for cand in (rest,) + tuple(rest[:-len(x)] for x in ("en", "em", "er", "es", "e") if rest.endswith(x)):
                r = self.readings(cand, False)
                if not r: continue
                t = self.E[r[0][0]]["t"]
                if self.by_title.get(p + t): return self.ids(p + t, False)
        return None

    def elided(self, head, initial):
        for full in ELIDED.get(head.lower(), []):
            r = self.ids(full, False)
            if r: return r
        return None
