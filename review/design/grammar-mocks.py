"""Mockups for the grammar terms (B) and the Quiz rework (C), Priestley look, Nov 16 2026.
Same pattern as priestley-mocks.py: writes project/G*.dc.html and project/canvas.json for a Design canvas.
Text is real (Vor dem Gesetz, the dictionary's definitions, readings and etymology); deck counts are examples.

    python3 review/design/grammar-mocks.py <out dir>
"""
import json, os, sys, datetime
OUT = os.path.join(sys.argv[1] if len(sys.argv) > 1 else ".", "project") + "/"
os.makedirs(OUT, exist_ok=True)
INK = "#2b2119"; MUT = "#6d5d48"; RED = "#a4503a"; BLUE = "#3d5f86"; PAP = "#f1e8d3"
LAID = "repeating-linear-gradient(90deg, rgba(43,33,25,.035) 0 1px, transparent 1px 26px), repeating-linear-gradient(0deg, rgba(43,33,25,.025) 0 1px, transparent 1px 3px)"


def page(title, body, lang="en"):
    return f'''<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<title>{title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Libre+Caslon+Text:ital,wght@0,400;0,700;1,400&amp;family=Libre+Caslon+Display&amp;display=swap">
<style>
body{{margin:0}}
button{{font-family:inherit;color:{INK};background:transparent;cursor:pointer}}
.sc{{font-size:10.5px;letter-spacing:.22em;text-transform:uppercase}}
.frame{{box-sizing:border-box;background:{PAP};border:2px solid {INK};outline:.6px solid {INK};outline-offset:-6px}}
.btn{{font-size:11px;letter-spacing:.2em;text-transform:uppercase;border:1px solid {INK};min-height:44px;padding:0 16px}}
.btn.dark{{background:{INK};color:{PAP}}}
.term{{border:0;padding:0;font:inherit;color:inherit;border-bottom:1px dotted {INK};cursor:pointer}}
.hw{{font-family:'Libre Caslon Display',serif;font-weight:400}}
</style>
</helmet>
<div style="width: 390px; height: 844px; box-sizing: border-box; position: relative; overflow: hidden; background-color: {PAP}; background-image: {LAID}; font-family: 'Libre Caslon Text', Georgia, serif; color: {INK}">
{body}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":390,"height":844}}}}'>
class Component extends DCLogic {{
  renderVals() {{ return {{}}; }}
}}
</script>
</body>
</html>
'''


def T(word):
    """a tappable grammar term"""
    return f'<button type="button" class="term">{word}</button>'


def close():
    return '<button type="button" aria-label="Close" style="border: 0; font-size: 20px; min-width: 44px; min-height: 44px">×</button>'


def head(left, right=""):
    return f'<header style="display: flex; align-items: center; gap: 6px"><span class="sc" style="flex-grow: 1">{left}</span>{right}{close()}</header>'


P1 = ("Vor dem Gesetz steht ein Türhüter. Zu diesem Türhüter kommt ein Mann vom Lande und bittet um Eintritt in das "
      "Gesetz. Aber der Türhüter sagt, daß er ihm jetzt den Eintritt nicht gewähren könne.")


def mark(text, word, style):
    return text.replace(word, f'<span style="{style}">{word}</span>', 1)


HL = f"background: {INK}; color: {PAP}; padding: 0 3px"
F = {}

# G01 · Translate: tap "dem" — the inlay gains the form line
F["G01"] = ("Translate · tap a word: the form line under its meaning", f'''
  <div class="frame" style="position: absolute; inset: 10px; padding: 10px 20px 14px; display: flex; flex-direction: column; gap: 10px">
    {head("Deutsch · Kafka", '<button type="button" class="sc" style="border: 0; min-height: 44px; padding: 0 8px">Listen</button>')}
    <p lang="de" style="margin: 0; font-size: 18px; line-height: 1.5">{mark(P1, "dem", HL)}</p>
    <i style="font-size: 12px; color: {MUT}">Franz Kafka: Vor dem Gesetz</i>
    <figure style="margin: 0; position: relative; height: 250px; border: 1px solid {INK}; overflow: hidden; background: #f9f4e8">
      <svg aria-hidden="true" width="348" height="250" viewBox="0 0 348 250" style="position: absolute; left: 0; top: 0">
        <circle cx="250" cy="230" r="120" fill="none" stroke="{INK}" stroke-width=".5" opacity=".35"></circle>
        <circle cx="250" cy="230" r="70" fill="none" stroke="{INK}" stroke-width=".5" opacity=".35"></circle>
        <path d="M250 230 L190 150 L150 95" stroke="{INK}" stroke-width=".8" fill="none"></path>
        <circle cx="190" cy="150" r="3" fill="{INK}"></circle><circle cx="150" cy="95" r="4" fill="{INK}"></circle>
        <text x="158" y="92" font-family="Libre Caslon Text, serif" font-size="11" font-style="italic" fill="{INK}">der</text>
        <text x="198" y="153" font-family="Libre Caslon Text, serif" font-size="10" font-style="italic" fill="{MUT}">*so</text>
      </svg>
      <div style="position: absolute; left: 14px; top: 14px; width: 200px; background: {PAP}; border: 1px solid {INK}; padding: 8px 10px; font-size: 13px; line-height: 1.4; display: flex; flex-direction: column; gap: 4px">
        <b class="hw" style="font-size: 18px">der</b>
        <span>the; who; that; which; him, he; the one</span>
        <span lang="de" style="font-size: 12.5px; border-top: .6px solid {INK}; padding-top: 5px"><i>dem</i>: {T("dative")} {T("singular")}, {T("masculine")} or {T("neuter")}</span>
      </div>
      <button type="button" aria-label="Full screen" style="position: absolute; right: 0; top: 0; width: 44px; height: 44px; border: 0; border-left: 1px solid {INK}; border-bottom: 1px solid {INK}; background: {PAP}; font-size: 16px">⤢</button>
    </figure>
    <div style="border-top: .6px solid {INK}; padding-top: 10px; font-size: 16px; line-height: 1.5; font-style: italic">Before the law stands a doorkeeper.</div>
    <div style="margin-top: auto; display: flex; justify-content: flex-end"><button type="button" class="btn dark">Check</button></div>
  </div>''', "de")

# G02 · Checked: word-by-word list with form lines
rows = [
    ("dem", "der", "the; who; that; which; him, he; the one", f'{T("dative")} {T("singular")}, {T("masculine")} or {T("neuter")}'),
    ("Türhüter", "der Türhüter, die Türhüter", "synonym of Pförtner", f'{T("nominative")}, {T("accusative")} or {T("dative")} {T("singular")}; {T("nominative")}, {T("accusative")} or {T("genitive")} {T("plural")}'),
    ("kommt", "kommen", "to come; to arrive; to come to; to come over", f'{T("third person")} {T("singular")} {T("present")}; or {T("second person")} {T("plural")} {T("present")}; or {T("plural")} {T("imperative")}'),
    ("bittet", "bitten, bat, gebeten", "to ask, to beg, to plead, to bid, to request; to invite", f'{T("third person")} {T("singular")} {T("present")}; or {T("second person")} {T("plural")} {T("present")}, {T("subjunctive")} I or {T("imperative")}'),
    ("ihm", "es", "it, they; he; she; that, there", f'{T("dative")}'),
    ("könne", "können, konnte, gekonnt", "to be able, to have the possibility of, can", f'{T("first person")} or {T("third person")} {T("singular")}, {T("subjunctive")} I'),
]
F["G02"] = ("Checked · the word list: every reading the dictionary lists, terms tappable", f'''
  <div class="frame" style="position: absolute; inset: 10px; padding: 10px 18px 14px; display: flex; flex-direction: column; gap: 10px">
    {head("Deutsch · Checked")}
    <ul style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column">
      {"".join(f'<li style="border-top: .6px solid {INK}; padding: 9px 0; display: flex; flex-direction: column; gap: 3px"><div style="display: flex; gap: 8px; align-items: baseline"><b lang="de" style="font-size: 16px">{s}</b><span lang="de" style="font-size: 13px; color: {MUT}">{lem}</span></div><span style="font-size: 13.5px; line-height: 1.4">{g}</span><span style="font-size: 12.5px; line-height: 1.45; color: {INK}">{fl}</span></li>' for s, lem, g, fl in rows)}
    </ul>
    <i style="margin-top: auto; font-size: 12px; color: {MUT}">The list shows every reading the dictionary gives; it does not guess which one the sentence uses.</i>
  </div>''', "de")

# G03 · Term card: dative
EX = [("Vor dem Gesetz", "Vor <b>dem</b> Gesetz steht ein Türhüter."),
      ("Der Aufbruch", "Ich befahl mein Pferd aus <b>dem</b> Stall zu holen."),
      ("Heimkehr", "Die Katze lauert auf <b>dem</b> Geländer."),
      ("Vor dem Gesetz", "Aber der Türhüter sagt, daß er <b>ihm</b> jetzt den Eintritt nicht gewähren könne.")]
F["G03"] = ("Term card · dative: the dictionary's grammar sense, its etymology, its names, Kafka first", f'''
  <div class="frame" style="position: absolute; inset: 10px; padding: 10px 20px 16px; display: flex; flex-direction: column; gap: 12px">
    {head("Grammar · Term")}
    <b class="hw" style="font-size: 36px; margin-top: 4px">dative</b>
    <p style="margin: 0; font-size: 15.5px; line-height: 1.5">Denoting the case of a noun which expresses the remoter or indirect object, generally indicated in English by <i>to</i> or <i>for</i></p>
    <p style="margin: 0; font-size: 13.5px; line-height: 1.5; color: {MUT}">From Latin <i>datīvus</i> “appropriate for giving”, from <i>datus</i>, past participle of <i>dō</i> “to give”.</p>
    <dl style="margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 4px 14px; font-size: 15px; border-top: .6px solid {INK}; padding-top: 10px">
      <dt class="sc" style="align-self: center">Deutsch</dt><dd lang="de" style="margin: 0">Dativ</dd>
      <dt class="sc" style="align-self: center">Français</dt><dd lang="fr" style="margin: 0">datif</dd>
      <dt class="sc" style="align-self: center">Latina</dt><dd lang="la" style="margin: 0">datīvus</dd>
    </dl>
    <button type="button" class="btn" style="align-self: flex-start">On the map</button>
    <section style="border-top: .6px solid {INK}; padding-top: 10px; display: flex; flex-direction: column; gap: 8px">
      <span class="sc">Deutsch · in your texts</span>
      {"".join(f'<p lang="de" style="margin: 0; font-size: 15px; line-height: 1.45">{s} <i style="font-size: 12px; color: {MUT}">{w}</i></p>' for w, s in EX)}
    </section>
  </div>''')

# G04 · Learn landing with the Grammar row
def lbtn(label, sub=""):
    return f'<button type="button" class="btn" style="flex: 1; min-height: 56px; padding: 6px 10px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px"><span>{label}</span><i style="font-size: 12px; letter-spacing: 0; text-transform: none; color: {MUT}; min-height: 14px">{sub}</i></button>'
lrows = [("English", "", [("Quiz", "")]), ("Français", "Level 3", [("Translate", "continue"), ("Quiz", "")]),
         ("Deutsch", "Level 2", [("Translate", ""), ("Quiz", "")]), ("Grammar", "", [("Terms", "")])]
F["G04"] = ("Learn · landing: a Grammar row, language-neutral", f'''
  <div class="frame" style="position: absolute; inset: 10px; padding: 22px 22px; display: flex; flex-direction: column; gap: 4px">
    <header style="display: flex; align-items: center; margin-bottom: 10px"><span class="sc" style="flex-grow: 1">Learn</span></header>
    {"".join(f'<section style="border-top: .6px solid {INK}; padding: 12px 0 14px; display: flex; flex-direction: column; gap: 8px"><div style="display: flex; align-items: baseline; gap: 10px"><span style="font-size: 22px; flex-grow: 1">{n}</span><i style="font-size: 12.5px; color: {MUT}">{lv}</i></div><div style="display: flex; gap: 8px">{"".join(lbtn(a, b) for a, b in bs)}</div></section>' for n, lv, bs in lrows)}
    <i style="margin-top: auto; font-size: 12px; color: {MUT}">The grammar quiz (name the form) joins this row later.</i>
  </div>''')

# G05 · Terms list, by how often each occurs in the texts he reads
TERMS = [("singular", "36,023"), ("plural", "16,841"), ("nominative", "15,131"), ("accusative", "12,954"), ("third person", "9,495"),
         ("dative", "8,545"), ("feminine", "8,418"), ("genitive", "7,906"), ("masculine", "7,493"), ("first person", "6,763"),
         ("neuter", "5,758"), ("present", "3,666"), ("preterite", "2,761"), ("subjunctive", "2,694"), ("infinitive", "1,334")]
F["G05"] = ("Terms · listed by how often they occur in your texts", f'''
  <div class="frame" style="position: absolute; inset: 10px; padding: 10px 20px 14px; display: flex; flex-direction: column; gap: 8px">
    {head("Grammar · Terms")}
    <ol style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column">
      {"".join(f'<li style="border-top: .6px solid {INK}"><button type="button" style="border: 0; width: 100%; min-height: 44px; display: flex; align-items: baseline; gap: 10px; padding: 8px 0; text-align: left"><span style="font-size: 17px; flex-grow: 1">{t}</span><i style="font-size: 12px; color: {MUT}">{n}</i></button></li>' for t, n in TERMS)}
    </ol>
  </div>''')

# G06 · Quiz front: recall first
def qhead(left_n, pct):
    return head(f"Deutsch · Quiz", f'<span style="font-size: 13px; color: {MUT}; padding-right: 4px">{left_n} left · {pct} first try</span>')
SRCLINE = f'<p style="margin: 0; font-size: 13px; color: {MUT}">From <i>Vor dem Gesetz</i> · you have missed 4 of its words before</p>'
F["G06"] = ("Quiz · the card: the word in the sentence where you met it", f'''
  <div class="frame" style="position: absolute; inset: 10px; padding: 10px 20px 16px; display: flex; flex-direction: column; gap: 14px">
    {qhead(7, "83%")}
    {SRCLINE}
    <p lang="de" style="margin: 60px 0 0; font-size: 22px; line-height: 1.5">Zu diesem Türhüter kommt ein Mann vom Lande und <b style="border-bottom: 2px solid {INK}">bittet</b> um Eintritt in das Gesetz.</p>
    <div style="margin-top: auto; display: flex"><button type="button" class="btn dark" style="flex: 1; min-height: 56px">Show</button></div>
  </div>''', "de")

# G07 · Quiz revealed: verb with principal parts
def reveal(ctx_html, hw_html, forms_html, gloss, lang="de"):
    return f'''
  <div class="frame" style="position: absolute; inset: 10px; padding: 10px 20px 16px; display: flex; flex-direction: column; gap: 14px">
    {qhead(7, "83%")}
    {SRCLINE}
    <p lang="{lang}" style="margin: 30px 0 0; font-size: 18px; line-height: 1.5; color: {MUT}">{ctx_html}</p>
    <div style="border-top: .6px solid {INK}; padding-top: 14px; display: flex; flex-direction: column; gap: 6px">
      <b lang="{lang}" class="hw" style="font-size: 34px">{hw_html}</b>
      <span lang="{lang}" style="font-size: 15px; color: {MUT}">{forms_html}</span>
      <span style="font-size: 17px; line-height: 1.45; margin-top: 6px">{gloss}</span>
    </div>
    <div style="margin-top: auto; display: flex; gap: 8px"><button type="button" class="btn" style="flex: 1; min-height: 56px">Missed</button><button type="button" class="btn dark" style="flex: 1; min-height: 56px">Got it</button></div>
  </div>'''
F["G07"] = ("Quiz · revealed: a strong verb with its principal parts", reveal(
    f'… und <b style="color: {INK}">bittet</b> um Eintritt in das Gesetz.', "bitten", "bat, gebeten",
    "to ask, to beg, to plead, to bid, to request; to invite"), "de")
F["G08"] = ("Quiz · revealed: a separable verb, shown split, parts as printed", reveal(
    f'… ob er also später werde <b style="color: {INK}">eintreten</b> dürfen.', f'eintreten <span style="font-size: 20px; color: {MUT}">(ein … treten)</span>',
    "trat ein, eingetreten", "to enter, to come into; to occur, to eventuate; to join a club association etc"), "de")
F["G09"] = ("Quiz · revealed: a noun with article and plural", reveal(
    f'Vor dem <b style="color: {INK}">Gesetz</b> steht ein Türhüter.', "das Gesetz", "die Gesetze", "law, legal act, bill, statute"), "de")

# G10 · Deck page: the Quiz's entry and its end
STAGES = [("new", 31, "#d9ccb0"), ("learning", 24, "#b9a37f"), ("holding", 18, MUT), ("learned", 9, INK)]
tot = sum(n for _, n, _ in STAGES)
ROUND = [("bitten", True), ("Türhüter", True), ("gewähren", False), ("eintreten", True), ("überlegen", True),
         ("bücken", True), ("Gesetz", True), ("beiseite", False), ("Tor", True), ("möglich", True)]
F["G10"] = ("Deck · after a round, the whole deck, Next round", f'''
  <div class="frame" style="position: absolute; inset: 10px; padding: 10px 20px 16px; display: flex; flex-direction: column; gap: 14px">
    {head("Deutsch · Quiz")}
    <section style="display: flex; flex-direction: column; gap: 8px">
      <div style="display: flex; align-items: baseline; gap: 10px"><span class="sc" style="flex-grow: 1">This round</span><span style="font-size: 26px">80%</span><i style="font-size: 12px; color: {MUT}">right first try</i></div>
      <ul style="list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 2px 14px">
        {"".join(f'<li lang="de" style="font-size: 15px; padding: 3px 0; display: flex; gap: 8px; align-items: baseline"><span aria-label="{"right" if ok else "missed"}" style="font-size: 12px; color: {BLUE if ok else RED}; width: 12px">{"✓" if ok else "✗"}</span><span>{w}</span></li>' for w, ok in ROUND)}
      </ul>
    </section>
    <section style="border-top: .6px solid {INK}; padding-top: 12px; display: flex; flex-direction: column; gap: 10px">
      <span class="sc">The deck · {tot} words</span>
      <div role="img" aria-label="Deck by stage" style="display: flex; height: 14px; border: 1px solid {INK}">{"".join(f'<span style="flex: {n}; background: {c}"></span>' for _, n, c in STAGES)}</div>
      <dl style="margin: 0; display: grid; grid-template-columns: repeat(4, 1fr); gap: 2px">
        {"".join(f'<div><dt style="font-size: 12px; color: {MUT}">{s}</dt><dd style="margin: 0; font-size: 20px">{n}</dd></div>' for s, n, _ in STAGES)}
      </dl>
    </section>
    <div style="margin-top: auto; display: flex"><button type="button" class="btn dark" style="flex: 1; min-height: 56px">Next round</button></div>
  </div>''')

for k, (t, b, *lg) in F.items():
    with open(OUT + k + ".dc.html", "w", encoding="utf-8") as f: f.write(page(t, b, lg[0] if lg else "en"))
order = list(F)
c = {"v": 3, "createdOnFiles": {"v": 1, "at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")},
     "title": "Carta · Priestley · grammar and quiz", "launch": {"view": "canvas"}, "pages": [], "boards": {}, "order": [],
     "notes": {}, "designSystems": []}
groups = [("Grammar terms", ["G01", "G02", "G03", "G04", "G05"]), ("Quiz", ["G06", "G07", "G08", "G09", "G10"])]
y = 0; n = 1
for gi, (gt, ks) in enumerate(groups):
    c["notes"][f"t{gi}"] = {"x": 0, "y": y - 300, "text": gt, "kind": "title1", "maxW": 2310}
    for i, k in enumerate(ks):
        c["boards"][k + ".dc.html"] = {"x": i * 470, "y": y, "w": 390, "h": 844, "title": f"{n} · {F[k][0]}"}
        c["order"].append(k + ".dc.html"); n += 1
    y += 844 + 420
c["notes"]["s0"] = {"x": 2400, "y": 0, "w": 420, "size": "s", "text":
    "Form line (1–2): every reading the dictionary lists for that form of that word; each grammar term opens its card. "
    "Term card (3): the English entry's grammar sense and etymology, the term's name where the dictionary has it, examples from your texts, Kafka first. "
    "Terms (5) are ordered by how often they occur in your texts (counts: the Kafka shelf)."}
c["notes"]["s1"] = {"x": 2400, "y": 1264, "w": 420, "size": "s", "text":
    "Quiz: 10 words a round. A missed word comes back a few cards later; the round ends when each has been right once; only the first answer moves the schedule. "
    "Recall first (6): Show reveals the word's forms and meaning (7–9). Every inflected form counts as its word (bittet → bitten). "
    "Deck (10) is where Quiz opens and where a round ends. Deck counts are examples."}
with open(OUT + "canvas.json", "w", encoding="utf-8") as f: json.dump(c, f, ensure_ascii=False)
print("wrote", len(F), "boards to", OUT)
