/**
 * Where the speech is in a paragraph of prose, and the dialogue tags around it.
 *
 * Speech is found by its quotation marks, in any language's pairs, or by the
 * dash that opens a paragraph. Tags are English: a verb of speaking next to
 * who speaks, right after the speech or leading into it.
 */

export interface Span { from: number; to: number }

/** What closes each opening mark. */
const CLOSERS: Record<string, string> = {
  '“': '”', '"': '"', '„': '“”', '”': '”', '«': '»', '»': '«', '「': '」', '『': '』',
};
const DASH_OPENS = /^\s*[—–―]/;
const DASH = /[—–―]/g;
/** An opening single quote: at the start or after a space or dash, before a letter. */
const SINGLE_OPEN = /(?:^|[\s—–(])(['‘])(?=[\p{L}\p{N}…—])/gu;
/** A closing one, told from an apostrophe by the punctuation before it. */
const SINGLE_CLOSE = /[,.!?…—–-]['’](?=$|[\s—–),.;:])/gu;

const singleSpans = (text: string): Span[] => {
  const spans: Span[] = [];
  let at = 0;
  for (const open of text.matchAll(SINGLE_OPEN)) {
    const from = open.index + open[0].length - 1;
    if (from < at) continue;
    SINGLE_CLOSE.lastIndex = from + 1;
    const close = SINGLE_CLOSE.exec(text);
    // ’Tis and ‘em open nothing, unless the speech goes on in the next paragraph.
    if (!close) { if (!text.slice(0, from).trim() && open[1] === '‘') spans.push({ from, to: text.length }); break; }
    at = close.index + close[0].length;
    spans.push({ from, to: at });
  }
  return spans;
};

const doubleSpans = (text: string): Span[] => {
  const spans: Span[] = [];
  let from = -1;
  let closers = '';
  for (let i = 0; i < text.length; i++) {
    if (from >= 0) {
      if (closers.includes(text[i])) { spans.push({ from, to: i + 1 }); from = -1; }
    } else if (CLOSERS[text[i]]) {
      from = i;
      closers = CLOSERS[text[i]];
    }
  }
  // A speech of several paragraphs closes only in its last.
  if (from >= 0) spans.push({ from, to: text.length });
  return spans;
};

/** "—No sé —dijo Mara—. Vete.": the dashes take turns, speech first. */
const dashSpans = (text: string): Span[] => {
  const at = [...text.matchAll(DASH)].map((m) => m.index);
  return at.flatMap((from, i) => (i % 2 ? [] : [{ from, to: at[i + 1] ?? text.length }]));
};

/** Whether the manuscript quotes speech in single marks, as British books do. */
export function usesSingleQuotes(paragraphs: readonly string[]): boolean {
  let single = 0;
  let double = 0;
  for (const text of paragraphs) {
    if (/["“„«»「]/.test(text)) double++;
    else if (singleSpans(text).length) single++;
  }
  return single > double;
}

export function speechSpans(text: string, single = false): Span[] {
  const spans = single ? singleSpans(text) : doubleSpans(text);
  return spans.length || !DASH_OPENS.test(text) ? spans : dashSpans(text);
}

// ── Tags ────────────────────────────────────────────────────────────────────

export type TagKind = 'plain' | 'speaking' | 'action';

const words = (list: string) => list.trim().split(/\s+/);

const PLAIN = new Set(words('said say says asked ask asks'));

/** Verbs that report speech, as "base", or "base/past" where the past is irregular. */
const SPEAKING = words(`
accuse acknowledge add admit advise agree announce answer apologize apologise argue assert assure babble bark
bawl beg begin/began bellow blurt boast bleat breathe call caution challenge chant chide chime chorus claim coax command
comment complain concede conclude confess confide confirm continue correct counter croak croon cry/cried curse declare
demand deny direct drawl echo emphasize emphasise encourage enquire estimate exclaim explain falter finish gasp grate greet growl
grumble grunt gush hiss holler howl implore inform inquire insist instruct interject interrupt intone invite
joke lie/lied lisp marvel mock moan mouth mumble murmur muse mutter nag note object observe offer order persist plead
point pray press proclaim promise prompt pronounce propose protest purr quaver query quip quote rage rant rasp
reason reassure recall recite recommend recount reflect remark remember remind repeat reply/replied report respond retort reveal
roar scold scream screech shout shriek shrill sing/sang slur snap snarl sob speculate splutter sputter squawk squeak squeal
stammer state stress stutter suggest swear/swore taunt teach/taught tease tell/told threaten thunder urge utter venture
volunteer vow wail warn wheedle wheeze whimper whine whisper wonder yell yelp think/thought write/wrote
beseech/besought bluster bray cackle chirp coo counsel crow ejaculate enjoin entreat expostulate groan hazard hint hum
interpose jeer jest lament lecture opine pipe preach probe rebuke reiterate rejoin reprimand reproach request riposte
sneer soothe spit/spat summarize summarise translate trill warble
`);

/** What people do beside speaking, and writers hang a speech on: “Go,” she smiled. */
const ACTIONS = words(`
beam blink blush chortle chuckle cough exhale flinch frown giggle glare grimace grin guffaw inhale laugh leer nod pant pout scowl
shiver shrug sigh simper smile smirk sneeze sniff sniffle snicker snigger snort swallow titter wince wink yawn weep/wept
`);

/** Double the last letter in the past: "begged". */
const DOUBLED = new Set(words('admit beg grin hum nag nod quip shrug slur snap sob'));

/** Each form a verb is written in here, and whether it is the bare one ("I whisper"). */
const VERBS = new Map<string, { kind: TagKind; bare: boolean }>();
for (const [list, kind] of [[SPEAKING, 'speaking'], [ACTIONS, 'action']] as const) {
  for (const entry of list) {
    const [base, irregular] = entry.split('/');
    const stem = DOUBLED.has(base) ? base + base[base.length - 1] : base;
    const past = irregular ?? (base.endsWith('e') ? `${base}d` : /[^aeiou]y$/.test(base) ? `${base.slice(0, -1)}ied` : `${stem}ed`);
    const third = /[^aeiou]y$/.test(base) ? `${base.slice(0, -1)}ies` : /(?:s|x|ch|sh)$/.test(base) ? `${base}es` : `${base}s`;
    VERBS.set(base, { kind, bare: true });
    VERBS.set(third, { kind, bare: false });
    VERBS.set(past, { kind, bare: false });
  }
}
for (const verb of PLAIN) VERBS.set(verb, { kind: 'plain', bare: verb === 'say' || verb === 'ask' });

const PRONOUNS = new Set(words('i he she they we you it who someone somebody everyone everybody nobody one another'));
const BARE_SUBJECTS = new Set(['i', 'you', 'we', 'they']);
const DETERMINERS = new Set(words('the a an my his her your our their its this that one another both each'));
const HELPERS = new Set(words('had has have would could will might must did then just finally only also even now almost still always never at last'));
/** Ends the part of the clause an adverb can belong to. */
const CLAUSE_END = new Set(words('and but or as that while when with to who which because if before after until so than'));
/** End in -ly and are not adverbs of manner. */
const NOT_ADVERBS = new Set(words('only early family reply belly bully july italy sally molly holly billy polly emily lily kelly beverly kimberly silly ugly lonely lovely friendly elderly fly ally jelly lilly nelly willy wily'));

interface Word { text: string; lower: string; capital: boolean }

const wordsOf = (text: string): Word[] => (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [])
  .map((w) => ({ text: w, lower: w.toLowerCase(), capital: /^\p{Lu}/u.test(w) }));

/** The clause next to the speech: up to its first punctuation, with "Mr." kept whole. */
const firstClause = (text: string) => text.replace(/\b(Mrs?|Ms|Mx|Dr|St|Prof|Rev|Capt|Lt|Sgt|Col|Gen)\./g, '$1').split(/[.,;:!?…—–―"“”‘(]/u)[0];

const isAdverb = (word: Word) => /.{2}ly$/.test(word.lower) && !word.capital && !NOT_ADVERBS.has(word.lower);

/** How many words at the start name who speaks, with any helpers after them; 0 when they do not. */
function subjectLength(clause: Word[]): number {
  const [first] = clause;
  if (!first) return 0;
  let n = 0;
  if (PRONOUNS.has(first.lower) && !DETERMINERS.has(first.lower)) n = 1;
  else if (DETERMINERS.has(first.lower) || first.capital) {
    n = 1;
    // "the old man", "Mara and Tom", "Mara’s mother"
    while (n < 5 && clause[n] && !VERBS.has(clause[n].lower) && !HELPERS.has(clause[n].lower) && !isAdverb(clause[n])
      && (first.capital ? clause[n].capital || clause[n].lower === 'and' || /['’]s$/.test(clause[n - 1].lower) : true)) n++;
  } else return 0;
  while (clause[n] && (HELPERS.has(clause[n].lower) || isAdverb(clause[n]))) n++;
  return n;
}

export interface FoundTag { verb: string; kind: TagKind; adverb: string }

/** The tag in a clause that follows a speech, or null. `comma`: the speech ended on one, so what follows has to be a tag. */
export function tagAfter(after: string, comma: boolean): FoundTag | null {
  const clause = wordsOf(firstClause(after.replace(/^[\s,—–-]+/, ''))).slice(0, 12);
  const adverbIn = (list: Word[]) => list.find(isAdverb)?.lower ?? '';
  const upTo = (list: Word[]) => {
    const end = list.findIndex((w) => CLAUSE_END.has(w.lower));
    return end < 0 ? list : list.slice(0, end);
  };
  const [first] = clause;
  if (!first) return null;
  // said Mara, whispered the old man
  const inverted = !first.capital && VERBS.get(first.lower);
  if (inverted && !inverted.bare) {
    const rest = clause.slice(1);
    if (rest.length && !subjectLength(rest)) return null;
    return { verb: first.lower, kind: inverted.kind, adverb: adverbIn(upTo(rest)) };
  }
  const n = subjectLength(clause);
  const word = n ? clause[n] : undefined;
  if (!word || word.capital) return null;
  const known = VERBS.get(word.lower);
  if (known ? known.bare && !BARE_SUBJECTS.has(first.lower) : !comma || !/ed$/.test(word.lower) || word.lower === 'seemed') return null;
  const rest = upTo(clause.slice(n + 1));
  // “Go!” Mara said nothing.
  if (/^(?:nothing|no|something|it|goodbye|goodnight)$/.test(rest[0]?.lower ?? '')) return null;
  if (known?.kind === 'action' && !comma && first.capital) return null;
  return { verb: word.lower, kind: known?.kind ?? 'action', adverb: adverbIn(clause.slice(1, n)) || adverbIn(rest.slice(0, 4)) };
}

/** The tag that leads into a speech: Mara turned and said quietly, “… */
export function tagBefore(before: string): FoundTag | null {
  if (!/[,:]\s*$/.test(before)) return null;
  const sentence = before.replace(/[,:]\s*$/, '').split(/[.;:!?…"”»]/u).pop() ?? '';
  const clause = wordsOf(sentence.split(',').pop() ?? '');
  for (let i = clause.length - 1; i >= Math.max(1, clause.length - 5); i--) {
    const known = VERBS.get(clause[i].lower);
    if (!known || known.bare || known.kind === 'action' || clause[i].capital) continue;
    const adverb = clause.slice(i + 1).find(isAdverb) ?? (isAdverb(clause[i - 1]) ? clause[i - 1] : undefined);
    return { verb: clause[i].lower, kind: known.kind, adverb: adverb?.lower ?? '' };
  }
  return null;
}

export interface TagUse<P> {
  verb: string;
  kind: TagKind;
  uses: number;
  adverbs: Map<string, number>;
  first: P;
  example: string;
}

const EXAMPLE_LENGTH = 90;

/** The words around the tag, cut to fit a cell. */
function excerpt(text: string, from: number, to: number): string {
  const at = to - from > EXAMPLE_LENGTH ? text.indexOf(' ', to - EXAMPLE_LENGTH) + 1 : from;
  const shown = text.slice(at, to).trim().replace(/\s+/g, ' ');
  return `${at > from ? '…' : ''}${/[.!?”"’']$/.test(shown) ? shown : `${shown.replace(/[,;:]$/, '')}…`}`;
}

/** Every tag in the paragraphs, the most used first; a speech is a paragraph with someone speaking in it. */
export function countTags<P extends { text: string; speech: Span[] }>(paragraphs: readonly P[]) {
  const found = new Map<string, TagUse<P>>();
  let speeches = 0;
  let tagged = 0;
  for (const paragraph of paragraphs) {
    const { text, speech } = paragraph;
    // Only words in quotation marks that stand as speech: “trust” in the middle of a sentence is not.
    const spoken = speech.filter(({ from, to }) => /[,.!?…—–-]["”’'»“]?$/.test(text.slice(from, to)) || from === 0 || to === text.length);
    if (!spoken.length) continue;
    speeches++;
    let any = false;
    let covered = 0;
    const add = (tag: FoundTag, from: number, to: number) => {
      any = true;
      covered = to;
      const use = found.get(tag.verb) ?? { verb: tag.verb, kind: tag.kind, uses: 0, adverbs: new Map<string, number>(), first: paragraph, example: excerpt(text, from, to) };
      use.uses++;
      if (tag.adverb) use.adverbs.set(tag.adverb, (use.adverbs.get(tag.adverb) ?? 0) + 1);
      found.set(tag.verb, use);
    };
    spoken.forEach(({ from, to }, i) => {
      const previous = i ? spoken[i - 1].to : 0;
      // The tag between two speeches is already counted with the first.
      const before = covered > previous ? null : tagBefore(text.slice(previous, from));
      if (before) add(before, previous, Math.min(to, from + 40));
      const next = spoken[i + 1]?.from ?? text.length;
      const end = text.slice(from, to).match(/([,.!?…—–-])["”’'»“]?$/)?.[1] ?? '';
      const rest = text.slice(to, next);
      // A full stop ends the sentence: what follows is one of its own.
      if (end === '.' && !/^\s*\p{Ll}/u.test(rest)) return;
      const after = tagAfter(rest, end === ',');
      if (after) {
        const clauseEnd = to + (/^[\s,—–-]*/.exec(rest)?.[0].length ?? 0) + firstClause(rest.replace(/^[\s,—–-]+/, '')).length;
        add(after, from, Math.min(text.length, clauseEnd + 1));
      }
    });
    if (any) tagged++;
  }
  const tags = [...found.values()].sort((a, b) => b.uses - a.uses || a.verb.localeCompare(b.verb));
  return { tags, speeches, tagged };
}
