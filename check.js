/* check.js — Learn's Check: did the meaning of each word come across in your English?
 *
 *   CartaCheck(en, lex) → { judge(items, text, ref) }      en = reader/en.json, lex = reader/<lc>/lex.json
 *     items: [{ id, senses: [gloss…], cog?: English cognate that means the same, adj? }]   ref: a translation, or ""
 *     → { got: [id…], missed: [id…], open: [id…], mine: Set of your words that carried a meaning }
 *
 * A word is got if one of its senses turns up: the same word in any form (have/had, man/men, stop/stopped, colour/color),
 * a word made from it (happy/happiness), a synonym the dictionary gives, or a slip of the finger. It is missed only if the
 * translation shown carries the sense and yours doesn't; where even that one says it freely, the word is left open: no mark.
 */
(function () {
  "use strict";
  const IRR = {};   // had → have. One line a verb or noun: base, then its forms
  ("be am is are was were been being|have has had having|do does did done|go goes went gone|say said|can could|will would|shall should|may might|make made|take took taken|see saw seen|" +
   "know knew known|think thought|come came|get got gotten|give gave given|find found|tell told|become became|leave left|feel felt|bring brought|begin began begun|keep kept|hold held|" +
   "write wrote written|stand stood|hear heard|let|mean meant|set|meet met|run ran|pay paid|sit sat|speak spoke spoken|lie lay lain|lead led|read|grow grew grown|lose lost|fall fell fallen|" +
   "send sent|build built|understand understood|draw drew drawn|break broke broken|spend spent|cut|rise rose risen|drive drove driven|buy bought|wear wore worn|choose chose chosen|seek sought|" +
   "throw threw thrown|catch caught|deal dealt|win won|forget forgot forgotten|lay laid|sell sold|fight fought|bear bore borne born|teach taught|eat ate eaten|sing sang sung|strike struck stricken|hang hung|" +
   "shake shook shaken|ride rode ridden|feed fed|shoot shot|drink drank drunk|hit|arise arose arisen|fly flew flown|spread|sleep slept|cost|beat beaten|light lit|bind bound|hide hid hidden|bite bit bitten|" +
   "blow blew blown|swear swore sworn|steal stole stolen|tear tore torn|wake woke woken|awake awoke awoken|swim swam swum|sink sank sunk|shine shone|shut|stick stuck|freeze froze frozen|ring rang rung|" +
   "spring sprang sprung|sweep swept|weep wept|creep crept|dig dug|bend bent|lend lent|flee fled|cling clung|swing swung|spin spun|split|quit|bleed bled|breed bred|slide slid|stride strode|tread trod trodden|" +
   "weave wove woven|wind wound|grind ground|forgive forgave forgiven|forbid forbade forbidden|withdraw withdrew withdrawn|undergo underwent undergone|overcome overcame|mistake mistook mistaken|burn burnt|" +
   "learn learnt|dream dreamt|lean leant|leap leapt|spell spelt|smell smelt|spoil spoilt|kneel knelt|slay slew slain|sew sewn|sow sown|show shown|prove proven|saw sawn|swell swollen|melt molten|shrink shrank shrunk|stink stank stunk|" +
   "man men|woman women|child children|foot feet|tooth teeth|goose geese|mouse mice|person people persons|ox oxen|life lives|wife wives|knife knives|leaf leaves|wolf wolves|half halves|self selves|thief thieves|shelf shelves|calf calves|loaf loaves|" +
   "good better best well|bad worse worst badly|much many more most|little less least|far farther further farthest furthest|old elder eldest|die dying dies died|lie lying|tie tying|" +
   "he him his himself|she her hers herself|they them their theirs themselves|i me my mine myself|we us our ours ourselves|you your yours yourself yourselves|it its itself|" +
   "grey gray|programme program|storey story|cheque check|tyre tire|kerb curb|plough plow|sceptic skeptic|mould mold|draught draft|enquire inquire|gaol jail|pyjamas pajamas|mum mom mother mama|dad father papa|" +
   "deep depth|long length|strong strength|wide width|high height|warm warmth|young youth|true truth|dead death die|alive live life living|hot heat|proud pride|free freedom|wise wisdom|poor poverty|able ability|" +
   "fling flung|sting stung|speed sped|sling slung|wring wrung|strew strewn|behold beheld|uphold upheld|foresee foresaw foreseen|withstand withstood|misunderstand misunderstood|overhear overheard|hew hewn|clothe clad|mow mown|bid bade bidden|dwell dwelt|" +
   "overtake overtook overtaken|undertake undertook undertaken|rebuild rebuilt|rewrite rewrote rewritten|mislead misled|undo undid undone|redo redid redone|foretell foretold|forsake forsook forsaken|smite smote smitten|slink slunk|string strung|shear shorn|oversee oversaw overseen|partake partook partaken|bereave bereft|repay repaid|retell retold|outgrow outgrew outgrown|strive strove striven|overthrow overthrew overthrown|befall befell befallen|unwind unwound|hoof hooves|food feed|tale tell|theft thief|pursuit pursue|suspicion suspect|permission permit|description describe|" +
   "silence silent|patience patient|hostility hostile|hunger hungry|thirst thirsty|anxiety anxious|curiosity curious|growth grow|song sing|blood bleed|proof prove|advice advise|ice icy|fog foggy|sun sunny|noise noisy|absence absent|presence present|science scientific|sadness sad|cruelty cruel|violence violent|anger angry|" +
   "grief grieve|relief relieve|loss lose|breath breathe|bath bathe|cloth clothes clothing|shame ashamed|sleep asleep|fire fiery|luck lucky|health healthy|wealth wealthy|beauty beautiful|danger dangerous|" +
   "believe belief|choose choice|decide decision|speak speech|sell sale|give gift|think thought|see sight|fly flight|lose loss|laugh laughter|marry marriage wedding|descend descent|arrive arrival|refuse refusal|behave behaviour behavior|destroy destruction|receive receipt reception|explain explanation|succeed success|" +
   "ok okay|cannot can|till until|toward towards|among amongst|while whilst|maybe perhaps|movie film|autumn fall|lorry truck|flat apartment|lift elevator|holiday vacation|shop store").split("|")
    .forEach((l) => { const a = l.split(" "); for (const w of a) (IRR[w] = IRR[w] || new Set()).add(a[0]); });
  const CONTR = { "won't": ["will", "not"], "can't": ["can", "not"], "shan't": ["shall", "not"], "let's": ["let", "us"], "i'm": ["i", "be"] };
  const TAIL = { "n't": "not", "'ll": "will", "'ve": "have", "'re": "be", "'d": "would", "'m": "be" };
  const SMALL = new Set(("the a an of to in on at by for from with and or as be is are was were it its this that these those one someone something someplace sth sb somebody oneself used form esp especially etc " +
    "am been being have has had having do does did doing done who whom whose which what when where while why how if then than so not no nor but because there here he she they them their his her him we us you your i me my our " +
    "will would shall should can could may might must all any some more most very much many such other another own too also only just about into out up off over").split(" "));
  // little words that say the same, which no list of synonyms has room for; and what is said in two or three words for one
  const ALIKE = {}; "so therefore thus hence consequently then|but however yet though although nevertheless still|also too|everyone everybody|nobody none|if whether|upon on|within in|onto on|because since for|where whereabouts|near by|like as|approximately about around roughly nearly|everyone everybody people|little slightly few|sum amount money|phone call telephone|officer agent|guess hypothesis supposition|annoying tiresome nuisance|people population inhabitants|performer artist|tramp vagabond|suggest denote indicate|should would supposed|implicit imply|vine grapevine|fear afraid frightened scared dread terrified|over above|police policeman policewoman cop|furniture furnishings|ago earlier before previously formerly past|rise elevation hill|lullaby cradle|tremble quiver shake|look gaze stare glance watch peer|buy purchase|get buy obtain acquire|get receive|get fetch|rarely seldom infrequently|rare scarce uncommon unusual|begin start commence|end finish conclude|stop cease halt quit|big large great huge enormous vast|small little tiny|quick fast rapid swift|quickly fast rapidly swiftly|pretty beautiful lovely handsome|nice kind pleasant lovely|glad happy pleased delighted content|sad unhappy sorrowful mournful gloomy|angry furious mad cross irate|scared afraid frightened|child kid|children kids|boy lad|girl lass maiden|woman lady|man guy fellow gentleman|wife spouse|husband spouse|house home|home dwelling residence|room chamber|street road|path way trail track|forest wood woods|sea ocean|stone rock|hill mountain|shore coast beach bank|town city|village hamlet|country land nation|earth ground soil|floor ground|sky heaven heavens|evening night|morning dawn|dusk twilight nightfall|day daytime|tale story|book volume|letter note|word term|speech talk address|talk speak chat converse|say tell|tell recount narrate relate|answer reply respond|ask inquire question|ask request beg|shout cry yell scream|call shout|weep cry sob|smile grin|think believe reckon suppose|think reflect ponder|understand grasp comprehend|know recognize|remember recall recollect|forget omit|wish want desire|want need|need require|love adore|like enjoy|hate detest loathe despise|try attempt endeavor|help assist aid|let allow permit|forbid prohibit ban|stay remain|leave depart|go walk|go travel|walk stroll|run rush hurry|hurry haste rush|enter come|arrive come reach|follow pursue|send dispatch|carry bear bring|bring fetch|take grab seize|hold keep grip clutch|throw cast toss hurl fling|pull drag draw tug|push shove|lift raise|drop fall|fall tumble|hit strike beat knock|break smash shatter|cut slice|close shut|hide conceal|show display reveal|find discover locate|seek search|lose misplace|choose pick select|decide resolve determine|obey follow|win gain|kill slay murder|die perish|dead deceased|live dwell reside inhabit|sick ill unwell|illness sickness disease|ache pain hurt|wound injury hurt|doctor physician|medicine drug remedy|poor needy|rich wealthy|cheap inexpensive|expensive costly dear|money cash|job work employment occupation|work labor toil|worker laborer|servant maid|master lord|boss chief|leader chief head|war battle combat|fight battle struggle|enemy foe|friend pal companion|guest visitor|stranger foreigner|crowd mob throng|people folk|meal dinner supper|lunch dinner|food meal|drink beverage|bag sack|box case chest|jar pot|cloth fabric|clothes garments clothing|coat jacket|dress gown|hat cap|boat ship vessel|car automobile|carriage coach wagon cart|train railway|trip journey voyage|travel journey|error mistake|fault blame|sin wrong|bad evil wicked|bad poor|good fine|right correct|right just|true real|real actual genuine|false untrue wrong|strange odd weird peculiar|calm quiet peaceful tranquil|quiet silent still|loud noisy|noise sound|smell odor scent|fragrance scent perfume|bright shining brilliant|shine gleam glow|dark gloomy|light lamp|cold chilly|cool cold|hot warm|wet damp moist|dry arid|dirty filthy|clean pure|strong powerful mighty|power might strength|weak feeble|thin slender slim lean|fat stout|high tall|low short|deep profound|narrow tight|empty vacant hollow|full filled|heavy weighty|hard difficult tough|hard firm|easy simple|clear plain evident obvious|sure certain|surely certainly|perhaps maybe possibly|probably likely|almost nearly|always forever|often frequently|sometimes occasionally|again anew|finally lastly|suddenly abruptly|immediately instantly|soon shortly|slowly gradually|entirely wholly completely fully|only merely solely|especially particularly|hardly barely scarcely|above over|below under beneath|behind after|before ahead|beside near next|between among|whole entire|part portion share|piece bit fragment|edge border rim|side flank|middle center|top summit peak|corner angle|hole pit|line row|circle ring|thing object item|matter affair business|case instance|kind sort type|manner way fashion|reason cause|purpose aim goal|plan project|idea thought notion|opinion view|mind spirit|soul spirit|ghost spirit|luck fortune chance|fate destiny|joy delight happiness|pleasure delight|sorrow grief sadness|anger rage fury wrath|fear terror fright|shame disgrace|pride arrogance|courage bravery|brave courageous|clever smart intelligent|stupid foolish silly dumb|fool idiot|mad crazy insane|wise prudent|polite courteous|rude impolite|proud haughty|famous renowned celebrated|usual customary|usually generally|habit custom|law rule|prison jail|judge magistrate|thief robber|steal rob|police cops|dress clothe|bake cook|old ancient aged|young youthful|new recent|last final|next following|first initial|several some|enough sufficient|too excessively|marry wed|wedding marriage|baby infant|dad father|mom mother|grandma grandmother|grandpa grandfather|priest clergyman|church chapel|god deity|holy sacred|pray beg|bless hallow|curse swear|promise vow pledge|swear vow|lie falsehood|cheat deceive trick|deceive mislead|trust confidence|refuse decline reject|accept agree|agree consent|deny refuse|thank grateful|thanks gratitude|excuse pardon forgive|sorry regret|guilty culpable|build construct|repair fix mend|destroy ruin wreck|burn blaze|fire blaze flame|wind breeze|rain shower|storm tempest|snow snowfall|autumn fall|field meadow|garden yard|bush shrub|branch bough limb|bird fowl|dog hound|horse steed|pig swine hog|cow cattle|ox cattle|rabbit hare|insect bug|beast animal|meadow pasture|barn stable|peasant farmer|merchant trader dealer|shop store|sell trade|price cost|pay settle|debt owe|gift present|give grant|receive accept|own possess|property estate|inherit heir|picture image painting|paint picture|draw sketch|song tune|melody tune|play game|joke jest|laugh chuckle|dance ball|school college|pupil student schoolboy|teacher master professor|teach instruct|learn study|read peruse|write compose|paper sheet|newspaper paper|glance look|appear seem|appearance look|face countenance visage|forehead brow|cheek face|belly stomach|throat neck|breast chest bosom|back rear|leg limb|hand palm|skin hide|blood gore|bone skeleton|corpse body|grave tomb|bury inter|funeral burial|tired weary exhausted|sleep slumber|awake wake|rest repose|wait await|hope expect|surprise astonish amaze|surprised astonished amazed|wonder marvel|wonderful marvelous|terrible awful dreadful horrible|ugly hideous|danger peril|dangerous perilous|safe secure|save rescue|protect defend shelter|guard protect|escape flee|free liberate|catch capture|chase pursue hunt|bind tie|rope cord|knife blade|sword blade|gun rifle pistol|shoot fire|arrow dart|flag banner|king monarch|queen monarch|reign rule|rule govern|throne crown|soldier warrior|army troops|officer official|citizen townsman|crime offense|punish chastise|allow let|happen occur|change alter|grow increase|increase rise|decrease diminish lessen|gather collect|join unite|separate part divide|divide split share|spread extend|stretch extend|fill stuff|pour flow|flow stream|stream brook creek|river stream|lake pond|bridge span|tower steeple|gate door|window pane|wall rampart|roof ceiling|stairs staircase steps|chair seat|bench seat|bed couch|sofa couch|table desk|cupboard closet wardrobe|mirror glass|key clue|bell chime|clock watch|hour time|moment instant|while time|century age|era age|youth young|nearby near|far distant|away gone|everywhere throughout|together jointly|alone lonely solitary|alone single|both two|twice double|half partly|equal same|same identical|different other|similar alike|resemble like|compare liken".split("|").forEach((l) => { const a = l.split(" "); for (const w of a) for (const x of a) if (x !== w) (ALIKE[w] = ALIKE[w] || new Set()).add(x); });
  const PHRASE = new Map(); ("not often=seldom rarely|not many=few|not much=little|very big=huge enormous|very small=tiny|very good=excellent|very bad=terrible|a few=few|go on=continue|carry on=continue|keep on=continue|in the end=finally eventually|at last=finally|at length=finally|in fact=actually indeed|of course=naturally certainly|at once=immediately|right away=immediately|straight away=immediately|" +
    "give up=abandon renounce|give in=yield|find out=discover learn|come back=return|go back=return|give back=return|look for=seek search|look at=watch regard|take place=happen occur|get up=rise|stand up=rise|as well=also|no longer=anymore|any more=anymore|" +
    "no one=nobody person|a lot=many much|lots of=many much|a few=some several|all of a sudden=suddenly|all at once=suddenly|right now=now|set off=leave depart|go away=leave depart|go out=leave exit|go in=enter|come in=enter|go up=rise climb|go down=descend|" +
    "put up with=bear endure tolerate|get rid of=eliminate remove|do away with=eliminate abolish|bring up=raise mention|carry out=execute perform|take part=participate|make up=invent constitute|point out=indicate remark|put off=postpone delay|turn into=become|" +
    "these days=nowadays today|used to=habit accustomed|have to=must|be able=can|need to=must|at least=least|for instance=example|such as=like|in spite of=despite|as soon as=immediately|go ahead of=precede|come before=precede|go before=precede|from time to time=sometimes|now and then=sometimes|once more=again|" +
    "how old=age|each other=mutual another|get married=marry|fall asleep=sleep|make way=leave yield|remind of=evoke|remind me=evoke recall|be called=name|a while=time moment|the day before=eve yesterday|the next day=tomorrow|the day after=tomorrow").split("|")
    .forEach((l) => { const [p, v] = l.split("="), k = p.split(" "); if (!PHRASE.has(k[0])) PHRASE.set(k[0], []); PHRASE.get(k[0]).push([k, v.split(" ")]); });
  const VOWEL = /[aeiouy]/;
  function spell(w) { return w.replace(/our(?=$|s$|ed$|ing$|able$|ful$|ite$)/, "or").replace(/is(e[sd]?|ing|ation)$/, "iz$1").replace(/yse/, "yze").replace(/([bcdt])re$/, "$1er").replace(/ll(ed|ing|er)$/, "l$1").replace(/ae|oe(?=[dlmst])/, "e"); }
  const memo = new Map();
  // every form a word could be a form of: "making" → making, mak, make
  function forms(w0) {
    let o = memo.get(w0); if (o) return o; o = new Set(); memo.set(w0, o);
    const w = w0.toLowerCase(), put = (x) => { if (x.length > 1 || x === "i") { o.add(x); if (x.length > 4) o.add(spell(x)); } };
    const stem = (x) => { if (x.length < 2 || !VOWEL.test(x)) return; put(x); put(x + "e"); if (/([b-df-hj-np-tv-z])\1$/.test(x)) put(x.slice(0, -1)); };
    put(w); if (w.length > 3) {
      if (/ies$|ied$/.test(w)) put(w.slice(0, -3) + "y");
      if (/[^su]s$/.test(w) || /[^aeio]us$/.test(w) === false && /s$/.test(w) && !/ss$/.test(w)) put(w.slice(0, -1));
      if (/(?:s|x|z|ch|sh|o)es$/.test(w)) put(w.slice(0, -2));
      if (/ed$/.test(w)) stem(w.slice(0, -2));
      if (/ing$/.test(w) && w.length > 4) stem(w.slice(0, -3));
      if (/ily$/.test(w)) put(w.slice(0, -3) + "y"); else if (/ly$/.test(w) && w.length > 4) { put(w.slice(0, -2)); put(w.slice(0, -1) + "e"); }
    }
    for (const x of [...o]) if (Object.prototype.hasOwnProperty.call(IRR, x)) for (const b of IRR[x]) o.add(b);
    return o;
  }
  // bigger, happiest: only looked for when the word asked about can be compared
  const compared = (w) => (/i(?:er|est)$/.test(w) ? [w.replace(/i(?:er|est)$/, "y")] : /(?:er|est)$/.test(w) ? [w.replace(/(?:er|est)$/, ""), w.replace(/(?:er|est)$/, "e"), w.replace(/(.)\1(?:er|est)$/, "$1")] : []);
  // happiness, happy → happi; movement, move → mov
  const SUF = /(?:iness|ness|ement|ment|ization|isation|ation|ition|tion|sion|ion|ating|ated|ator|ate|ility|ity|fulness|ful|less|able|ible|ative|itive|tive|ive|ical|ial|al|ious|eous|ous|ance|ence|ancy|ency|ant|ent|ically|ally|er|or|ist|ism|ary|ery|ory|age|ship|hood|dom|ish|ic|en|ing|ed|es|ly|s|y|e|i)$/;
  // words that only look made from another: a flower doesn't flow
  const WHOLE = new Set("flower number matter letter corner tower shower power master butter better bitter finger summer winter river silver order offer proper paper temper former rather either gather mother father brother sister station nation passion mission portion fashion moment comment cement parent patient present content accent talent agent season reason person prison lesson poison country county party story city pity duty body busy early only ugly holy family belly jelly rally tally bully folly silly several general mineral animal capital hospital metal medal total mental dental rental universe university".split(" "));
  function root(w) { let x = spell(w).replace(/z/g, "s").replace(/bility$/, "ble").replace(/ility$/, "ile"); if (WHOLE.has(x) || WHOLE.has(x.replace(/s$/, ""))) return x.replace(/s$/, ""); for (let n = 0; n < 3; n++) { const y = x.replace(SUF, ""); if (y === x || y.length < 4) break; x = y; } return x; }
  // unhappy is not happy, careless not careful
  const no = (w) => (/^(?:un(?!i|d[eo]r|til|cle)|dis(?!c|t|h|k)|non)[a-z]{4}/.test(w) ? 1 : 0) + (/less(?:ly|ness)?$/.test(w) && w.length > 6 ? 1 : 0);
  function slip(a, b) {   // one letter added, dropped, changed or two swapped; two such in a long word
    if (a.length === 4 && b.length === 4) { const i = [0, 1, 2, 3].filter((x) => a[x] !== b[x]); return i.length === 2 && i[1] === i[0] + 1 && a[i[0]] === b[i[1]] && a[i[1]] === b[i[0]]; }   // haed
    const max = b.length >= 9 ? 2 : 1; if (a.length < 4 || b.length < 5 || a[0] !== b[0] || Math.abs(a.length - b.length) > max) return false;
    const d = [...Array(a.length + 1)].map((_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length] <= max;
  }
  const strip = (t) => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'");
  function tokens(text) {   // [as written, [words it stands for]]
    const out = [];
    for (const m of strip(text).match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) || []) {
      const w = m.toLowerCase(), k = w.indexOf("'");
      if (CONTR[w]) out.push([m, CONTR[w]]); else if (/n't$/.test(w)) out.push([m, [w.slice(0, -3), "not"]]);
      else if (k > 0) { const t = w.slice(k); out.push([m, t === "'s" ? (/^(?:he|she|it|that|there|here|who|what|where|how)$/.test(w.slice(0, k)) ? [w.slice(0, k), "be", "have"] : [w.slice(0, k)]) : TAIL[t] ? [w.slice(0, k), TAIL[t]] : [w.slice(0, k), w.slice(k + 1)]]); }
      else out.push([m, [w]]);
    }
    for (const m of strip(text).match(/[A-Za-z]{2,}-[A-Za-z]{2,}(?![A-Za-z-])/g) || []) out.push([m, [m.toLowerCase().replace("-", "")]]);   // make-up is makeup
    // "went on" is also continue, "six o'clock" and "at six" an hour
    const n = out.length, is = (t, w) => t && t[1].some((x) => x === w || forms(x).has(w)), say = (i, j) => out.slice(i, j).map((t) => t[0]).join(" ");
    for (let i = 0; i < n; i++) {
      for (const x of forms(out[i][1][0])) for (const [k, v] of PHRASE.get(x) || []) if (k.every((w, j) => j === 0 || is(out[i + j], w))) for (let j = 0; j < k.length; j++) out.push([out[i + j][0], v]);
      if (/^(?:at|by|until|till|around|about)$/i.test(out[i][0]) && out[i + 1] && /^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|midnight|noon)$/i.test(out[i + 1][0]) && i + 1 < n) out.push([out[i + 1][0], ["hour"]]);
    }
    return out;
  }
  // the words that carry a sense: "to give back (something)" → give, back; a sense of small words only keeps them, if it is among the first and short ("to have", "there is")
  // What only surrounds the meaning doesn't carry it: "fraction of a whole" is a fraction, "to make bad use of something" isn't making, and
  // "any descendant, male or female" isn't female. → Map(word → true if a synonym of it will do: not for a word that is only part of the sense)
  const LIGHT = /^(?:make|get|become|put|take|give|go|come|keep|turn|let|cause|act|way|kind|type|sort|piece|part|state|quality|person|any|thing)$/;
  const SOME = /\b(?:set|group|number|pair|bunch|series|collection|amount|piece|bit|kind|sort|type) of (?=[a-z])/g;   // "set of people" is people
  const HOW = /^(?:late|early|old|young|great|big|large|small|little|new|good|bad|high|low|long|short|half|whole|first|last|next|other|main|single|double)$/;   // late spring is spring: "late" alone doesn't say it
  const ADV = /^(?:just|too|also|only|very|still|about|most|more|so|then|now|here|there|again|even|once)$/;   // an adverb's own sense however far down the list
  function senseWords(g) {
    const out = new Map(); let n = 0; const put = (w, free) => out.set(w, out.get(w) || free);
    for (const sense of strip(g).toLowerCase().replace(/\b(?:just |might |may )*as well(?: as)?\b/g, (x) => (/^as well$/.test(x) ? "also" : " ")).replace(/(^|[;,]\s*)well(?=,)/g, "$1").replace(/\([^)]*\)/g, " ").replace(/\b[a-z]+-(?=[a-z]+(?:ed|en)\b)/g, "").replace(/\bwell (?=[a-z]+(?:ed|en)\b)/g, "").replace(/\bsee(?: also)?:.*?(?=;|$)/g, " ").split(/;/)) {
      for (const m of sense.match(/(?:^|[\s,])[a-z]{2,}-[a-z]{2,}(?=\s*(?:$|[,/]))/g) || []) put(m.replace(/[^a-z]/g, ""), true);
      const any = /^\s*(?:any|every|used|expresses|referring|initialism|abbreviation)\b/.test(sense), bits = sense.split(/[,/:]|\bor\b/);
      for (let part of any ? bits.slice(0, 1) : bits) {
        part = part.replace(SOME, "");
        if (/\b(?:more|less|rather|other) than\b/.test(part)) continue;
        const all = part.match(/[a-z]+/g) || [], bare = all.filter((x) => !/^(?:to|a|an|the)$/.test(x)); if (all.length) n++;
        let head = all, k = all.findIndex((x, i) => i && /^(?:of|that|which|who|whom|whose|for|with|from|by|in|on|at|than|used|when|where|as|into|without|something|someone|somebody)$/.test(x) && all.slice(0, i).some((y) => !SMALL.has(y) && !LIGHT.test(y))); if (k > 0) head = all.slice(0, k);
        let w = head.filter((x) => !SMALL.has(x) && x.length > 1); if (w.length > 1) { const full = w.filter((x) => !LIGHT.test(x)); if (full.length) w = full; } if (w.length === 2 && all[0] !== "to" && HOW.test(w[0]) && !HOW.test(w[1])) w = [w[1]];
        if (w.length) for (const x of w) put(x, bare.length === 1 || (w.length === 1 && head.length < all.length && !LIGHT.test(x))); else if (n <= 3 && bare.length <= 2 || bare.length === 1 && ADV.test(bare[0])) for (const x of bare) put(x, true);
      }
    }
    return out;
  }
  const APART = new Set(["plant animal", "plants animal", "plant animals", "plants animals", "good familiar", "say converse", "good well", "sky blue", "end complete"]);   // listed as near words, but one is no answer for the other
  // near words that would be the wrong answer: the dictionary's word, then what it isn't (pauvre "poor" isn't bad, though bad may be poor; temps "time" isn't an hour)
  const NOT = new Set("poor>bad follow>obey right>just before>past own>possess too>also still>but lunch>dinner want>need need>want time>hour night>evening body>corpse head>leader case>box receive>accept little>small play>joke cross>angry fall>autumn lie>falsehood lying>falsehood lay>falsehood laid>falsehood light>lamp bear>carry part>separate draw>sketch".split(" "));
  function CartaCheck(en) {
    const syn = (en && en.s) || {}, has = (w) => Object.prototype.hasOwnProperty.call(syn, w), vocab = new Set(((en && en.v) || "").split(" "));
    const real = (w) => { for (const f of forms(w)) if (has(f) || vocab.has(f)) return true; return false; };
    const synMemo = new Map(), plain = (w) => (/[a-z]{3}ness$/.test(w) ? [w.replace(/iness$/, "y").replace(/ness$/, "")] : []), syns = (w) => { let s = synMemo.get(w); if (!s) { s = new Set(); for (const f of [...forms(w), ...plain(w)]) if (has(f)) for (const x of syn[f].split(" ")) s.add(x); synMemo.set(w, s); } return s; };
    const wide = (w) => (syn[w] || "").split(" ").length > 14;   // go, run, make: a word of many meanings has synonyms for each, so both must name the other
    function same(u, g, adj, loose, free, noun) {
      const U = forms(u), G = forms(g); if (u !== g && !U.has(g)) for (const y of [g, ...G]) if (NOT.has(y + ">" + u)) return false;   // fell isn't autumn, though autumn is the fall
      for (const x of U) if (G.has(x)) return true;
      if (adj) for (const x of compared(u)) if (G.has(x)) return true;
      if (u.length >= 5 && g.length >= 4 || g.length >= 5 && u.length >= 4) { const a = root(u), b = root(g); if (a.length >= 4 && a === b && no(u) === no(g)) return true; }
      if ([...G].some((y) => [...U].some((x) => NOT.has(y + ">" + x)))) return false;
      if (ALIKE[g] && [...U].some((x) => ALIKE[g].has(x))) return true;
      if (SMALL.has(u) || SMALL.has(g)) return false;
      if (noun && /^(?:say|says|said|saying|went|did|done|got|made|took|came|gave)$/.test(u)) return false;   // "state" is said, but the state (Land) isn't
      if (free !== false && ![...U].some((x) => [...G].some((y) => APART.has(x + " " + y) || APART.has(y + " " + x)))) {
        const A = syns(g), B = syns(u), a = [...U].some((x) => A.has(x)), b = [...G].some((x) => B.has(x));
        if (a && b || (a || b) && free !== "both" && ![...U, ...G].some(wide)) return true;   // "both": each must name the other
      }
      return !!loose && !(u.length === 4 ? has(u) || vocab.has(u) || IRR[u] : real(u)) && [...U].some((x) => slip(x, g));   // recieved
    }
    const find = (it, toks, loose) => {
      for (const [g, free] of it.words) for (const t of toks) for (const u of t[1]) if (same(u, g, it.adj, loose, free, it.noun)) return t[0];
      if (it.cog) { const c = strip(it.cog).toLowerCase(); for (const t of toks) for (const u of t[1]) if (same(u, c, it.adj, loose)) return t[0]; }
      return null;
    };
    return { same, tokens, judge(items, text, ref) {
      const mine = tokens(text), theirs = ref ? tokens(ref) : null, r = { got: [], missed: [], open: [], mine: new Set() };
      for (const it of items) {
        it.words = new Map(); for (const g of it.senses) for (const [w, free] of senseWords(g)) it.words.set(w, it.words.get(w) || free); if (!it.words.size) continue;
        let hit = find(it, mine, true); const told = !hit && theirs && find(it, theirs, false);
        // or you put it by another word for the one the translation uses
        if (told) for (const w of strip(told).toLowerCase().match(/[a-z]+/g) || []) for (const t of mine) if (!hit) for (const u of t[1]) if (!SMALL.has(w) && !SMALL.has(u) && same(u, w, it.adj, false, "both", it.noun)) { hit = t[0]; break; }
        if (hit) { r.got.push(it.id); r.mine.add(hit.toLowerCase()); } else if (theirs && !told) r.open.push(it.id); else r.missed.push(it.id);
      }
      return r;
    } };
  }
  if (typeof module !== "undefined" && module.exports) module.exports = CartaCheck; else window.CartaCheck = CartaCheck;
})();
