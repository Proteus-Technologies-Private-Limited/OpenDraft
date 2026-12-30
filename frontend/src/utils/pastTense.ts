/**
 * Finds a past tense verb in a sentence of English action, which a script
 * tells in the present: "Ana walked in", where "Ana walks in" is meant.
 *
 * It reads the start of each clause by word lists and word order, and says
 * nothing when it can't tell. An -ed word is as often a description ("a man
 * dressed in black", "the locked door"), and the past is right for what
 * happened earlier ("the man who shot her", "it was once a church").
 */

const list = (words: string) => new Set(words.split(' '));

const PRONOUN = list('he she it they we i there');
const SINGULAR = list('he she it');
const ARTICLE = list('the a an his her its their our my your this that these those one two three four five several some another');
const PREPOSITION = list('in on at of with by from to under over behind beside near inside outside across against along around between through into onto');

/** Past forms that are nothing else, wherever they follow what the clause is about. */
const PAST = list("was were wasn't weren't had hadn't did didn't went came took ran gave knew grew threw drew flew blew wore tore swore woke awoke "
  + 'chose froze wrote rode drove began ate drank sang rang sank swam shook fell got became sat stood said slept crept wept knelt clung fled '
  + 'forgot forgave mistook withdrew overcame arose strode sprang shrank stank '
  // Regular verbs without an object: nothing is "a nodded man".
  + 'walked nodded smiled laughed grinned frowned sighed shrugged paused waited stared glanced gazed looked listened stepped arrived appeared disappeared '
  + 'emerged jumped crawled stumbled staggered screamed sobbed gasped coughed hesitated happened remained seemed died marched wandered strolled limped '
  + 'winced shivered trembled blinked chuckled giggled snored');
/** Past forms that can also be a noun or a description: "a red rose", "the note left on the table". An object after them settles it. */
const PAST_OR_NOT = list('saw rose spoke broke bit shot stole felt found left lost made held kept heard caught brought bought built spent hid won '
  + 'met led hung swung stuck struck dug bent lit slid spun wound fought sought shone flung understood swept leapt lay thought');
/** The same in the past as in the present, so only after "she" does the missing -s give the past away. */
const NO_ENDING = list('put cut hit set shut let read spread burst quit hurt beat bet split shed cast thrust');
/** "A man named the Duke", "walls painted a dull green", "a boy handed a gun": a description, object or not. */
const DESCRIBES = list('named called titled entitled nicknamed dubbed labelled labeled marked considered deemed dressed painted colored coloured dyed '
  + 'handed offered asked denied awarded');
const OBJECT = list('the a an his her its their him them it himself herself itself themselves another');
const PARTICLE = list('up down out off back away forward home past toward towards for');
const EED = list('agreed disagreed freed kneed decreed guaranteed refereed');
const NOT_ED = list('red bed wed shed sled sacred naked wicked hundred');

/** With one of these in front, the -ed word is part of a present tense verb: "The tunnel has reached its end". */
const HELPER = list('is are am be been being has have having do does will would can could may might must shall should gets');
/** "They've", "Ana's got": the helper is in the word before. */
const SHORT_HELPER = /'(?:ve|re|s|ll|d|m)$/u;

/** What can come between a subject and its verb. */
const ADVERB = /^(?:\p{L}+ly|then|also|just|never|still|now|both|all|almost|even|soon|always)$/u;
/** What can come before a clause's subject. */
const LEADS_IN = list('and but then so now as when while suddenly finally again soon');
/** After one of these, the past can be what happened before the scene. */
const EARLIER = list('who whom whose which that where when what why how because since after before if whether than until though although unless once');
/** Words that open a sentence with a capital and are not what it is about. */
const NOT_A_NAME = new Set([...EARLIER, ...PREPOSITION, ...ARTICLE, ...LEADS_IN,
  ...list('newly recently freshly lately previously whatever whoever wherever every no not or for during like all had did was were')]);
/** A caption gives its own words, not the scene's. */
const CAPTION = /^\s*(?:super(?:imposed?)?|titles?|chyron|caption|subtitles?|text|card|legend|insert)\b[^.!?]{0,20}:/iu;

const TOKEN = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*|--+|\S/gu;
const CLAUSE_BREAK = /^(?:[,;—–]|--+|and|but|then)$/u;
const CAPITAL = /^\p{Lu}/u;
const ALL_CAPITALS = /^[\p{Lu}'’-]{2,}$/u;
/** How far from its article a subject's verb is looked for: "The old man in the hat walked". */
const LONGEST_SUBJECT = 7;

const NO_NAMES: ReadonlySet<string> = new Set();

interface Token { word: string; lower: string; at: number }

/**
 * The first past tense verb that tells what happens in `sentence`, or null.
 * `names`: the words of the characters' names, in lower case, so that DREW is not read as a verb.
 */
export function pastTenseVerb(sentence: string, names: ReadonlySet<string> = NO_NAMES): { word: string; at: number } | null {
  if (CAPTION.test(sentence)) return null;
  // "ANA (30s) walked": an aside in brackets doesn't part the two. Nor does a title's period.
  const text = sentence
    .replace(/\([^()]*\)/gu, (aside) => ' '.repeat(aside.length))
    .replace(/\b(Mr|Mrs|Ms|Dr|Prof|Sgt|Lt|Capt|Det)\./giu, '$1 ');
  const tokens: Token[] = [...text.matchAll(TOKEN)]
    .map((m) => ({ word: m[0], lower: m[0].toLowerCase().replace('’', "'"), at: m.index }));

  for (let start = 0; start < tokens.length; start++) {
    if (start === 0 || CLAUSE_BREAK.test(tokens[start - 1].lower)) {
      let subject = start;
      while (LEADS_IN.has(tokens[subject]?.lower)) subject++;
      const verb = verbOf(tokens, subject, start === 0, names);
      if (verb) return { word: verb.word, at: verb.at };
      if (subject > start) { start = subject - 1; continue; }
    }
    if (EARLIER.has(tokens[start].lower)) return null;
  }
  return null;
}

/** The past tense verb of the clause that starts at `from`, if that is what it has. */
function verbOf(tokens: Token[], from: number, opens: boolean, names: ReadonlySet<string>): Token | null {
  const first = tokens[from];
  if (!first) return null;
  const past = (at: number, sure: boolean) => {
    let verb = at;
    while (ADVERB.test(tokens[verb]?.lower ?? '')) {
      // "It just turned red" is how the present tells what is only now over.
      if (tokens[verb].lower === 'just') return null;
      verb++;
    }
    return tokens[verb] && isPast(tokens, verb, sure) ? tokens[verb] : null;
  };

  if (PRONOUN.has(first.lower)) {
    const verb = past(from + 1, true);
    if (verb) return verb;
    const next = tokens[from + 1];
    return next && SINGULAR.has(first.lower) && NO_ENDING.has(next.lower) && isLowerCase(next) ? next : null;
  }

  // "Ana's hand shook" starts like "Her hand shook"; "Ana's just left" doesn't.
  const owned = CAPITAL.test(first.word) && first.lower.endsWith("'s") && !PRONOUN.has(first.lower.slice(0, -2))
    && !ADVERB.test(tokens[from + 1]?.lower ?? '');
  if (ARTICLE.has(first.lower) || owned) {
    for (let at = from + 2; at < tokens.length && at <= from + LONGEST_SUBJECT; at++) {
      const before = tokens[at - 1];
      if (!endsSubject(tokens, from, at - 1)) return null;
      // "The newly arrived guests": what the adverb belongs to describes them.
      const describes = ADVERB.test(before.lower) && ARTICLE.has(tokens[at - 2].lower);
      const verb = describes || PREPOSITION.has(before.lower) || ARTICLE.has(before.lower) ? null : past(at, false);
      if (verb) return verb;
      if (tokens[at].word === ',') return afterAside(tokens, at);
    }
    return null;
  }

  if (CAPITAL.test(first.word) && !NOT_A_NAME.has(first.lower)) {
    let at = from + 1;
    while (tokens[at] && (CAPITAL.test(tokens[at].word) || /^(?:and|&)$/u.test(tokens[at].lower)) && at < from + 6) at++;
    if (SHORT_HELPER.test(tokens[at - 1].lower)) return null;
    const verb = past(at, false) ?? (tokens[at]?.word === ',' ? afterAside(tokens, at) : null);
    if (verb) return verb;
  }

  // No subject: "Grabbed the gun.", "Ana turns and ran."
  if (/^(?:was|were|had|did|thought|said)$/u.test(first.lower)) return null;
  if (opens) {
    return CAPITAL.test(first.word) && !names.has(first.lower) && goesWithVerb(tokens[from + 1]) && isPast(tokens, from, false, true) ? first : null;
  }
  // "Is lifted and held a moment" is one present tense verb; "relieved the shark is dead" describes.
  if (tokens.slice(0, from).some((token) => HELPER.has(token.lower) || SHORT_HELPER.test(token.lower))) return null;
  return (PAST.has(first.lower) || /^(?:and|but|then)$/u.test(tokens[from - 1].lower)) && isPast(tokens, from, false) ? first : null;
}

/** What can follow a verb that opens a sentence. "Drew opens" and "Drew, 30s" are someone who has no line yet. */
const goesWithVerb = (next: Token | undefined) =>
  !next || /^[.!?…]$/u.test(next.word) || OBJECT.has(next.word) || PREPOSITION.has(next.word) || PARTICLE.has(next.word);

/** "ANA, tired, walked": the verb after what stands between two commas. */
function afterAside(tokens: Token[], comma: number): Token | null {
  const close = tokens.findIndex((token, at) => at > comma && token.word === ',');
  const verb = tokens[close + 1];
  return close > 0 && close - comma <= 8 && PAST.has(verb?.lower) && !isBackground(tokens, close + 1) ? verb : null;
}

/** Whether the token at `at` can belong to a subject that starts with an article at `from`. */
function endsSubject(tokens: Token[], from: number, at: number): boolean {
  const { word, lower } = tokens[at];
  const before = tokens[at - 1];
  if (!/^[\p{L}\p{N}]/u.test(word) || EARLIER.has(lower) || PRONOUN.has(lower) || HELPER.has(lower) || /^(?:and|or|but|as|while)$/u.test(lower)) return false;
  if (ARTICLE.has(lower)) return PREPOSITION.has(before.lower);
  // "The gun Bo dropped" is what Bo dropped earlier; "An old MAN" is a first entrance.
  return !CAPITAL.test(word) || at === from + 1 || CAPITAL.test(before.word) || PREPOSITION.has(before.lower) || ARTICLE.has(before.lower)
    || (ALL_CAPITALS.test(word) && /^an?$/u.test(tokens[from].lower));
}

const isLowerCase = (token: Token) => !CAPITAL.test(token.word);
const isEd = (word: string) =>
  word.length > 3 && word.endsWith('ed') && !word.includes('-') && !NOT_ED.has(word) && (!word.endsWith('eed') || EED.has(word));
/** "Was once a church", "used to be": how things were before the scene. */
const isBackground = (tokens: Token[], at: number) =>
  tokens[at].lower === 'used' || /^(?:once|formerly|originally|previously)$/u.test(tokens[at + 1]?.lower ?? '');

/** `sure`: the word follows "she" or "they", so it can't be a description. */
function isPast(tokens: Token[], at: number, sure: boolean, capitalToo = false): boolean {
  const { lower } = tokens[at];
  if ((!capitalToo && !isLowerCase(tokens[at])) || isBackground(tokens, at)) return false;
  if (PAST.has(lower)) return true;
  const [subject, next, afterNext] = [tokens[at - 1], tokens[at + 1], tokens[at + 2]];
  // "The gun lay" is past; "They lay the body down" and "the men lay" may not be.
  if (lower === 'lay') return !!subject && (SINGULAR.has(subject.lower) || (!sure && !/s$/u.test(subject.lower) && !/^(?:and|&)$/u.test(tokens[at - 2]?.lower ?? '')));
  if (!PAST_OR_NOT.has(lower) && !isEd(lower)) return false;
  return sure || (!DESCRIBES.has(lower) && OBJECT.has(next?.word) && !HELPER.has(afterNext?.lower));
}
