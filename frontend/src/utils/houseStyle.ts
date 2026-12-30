/**
 * House style: the choices an editor or publisher makes where English allows
 * more than one — serial comma, numbers, dashes, "email" or "e-mail" — and
 * where a script departs from them (Tools → House Style).
 *
 * A style is a choice per rule plus a word list, kept in the script
 * (`_houseStyle`, see utils/saveContent) and saved to a file to share. The
 * Chicago starting point sets the choices that follow The Chicago Manual of
 * Style's general rules, 18th edition. It holds none of the manual's text, and
 * it is a starting point: every choice can be changed.
 *
 * Everything runs on this device. The rules are for English; the word list and
 * the "spelled two ways" check of hyphens work in any language.
 *
 * No lookbehind in any expression here: Safari 15 cannot parse one, and that
 * would stop the app loading there.
 */
import type { Node as PmNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { isTitlePageRuleId } from '../stores/formattingTypes';
import { isNonPrintingType } from './nonPrinting';
import { SUGGEST_DELETE } from '../editor/suggestions';
import { LANG_ATTR } from '../editor/extensions/Language';
import { EMPTY_STYLE, normalizeHouseStyle, STYLE_RULE_IDS, type HouseStyle, type StyleRule, type WordChoice } from './houseStyleData';

/** What a finding is filed under: a rule, or the word list. */
export type StyleCheck = StyleRule | 'words';
export const STYLE_CHECKS: readonly StyleCheck[] = ['words', ...STYLE_RULE_IDS];

/** Spellings where American dictionaries list one form first. */
const CHICAGO_WORDS: WordChoice[] = [
  { use: 'email', avoid: ['e-mail'] },
  { use: 'ebook', avoid: ['e-book'] },
  { use: 'internet', avoid: ['Internet'] },
  { use: 'website', avoid: ['web site', 'web-site'] },
  { use: 'online', avoid: ['on-line'] },
  { use: 'toward', avoid: ['towards'] },
  { use: 'afterward', avoid: ['afterwards'] },
  { use: 'gray', avoid: ['grey'] },
  { use: 'judgment', avoid: ['judgement'] },
  { use: 'acknowledgment', avoid: ['acknowledgement'] },
  { use: 'canceled', avoid: ['cancelled'] },
  { use: 'traveled', avoid: ['travelled'] },
  { use: 'all right', avoid: ['alright'] },
];

/**
 * The Chicago starting point. Scripts keep their own typewriter conventions —
 * straight quotes, "--", "..." — so outside prose those rules start off.
 */
export function chicagoStyle(prose: boolean): HouseStyle {
  return {
    ...EMPTY_STYLE,
    rules: {
      serialComma: 'use', numbers: 'hundred', sentenceNumber: 'words', percent: 'word', time: 'periods', decades: 'plain',
      quotePunctuation: 'inside', sentenceSpace: 'one', initials: 'spaced', possessive: 's', consistency: 'on',
      ...(prose ? { dash: 'em', ellipsis: 'spaced', quotes: 'curly' } : {}),
    },
    words: CHICAGO_WORDS.map((w) => ({ use: w.use, avoid: [...w.avoid] })),
  };
}

/** The word list as its text box shows it: one entry a line, "use = avoid, avoid". */
export const wordsToText = (words: readonly WordChoice[]) => words.map((w) => `${w.use} = ${w.avoid.join(', ')}`).join('\n');

/** Read the text box back. `bad` is the lines that are not an entry. */
export function wordsFromText(text: string): { words: WordChoice[]; bad: string[] } {
  const words: WordChoice[] = [];
  const bad: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const at = line.indexOf('=');
    const use = line.slice(0, Math.max(at, 0)).trim();
    const avoid = line.slice(at + 1).split(',').map((a) => a.trim()).filter((a) => a && a !== use);
    if (at > 0 && use && avoid.length) words.push({ use, avoid });
    else bad.push(line.trim());
  }
  return { words, bad };
}

/**
 * The word list once the writer's edits are made to it: what they took out of
 * `base` goes, what they put in comes, and entries someone else changed in the
 * meantime stay.
 */
export function mergeWords(base: readonly WordChoice[], mine: readonly WordChoice[], now: readonly WordChoice[]): WordChoice[] {
  const lines = (words: readonly WordChoice[]) => new Set(words.map((w) => wordsToText([w])));
  const [before, after, current] = [lines(base), lines(mine), lines(now)];
  if (before.size === current.size && [...before].every((line) => current.has(line))) return [...mine];
  return [
    ...now.filter((w) => !before.has(wordsToText([w])) || after.has(wordsToText([w]))),
    ...mine.filter((w) => !before.has(wordsToText([w])) && !current.has(wordsToText([w]))),
  ];
}

/** The file a style is shared as. What was left alone belongs to the one script. */
export function styleToFile(style: HouseStyle): string {
  const { rules, words, skipDialogue } = style;
  return JSON.stringify({ format: 'opendraft-house-style', version: 1, rules, words, skipDialogue }, null, 2);
}

export function styleFromFile(text: string): HouseStyle | null {
  try {
    const raw = JSON.parse(text) as Record<string, unknown> | null;
    if (raw?.format !== 'opendraft-house-style') return null;
    const style = normalizeHouseStyle(raw);
    return style && { ...style, ignored: [] };
  } catch {
    return null;
  }
}

// ── Reading the script ──────────────────────────────────────────────────

/** Stands for a character the check must not read: a struck suggestion, another language, a link. */
export const MASK = '\uFFFC';
const SPOKEN = new Set(['dialogue', 'parenthetical', 'lyrics']);
/** Labels and headings with conventions of their own ("INT. BAR - DAY"). */
const NOT_PROSE = new Set([
  'titlePage', 'sceneHeading', 'character', 'transition', 'shot', 'newAct', 'endOfAct', 'showEpisode', 'castList',
]);

export interface StyleBlock {
  /** The element: 'action', 'dialogue'. */
  type: string;
  /** One character per document position, so `pos + index` is a position. */
  text: string;
  pos: number;
  scene: string | null;
}

/** `alsoRead` names elements left out otherwise (NOT_PROSE), such as shots. */
export function styleBlocks(doc: PmNode, skipDialogue = false, alsoRead: readonly string[] = []): StyleBlock[] {
  const blocks: StyleBlock[] = [];
  let scene: string | null = null;
  doc.descendants((node, pos) => {
    const type = node.type.name;
    if (type === 'sceneHeading') scene = node.textContent.replace(/\s+/gu, ' ').trim() || null;
    if ((NOT_PROSE.has(type) && !alsoRead.includes(type)) || isNonPrintingType(type) || isTitlePageRuleId(type)) return false;
    if (!node.isTextblock) return true;
    if ((skipDialogue && SPOKEN.has(type)) || foreign(node.attrs[LANG_ATTR])) return false;
    let text = '';
    node.forEach((child) => {
      if (!child.isText) { text += (child.type.name === 'hardBreak' ? '\n' : MASK).repeat(child.nodeSize); return; }
      const unread = child.marks.some((m) => m.type.name === SUGGEST_DELETE || foreign(m.attrs[LANG_ATTR]));
      text += unread ? MASK.repeat(child.text!.length) : child.text!;
    });
    text = text.replace(/(?:https?:\/\/|www\.)\S+|[^\s@]+@[^\s@]+\.[^\s@]+/gu, (m) => MASK.repeat(m.length));
    if (text.trim()) blocks.push({ type, text, pos: pos + 1, scene });
    return false;
  });
  return blocks;
}

const foreign = (lang: unknown) => typeof lang === 'string' && lang !== '' && !/^en\b/i.test(lang);

// ── Findings ────────────────────────────────────────────────────────────

export interface StyleFinding {
  check: StyleCheck;
  from: number;
  to: number;
  found: string;
  /** What the style asks for instead; null when only the writer can say. */
  fix: string | null;
  /** The rule can be wrong here ("Yes, Tom and Ann" is no list), so Fix All leaves it. */
  unsure: boolean;
  before: string;
  after: string;
  scene: string | null;
  key: string;
}

interface Hit {
  at: number;
  length: number;
  fix: string | null;
  unsure?: boolean;
}

type Checker = (text: string, choice: string, context: StyleContext) => Hit[];

interface StyleContext {
  rules: HouseStyle['rules'];
  /** Names whose possessive the rule knows, lower case: "james", "dickens". */
  names: ReadonlySet<string>;
}

const SP = '[ \\u00a0]';
const CLOSERS = '["”’\')\\]]*';
/** Text up to here is the end of a sentence, or nothing. */
const SENTENCE_START = new RegExp(`(?:^|[.!?…\\n]${CLOSERS}\\s+)[\\s"“‘'(\\[]*$`, 'u');
/** A period that shortens a word instead of ending a sentence. */
export const ABBREVIATION = /(?:^|[^\p{L}])(?:Mr|Mrs|Ms|Mx|Dr|Prof|St|Sr|Jr|Lt|Sgt|Capt|Col|Gen|Rev|Hon|Gov|Sen|Rep|Maj|Cpl|Pvt|Cmdr|Adm|Det|Insp|Supt|vs|etc|e\.g|i\.e|[Aa]pprox|[Ee]st|[Dd]ept|[Ff]ig|[Vv]ol|[Aa]ve|Blvd|Rd|Mt|Ft|[Aa]pt|Inc|Ltd|Co|Corp|[Cc]a|al|INT|EXT|(?!I)\p{L})\.$/u;
const atSentenceStart = (text: string, index: number) => {
  const before = text.slice(Math.max(0, index - 40), index);
  return SENTENCE_START.test(before) && !ABBREVIATION.test(before.trimEnd()) && (index <= 40 || /[.!?…\n]/u.test(before));
};
const plainSpaces = (text: string) => text.replace(/\u00a0/g, ' ');
/** The line around `index` is all capitals: "24 HOURS LATER", a sign, a title card. */
const inCapitals = (text: string, index: number) => {
  const line = text.slice(text.lastIndexOf('\n', index - 1) + 1, (text.indexOf('\n', index) + 1 || text.length + 1) - 1);
  return isUpper(line);
};
const isUpper = (text: string) => text === text.toUpperCase() && text !== text.toLowerCase();

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
export function numberInWords(n: number): string {
  if (n === 100) return 'one hundred';
  if (n < 20) return ONES[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
}
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

const LIMITS: Record<string, number> = { hundred: 100, ten: 10, nine: 9 };
/** A numeral that belongs to what follows or comes before it: "5 km", "page 12", "May 4". */
const NUMERAL_AFTER = /^(?:\p{L}|[½¼¾⅓⅔⅛]|[.,:/]\d|[\d%°$€£¥′″×'’"]|[-–—]\d|[\s\u00a0]*(?:%|percent\b|per cent\b|[ap]\.?m\b|o['’]clock|km\b|cm\b|mm\b|kg\b|mg\b|ml\b|lbs?\b|oz\b|ft\b|mph\b|°|(?:January|February|March|April|May|June|July|August|September|October|November|December)\b|[x×/+=]))/iu;
const NUMERAL_BEFORE = /(?:[$€£¥#№][\s\u00a0]?|[\d.,:/°+=×~<>–—-]|\b(?:page|pages|p\.|pp\.|chapter|ch\.|part|act|scene|sc\.|episode|season|section|figure|fig\.|table|line|verse|volume|vol\.|book|number|no\.|nos\.|room|route|highway|interstate|channel|flight|gate|platform|apartment|apt\.|suite|unit|level|grade|type|size|version|january|february|march|april|may|june|july|august|september|october|november|december|jan\.|feb\.|mar\.|apr\.|jun\.|jul\.|aug\.|sept?\.|oct\.|nov\.|dec\.)[\s\u00a0]*)$/iu;

/** Introductions that end in a comma but do not begin a list. */
const NOT_A_LIST = new Set(('yes no yeah yep nope well oh ah hey hi hello okay ok so then now today tonight tomorrow yesterday however '
  + 'therefore instead meanwhile besides still thus hence perhaps maybe please pray sorry sure look listen anyway indeed later once '
  + 'in at on by for from with without after before when while as if because since although though until unless during '
  + 'under over between through despite to of about like where what who how why').split(' '));
/** Openings of a clause or an aside, not of the second thing in a list. */
const NOT_AN_ITEM = new RegExp('^(?:(?:he|she|it|they|we|i|you|who|whom|whose|which|that|this|there|here|but|so|then|yet|and|or|nor|when|where|while|as|if'
  + '|because|not|with|without|of|for|from|by|to|in|on|at|into|like|after|before|until|is|was|are|were|has|had|have|did|does|do|would|could|should'
  + '|will|can|may|might|must|please|said|asked|my wife|my husband)(?![\\p{L}\'’-])|[\\p{L}-]+ing(?![\\p{L}\'’-]))', 'iu');
const ITEM = "[\\p{L}\\p{N}][\\p{L}\\p{M}\\p{N}'’-]*";
const LIST = new RegExp(`(${ITEM}),${SP}(${ITEM}(?:${SP}${ITEM}){0,2}?)(,?)${SP}(and|or)${SP}(${ITEM})`, 'giu');
/** Pairs that stand together: "any time, day or night". */
const PAIR = /^(?:one or two|two or three|three or four|(?:day|night) (?:and|or) (?:day|night)|(?:all )?safe and sound|here and there|now and then|.* (?:and|or) (?:his|her|my|your|our|their))$/iu;
/** The shape words in a list tend to share: all plural, all names, all "-ly". */
const shapeOf = (word: string) => (/^\p{Lu}/u.test(word) ? 'name' : /(ly|ed|ing|s)$/u.exec(word)?.[1] ?? '');
const lastOf = (item: string) => item.split(/[ \u00a0]/).pop()!;

/**
 * "A, B and C" is a list only sometimes: "He left at dawn, tired and cold" is
 * not. It is taken for one when there are more items before it, when little
 * stands before the first comma, or when the three words are alike.
 */
const serialComma: Checker = (text, choice) => {
  const hits: Hit[] = [];
  for (const m of text.matchAll(LIST)) {
    const [, first, item, comma, joint, next] = m;
    if (!!comma === (choice === 'use') || NOT_AN_ITEM.test(item) || PAIR.test(`${item} ${joint} ${next}`)) continue;
    const parts = text.slice(0, m.index + first.length).split(/[.!?…;:\n"“”()—–]/u).pop()!.split(',').map((part) => part.trim());
    const lead = parts.pop()!;
    const words = lead.split(/[ \u00a0]+/);
    if (!parts.length && (NOT_A_LIST.has(words[0].toLowerCase()) || /ly$/u.test(lead))) continue;
    const shape = shapeOf(first);
    const alike = shape !== '' && shapeOf(lastOf(item)) === shape && shapeOf(next) === shape;
    const listed = parts.length > 0 && words.length <= 3 && !NOT_AN_ITEM.test(lead);
    if (!alike && !listed && (parts.length > 0 || words.length > 4)) continue;
    const at = m.index + first.length + 2;
    hits.push({ at, length: item.length + comma.length, fix: comma ? item : `${item},`, unsure: true });
  }
  return hits;
};

const numbers: Checker = (text, choice, { rules }) => {
  const hits: Hit[] = [];
  for (const m of text.matchAll(/\d+/g)) {
    const value = Number(m[0]);
    if (value > LIMITS[choice] || (m[0].length > 1 && m[0].startsWith('0'))) continue;
    const before = text.slice(Math.max(0, m.index - 30), m.index);
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 20);
    if (/[\p{L}\p{M}\uFFFC'’]$/u.test(before) || NUMERAL_BEFORE.test(before) || NUMERAL_AFTER.test(after) || /^(?:[-–]|[ \u00a0])\p{Lu}/u.test(after)) continue;
    // A character's age as scripts give it: "MAYA (28)", "MAYA, 28, soaked".
    if (/\($/u.test(before) || /\p{Lu}{2,},[ \u00a0]$/u.test(before)) continue;
    const start = atSentenceStart(text, m.index);
    // "1. Eggs" numbers a list, and the rule below has the start of a sentence.
    if (start && (rules.sentenceNumber || /^[.)]\s/u.test(after))) continue;
    // "Studio 54", "Apollo 11": the numeral is part of the name.
    const word = /(\p{L}[\p{L}\p{M}'’]*)[ \u00a0]$/u.exec(before);
    if (word && /^\p{Lu}/u.test(word[1]) && word[1] !== 'I' && !atSentenceStart(text, m.index - word[0].length)) continue;
    const words = numberInWords(value);
    hits.push({ at: m.index, length: m[0].length, fix: start ? capital(words) : words, unsure: true });
  }
  return hits;
};

/** "12-14 men", "12 to 14 men": one half of a range cannot change alone. */
const RANGE_AFTER = /^[ \u00a0]*(?:[-–—/x×&]|(?:to|or|and|by)(?![\p{L}\p{M}]))[ \u00a0]*\d/iu;

const sentenceNumber: Checker = (text) => {
  const hits: Hit[] = [];
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 20);
    // "4th" and "16A" are not plain numerals, and "No. 2" does not start a sentence.
    if (!atSentenceStart(text, m.index) || /^(?:[\p{L}½¼¾.):/'’°"”]|[-–]\p{Lu}|$)/u.test(after) || RANGE_AFTER.test(after)
      || NUMERAL_BEFORE.test(text.slice(Math.max(0, m.index - 30), m.index))) continue;
    // The 18th edition lets a year open a sentence.
    if (/^[12]\d{3}$/.test(m[0])) continue;
    const value = Number(m[0]);
    // "12 Angry Men" is a title, and "5 km" or "5%" may want recasting.
    const unsure = /^[ \u00a0]\p{Lu}/u.test(after) || NUMERAL_AFTER.test(after);
    hits.push({ at: m.index, length: m[0].length, fix: /^\d+$/.test(m[0]) && value <= 100 ? capital(numberInWords(value)) : null, unsure });
  }
  return hits;
};

const percent: Checker = (text, choice) => (choice === 'word'
  ? [...text.matchAll(/(\d)([ \u00a0]?%)(?!\p{L})/gu)].map((m) => ({ at: m.index + 1, length: m[2].length, fix: ' percent' }))
  : [...text.matchAll(/(\d)([ \u00a0](?:percent|per cent))(?![\p{L}])/giu)].map((m) => ({ at: m.index + 1, length: m[2].length, fix: '%' })));

const time: Checker = (text, choice) => {
  const hits: Hit[] = [];
  for (const m of text.matchAll(/(\d)([ \u00a0]*)([ap])(\.?)([ \u00a0]?)m(\.?)(?![\p{L}\p{N}])/giu)) {
    // "5 a m…" is not a time.
    if (m[5] && !m[4]) continue;
    const letter = m[3].toLowerCase();
    const want = choice === 'periods' ? `${letter}.m.` : choice === 'lower' ? `${letter}m` : `${letter.toUpperCase()}M`;
    const rest = text.slice(m.index + m[0].length);
    // The last period may be the sentence's as well.
    const ends = m[6] && choice !== 'periods' && new RegExp(`^${CLOSERS}(?:$|\\s+["“‘']*\\p{Lu})`, 'u').test(rest);
    const fix = ` ${want}${ends ? '.' : ''}`;
    const found = m[0].slice(1);
    if (plainSpaces(found) !== fix) hits.push({ at: m.index + 1, length: found.length, fix, unsure: !!ends && !new RegExp(`^${CLOSERS}$`, 'u').test(rest) });
  }
  return hits;
};

const decades: Checker = (text) => [...text.matchAll(/(^|[^\d\p{L}])((?:\d\d)?\d0)['’]s(?![\p{L}\p{N}])/gu)]
  .map((m) => ({
    at: m.index + m[1].length,
    length: m[0].length - m[1].length,
    fix: `${m[2]}s`,
    // "1980's best film" is a possessive, and "the 1980's music" can be one.
    unsure: /^[ \u00a0]\p{L}/u.test(text.slice(m.index + m[0].length)) || !/(?:^|[^\p{L}])(?:the|early|mid|late)[ \u00a0-]$/iu.test(text.slice(0, m.index + m[1].length)),
  }));

const dash: Checker = (text, choice) => {
  const hits: Hit[] = [];
  for (const m of text.matchAll(/([ \u00a0]*)(-+|–|—+)([ \u00a0]*)/g)) {
    const [all, left, mark, right] = m;
    const before = text.slice(0, m.index);
    const after = text.slice(m.index + all.length);
    // Rules, omitted names ("Mr. ——"), and a dash that opens a line are something else.
    if (mark.length > 3 || (mark.length > 1 && mark[0] === '—') || !before.trim() || /\n$/u.test(before)) continue;
    // A hyphen or an en dash is a dash only with space on both sides; "3 - 5" is a sum or a range.
    if (mark.length === 1 && mark !== '—' && (!left || (!right && after !== '') || (/\d$/u.test(before) && /^\d/u.test(after)))) continue;
    const cutOff = after === '' || /^["”’'\n)?!]/u.test(after);
    // Broken-off speech keeps its em dash in either style.
    const fix = choice === 'em' || cutOff ? '—' : ' – ';
    if (plainSpaces(all) !== fix && !(cutOff && all.trimEnd() === fix)) hits.push({ at: m.index, length: all.length, fix, unsure: /\d$/u.test(before) && /^\d/u.test(after) });
  }
  return hits;
};

const ellipsis: Checker = (text, choice) => {
  const hits: Hit[] = [];
  for (const m of text.matchAll(/([ \u00a0]*)(…\.?|\.(?:[ \u00a0]?\.){2,})([ \u00a0]*)/gu)) {
    const [all, left, marks, right] = m;
    const dots = marks.startsWith('…') ? marks.length + 2 : marks.replace(/[^.]/g, '').length;
    if (dots > 4) continue; // Dot leaders.
    let at = m.index;
    let length = all.length;
    let fix: string;
    if (choice === 'spaced') {
      const before = text.slice(0, at);
      const after = text.slice(at + length);
      const three = '.\u00a0.\u00a0.';
      // Four dots: the sentence's own period closes up to the word.
      const open = !before || /["“‘'(\n—]$/u.test(before) ? '' : dots === 4 ? '. ' : ' ';
      const close = !after || /^["”’')\n—]/u.test(after) ? '' : /^[?!,;:.]/u.test(after) ? '\u00a0' : ' ';
      fix = open + three + close;
      // "Wait..." she said: a straight quote with a space before it opens speech.
      if (right && !close && after) fix += ' ';
    } else {
      at += left.length;
      length = marks.length;
      fix = (dots === 4 ? '.' : '') + (choice === 'character' ? '…' : '...');
      if (choice === 'character' && marks === '….') continue;
    }
    if (plainSpaces(text.slice(at, at + length)) !== plainSpaces(fix)) hits.push({ at, length, fix });
  }
  return hits;
};

/** Words that lost their first letters, so the mark is an apostrophe: 'tis, 'em. */
const CLIPPED = /^(?:tis|twas|twere|twill|em|til|cause|cos|bout|round|n|kay|\d\ds?)(?![\p{L}\p{N}])/iu;

/** A straight mark after a digit is as likely feet or inches (6'2", a 12" pipe) as a quotation's end. */
const opened = (before: string, mark: string) => (mark === '"'
  ? (before.match(/"/g) ?? []).length % 2 === 1 || before.lastIndexOf('“') > before.lastIndexOf('”')
  : /(?:^|[\s(])['‘]\S[^'’]*$/u.test(before));

const quotes: Checker = (text, choice) => {
  if (choice === 'straight') {
    return [...text.matchAll(/[“”„‘’]/g)].map((m) => ({ at: m.index, length: 1, fix: /[“”„]/.test(m[0]) ? '"' : "'" }));
  }
  const hits: Hit[] = [];
  for (const m of text.matchAll(/["']/g)) {
    const before = text.slice(0, m.index);
    const after = text.slice(m.index + 1);
    // Feet and inches: 6'2", 5'.
    const measured = /\d$/u.test(before) && !/^\p{L}/u.test(after);
    if (measured && !opened(before, m[0])) continue;
    if (m[0] === '"' ? /\d'\d+$/u.test(before) : /\d$/u.test(before) && /^\d/u.test(after)) continue;
    const opens = /(?:^|[\s\u00a0([{—–\-“‘"'/])$/u.test(before) && /^\S/u.test(after);
    const fix = m[0] === '"' ? (opens ? '“' : '”') : opens && !CLIPPED.test(after) ? '‘' : '’';
    hits.push({ at: m.index, length: 1, fix, unsure: measured });
  }
  return hits;
};

const quotePunctuation: Checker = (text) => [...text.matchAll(/([^\s.,!?…:;—–-])(["”])([.,])(?!\d)/gu)]
  // MIKE, 6'2", enters: after a digit the mark may be inches.
  .filter((m) => !/\d/.test(m[1]) || (m[2] === '”' && text.lastIndexOf('“', m.index) > text.lastIndexOf('”', m.index)))
  // An ellipsis or a decimal after the quote is not the sentence's own.
  .filter((m) => !(m[3] === '.' && /^[ \u00a0]?\./u.test(text.slice(m.index + m[0].length))))
  .map((m) => ({ at: m.index + m[1].length, length: 2, fix: m[3] + m[2] }));

const sentenceSpace: Checker = (text, choice) => {
  if (choice === 'one') {
    return [...text.matchAll(new RegExp(`([.!?…:]${CLOSERS})(${SP}{2,})(?=\\S)`, 'gu'))]
      .map((m) => ({ at: m.index + m[1].length, length: m[2].length, fix: ' ' }));
  }
  return [...text.matchAll(new RegExp(`([.!?]${CLOSERS})(${SP})(?=["“‘'(]?\\p{Lu})`, 'gu'))]
    .filter((m) => !ABBREVIATION.test(text.slice(0, m.index + 1)))
    .map((m) => ({ at: m.index + m[1].length, length: 1, fix: '  ', unsure: true }));
};

/** Capital letters with periods that are not a person's initials. */
const NOT_INITIALS = new Set(['US', 'UK', 'UN', 'EU', 'DC', 'LA', 'NY', 'BC', 'AD', 'AM', 'PM', 'VO', 'OS', 'OC', 'PD', 'PS', 'DA', 'SF', 'USA', 'POV', 'FBI', 'CIA', 'NYC']);

/** Never certain: "H.M.S. Officer" has the shape of "J.R. Moss". */
const initials: Checker = (text, choice) => {
  const hits: Hit[] = [];
  for (const m of text.matchAll(/(^|[^\p{L}.])((?:\p{Lu}\.[ \u00a0]?){1,2}\p{Lu}\.)(?=[ \u00a0]\p{Lu}[\p{Ll}’'])/gu)) {
    const letters = m[2].replace(/[^\p{Lu}]/gu, '');
    if (NOT_INITIALS.has(letters)) continue;
    const fix = [...letters].map((l) => `${l}.`).join(choice === 'spaced' ? '\u00a0' : '');
    if (plainSpaces(m[2]) !== plainSpaces(fix)) hits.push({ at: m.index + m[1].length, length: m[2].length, fix, unsure: true });
  }
  return hits;
};

const COMMON_S_NAMES = ('james charles thomas chris marcus lucas nicholas dennis carlos jesus moses louis lois doris iris phyllis agnes frances '
  + 'alexis alvis elvis otis curtis travis julius cassius silas jonas elias tobias matthias zacharias andreas nicolas douglas angus fergus '
  + 'magnus atticus brutus cornelius dorcas gus jess ross jones williams davis harris lewis evans roberts edwards phillips collins morris '
  + 'rogers stevens hughes adams dickens keats yeats burns texas paris kansas arkansas dallas vegas venus mars zeus hercules achilles odysseus').split(' ');

const possessive: Checker = (text, choice, { names }) => {
  const hits: Hit[] = [];
  const pattern = choice === 's' ? /(\p{Lu}[\p{L}\p{M}]*s)(['’])(?=[ \u00a0][\p{L}\p{N}])/gu : /(\p{Lu}[\p{L}\p{M}]*s)(['’]s)(?![\p{L}\p{N}])/gu;
  for (const m of text.matchAll(pattern)) {
    const before = text.slice(0, m.index);
    // "the Adams' house" may be the family's, and ‘… James’ may only close a quotation.
    if (!names.has(m[1].toLowerCase()) || /[\p{L}\p{M}]$/u.test(before)) continue;
    if (choice === 's' && (/\bthe[ \u00a0]$/iu.test(before) || before.lastIndexOf('‘') > before.lastIndexOf('’') || /(?:^|\s)'\S[^']*$/u.test(before))) continue;
    const mark = m[2][0];
    // "St. James' Park" is spelled the way its owner spells it.
    const unsure = /^[ \u00a0]\p{Lu}/u.test(text.slice(m.index + m[0].length));
    hits.push({ at: m.index + m[1].length, length: m[2].length, fix: choice === 's' ? `${mark}s` : mark, unsure });
  }
  return hits;
};

const CHECKERS: Record<Exclude<StyleRule, 'consistency'>, Checker> = {
  serialComma, numbers, sentenceNumber, percent, time, decades, dash, ellipsis, quotes, quotePunctuation, sentenceSpace, initials, possessive,
};

// ── Words ───────────────────────────────────────────────────────────────

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The term as it stands in the text: capitals where the word it replaces had them. */
function inCaseOf(term: string, found: string): string {
  if (term !== term.toLowerCase()) return term;
  if (isUpper(found) && found.replace(/[^\p{L}]/gu, '').length > 1) return term.toUpperCase();
  return /^\p{Lu}/u.test(found) ? capital(term) : term;
}

/** One expression for every term, longest first, matched as whole words. Spaces in a term match any one space. */
function termPattern(terms: readonly string[]): RegExp | null {
  if (!terms.length) return null;
  const all = [...new Set(terms.map((t) => t.toLowerCase()))].sort((a, b) => b.length - a.length)
    .map((t) => escape(t).replace(/['’]/g, "['’]").replace(/\s+/g, '[ \\u00a0]'));
  return new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}])(${all.join('|')})(?![\\p{L}\\p{M}\\p{N}])`, 'giu');
}

const termKey = (text: string) => plainSpaces(text).replace(/’/g, "'").toLowerCase();

/** Every whole-word match, including ones that share the character between them. */
function* matches(text: string, pattern: RegExp): Generator<{ at: number; found: string }> {
  pattern.lastIndex = 0;
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    const at = m.index + m[1].length;
    yield { at, found: m[2] };
    pattern.lastIndex = at + m[2].length;
  }
}

/** A capital on a word from a character's name: "Grey walks in", "JEAN GREY". */
const isCharacter = (characters: ReadonlySet<string>, found: string) => /^\p{Lu}/u.test(found) && characters.has(termKey(found));

/** A capital in mid-sentence is a name: Mr. Grey is not misspelled. */
const isName = (text: string, at: number, found: string) => /^\p{Lu}/u.test(found) && !(isUpper(found) && found.length > 1) && !atSentenceStart(text, at);

/** One word with a capital: at the start of a sentence or in capitals it may be a name nobody has a cue for. */
const maybeName = (found: string) => /^\p{Lu}[\p{L}\p{M}]*$/u.test(found);

function wordChecker(words: readonly WordChoice[], characters: ReadonlySet<string>): (text: string) => Hit[] {
  const wanted = new Map<string, { use: string; exact: string | null }[]>();
  for (const { use, avoid } of words) {
    for (const term of avoid) {
      // "internet = Internet" differs only in its capitals, so there they count.
      const exact = termKey(term) === termKey(use) ? term : null;
      const key = termKey(term);
      wanted.set(key, [...(wanted.get(key) ?? []), { use, exact }]);
    }
  }
  const pattern = termPattern([...wanted.keys()]);
  return (text) => {
    const hits: Hit[] = [];
    if (!pattern) return hits;
    for (const { at, found } of matches(text, pattern)) {
      const entry = wanted.get(termKey(found))?.find((w) => w.exact === null || w.exact === plainSpaces(found));
      if (!entry) continue;
      // "platform edge = platform": where it already says "platform edge", it is right.
      const inside = termKey(entry.use).indexOf(termKey(found));
      if (entry.exact === null && inside >= 0 && at >= inside
        && termKey(text.slice(at - inside, at - inside + entry.use.length)) === termKey(entry.use)) continue;
      if (isCharacter(characters, found)) continue;
      const start = atSentenceStart(text, at);
      if (entry.exact !== null) {
        const fix = start && entry.use === entry.use.toLowerCase() ? capital(entry.use) : entry.use;
        // "the Internet Archive" is a name; "the Internet" is not.
        const named = !start && /^[ \u00a0]\p{Lu}/u.test(text.slice(at + found.length));
        if (fix !== found) hits.push({ at, length: found.length, fix, unsure: named });
      } else if (entry.use !== entry.use.toLowerCase()) {
        hits.push({ at, length: found.length, fix: entry.use });
      } else if (!isName(text, at, found)) {
        hits.push({ at, length: found.length, fix: inCaseOf(entry.use, found), unsure: maybeName(found) });
      }
    }
    return hits;
  };
}

/** Two spellings of one word. A script should keep to one, whichever it is. */
const SPELLINGS: [string, string][] = [
  ...(['color', 'honor', 'favor', 'flavor', 'neighbor', 'rumor', 'harbor', 'humor', 'armor', 'labor', 'behavior'].flatMap((us): [string, string][] => {
    const uk = us.replace(/or$/, 'our');
    return ['', 's', 'ed', 'ing'].map((end) => [us + end, uk + end]);
  })),
  ['favorite', 'favourite'], ['favorites', 'favourites'], ['center', 'centre'], ['centers', 'centres'], ['theater', 'theatre'], ['theaters', 'theatres'],
  ['gray', 'grey'], ['toward', 'towards'], ['afterward', 'afterwards'], ['ok', 'okay'], ['judgment', 'judgement'],
  ['realize', 'realise'], ['realized', 'realised'], ['recognize', 'recognise'], ['recognized', 'recognised'], ['apologize', 'apologise'], ['apologized', 'apologised'],
  ['traveled', 'travelled'], ['traveling', 'travelling'], ['traveler', 'traveller'], ['canceled', 'cancelled'], ['jewelry', 'jewellery'],
  ['pajamas', 'pyjamas'], ['mustache', 'moustache'], ['skeptical', 'sceptical'], ['whiskey', 'whisky'], ['adviser', 'advisor'], ['all right', 'alright'],
];
/** The family a spelling's inflections share, so "colour" and "colors" clash too. */
const familyOf = (us: string) => us.replace(/(?:ing|ed|s)$/, '') || us;

/**
 * Words the script itself spells two ways: "e-mail" here and "email" there,
 * "grey" and "gray". The rarer spelling is the one reported, or the one that
 * comes second when they tie.
 */
function consistencyFindings(blocks: readonly StyleBlock[], settled: ReadonlySet<string>, characters: ReadonlySet<string>): Map<StyleBlock, Hit[]> {
  const found = new Map<string, { family: string; side: 0 | 1; other: string }>();
  for (const [a, b] of SPELLINGS) {
    if (settled.has(a) || settled.has(b)) continue;
    found.set(a, { family: familyOf(a), side: 0, other: b });
    found.set(b, { family: familyOf(a), side: 1, other: a });
  }
  // A hyphenated compound and the same letters closed up. "re-cover" and "recover" are two words.
  const text = blocks.map((b) => b.text.toLowerCase()).join('\n');
  const words = new Set(text.match(/[\p{L}\p{M}]+/gu) ?? []);
  for (const compound of new Set(text.match(/[\p{L}\p{M}]+(?:-[\p{L}\p{M}]+)+/gu) ?? [])) {
    const closed = compound.replace(/-/g, '');
    if (closed.length < 5 || compound.startsWith('re-') || !words.has(closed) || settled.has(compound) || settled.has(closed)) continue;
    found.set(compound, { family: closed, side: 0, other: closed });
    found.set(closed, { family: closed, side: 1, other: compound });
  }
  const out = new Map<StyleBlock, Hit[]>();
  const pattern = termPattern([...found.keys()]);
  if (!pattern) return out;
  const seen: { block: StyleBlock; at: number; word: string; family: string; side: 0 | 1; other: string }[] = [];
  const tally = new Map<string, { count: [number, number]; first: 0 | 1 }>();
  for (const block of blocks) {
    for (const { at, found: word } of matches(block.text, pattern)) {
      const entry = found.get(termKey(word));
      if (!entry || (isName(block.text, at, word) && word !== 'OK') || isCharacter(characters, word)) continue;
      seen.push({ block, at, word, ...entry });
      const family = tally.get(entry.family) ?? { count: [0, 0], first: entry.side };
      family.count[entry.side]++;
      tally.set(entry.family, family);
    }
  }
  for (const { block, at, word, family, side, other } of seen) {
    const { count, first } = tally.get(family)!;
    const keep = count[0] === count[1] ? first : count[0] > count[1] ? 0 : 1;
    if (!count[0] || !count[1] || side === keep) continue;
    const fix = other === 'ok' ? 'OK' : word === 'OK' && !atSentenceStart(block.text, at) ? other : word === 'OK' ? capital(other) : inCaseOf(other, word);
    out.set(block, [...(out.get(block) ?? []), { at, length: word.length, fix, unsure: family !== 'ok' && maybeName(word) }]);
  }
  return out;
}

// ── The check ───────────────────────────────────────────────────────────

const CONTEXT_CHARS = 45;

export interface StyleCheckOptions {
  /** False for a script in another language: only the word list and hyphens apply. */
  english?: boolean;
  /** Names of characters the script has profiles for; its cues and introductions are read here. */
  names?: readonly string[];
}

/** Rules that write lower-case words, so a line in capitals keeps its numerals. */
const NOT_IN_CAPITALS = new Set<StyleRule>(['numbers', 'sentenceNumber', 'percent', 'time']);

export function checkHouseStyle(doc: PmNode, style: HouseStyle, options: StyleCheckOptions = {}): StyleFinding[] {
  const { english = true, names = [] } = options;
  const blocks = styleBlocks(doc, style.skipDialogue);
  const characters = characterWords(doc, blocks, names);
  const context: StyleContext = {
    rules: style.rules,
    names: new Set([...COMMON_S_NAMES, ...characters].filter((n) => n.endsWith('s'))),
  };
  const words = wordChecker(style.words, characters);
  const settled = new Set(style.words.flatMap((w) => [w.use, ...w.avoid]).map(termKey));
  const twoWays = style.rules.consistency ? consistencyFindings(blocks, settled, characters) : new Map<StyleBlock, Hit[]>();
  const ignored = new Set(style.ignored);
  const findings: StyleFinding[] = [];
  for (const block of blocks) {
    const { text, pos, scene } = block;
    const add = (check: StyleCheck, hits: readonly Hit[]) => {
      for (const { at, length, fix, unsure = false } of hits) {
        const found = text.slice(at, at + length);
        // Never write over a line break, a picture or text the check did not read.
        if (found.includes(MASK) || found.includes('\n')) continue;
        const before = text.slice(Math.max(0, at - CONTEXT_CHARS), at);
        const after = text.slice(at + length, at + length + CONTEXT_CHARS);
        const key = findingKey(check, before, found, after);
        if (!ignored.has(key)) findings.push({ check, from: pos + at, to: pos + at + length, found, fix, unsure, before, after, scene, key });
      }
    };
    add('words', words(text));
    if (english) {
      for (const [rule, checker] of Object.entries(CHECKERS) as [keyof typeof CHECKERS, Checker][]) {
        const choice = style.rules[rule];
        if (!choice) continue;
        const hits = checker(text, choice, context);
        add(rule, NOT_IN_CAPITALS.has(rule) ? hits.filter((h) => !inCapitals(text, h.at)) : hits);
      }
    }
    add('consistency', twoWays.get(block) ?? []);
  }
  return findings;
}

/** Names a finding by the words around it, so it stays left alone when the script moves. */
function findingKey(check: StyleCheck, before: string, found: string, after: string): string {
  return `${check}|${before.slice(-20)}>>${found}<<${after.slice(0, 20)}`;
}

const shown = (text: string) => text.replaceAll(MASK, '').replace(/\n/g, ' ');

/** The text around a finding as it is shown: whole words, with unread characters left out. */
export function shownContext({ before, after }: StyleFinding): { before: string; after: string } {
  return {
    before: shown(before.length < CONTEXT_CHARS ? before : before.replace(/^\S*\s/u, '… ')),
    after: shown(after.length < CONTEXT_CHARS ? after : after.replace(/\s\S*$/u, ' …')),
  };
}

/** The fix with the rest of its word, so "’" becoming "’s" reads as "James’s". */
export function shownFix({ before, fix, after }: StyleFinding): string {
  if (!fix?.trim()) return fix ?? '';
  return shown((/\S*$/u.exec(before)?.[0] ?? '') + fix + (/^[\p{L}\p{M}\p{N}'’-]*/u.exec(after)?.[0] ?? '')).trim();
}

/**
 * Write the fixes into `tr`, last first so positions hold. Only the characters
 * that change are replaced, which keeps formatting and notes on the rest.
 * Returns how many were made.
 */
export function applyStyleFixes(tr: Transaction, findings: readonly StyleFinding[]): number {
  let made = 0;
  let limit = Infinity;
  for (const finding of [...findings].sort((a, b) => b.from - a.from)) {
    const { found, fix } = finding;
    if (fix === null || finding.to > limit) continue;
    let head = 0;
    while (head < found.length && head < fix.length && found[head] === fix[head]) head++;
    let tail = 0;
    while (tail < found.length - head && tail < fix.length - head && found[found.length - 1 - tail] === fix[fix.length - 1 - tail]) tail++;
    const from = finding.from + head;
    const to = finding.to - tail;
    const insert = fix.slice(head, fix.length - tail);
    if (insert) tr.insertText(insert, from, to);
    else tr.delete(from, to);
    limit = finding.from;
    made++;
  }
  return made;
}

/** An introduction in the action: "JEAN GREY (30s)", "MIKE, 28,". */
const INTRODUCTION = /(\p{Lu}[\p{Lu}\p{M}'’.-]+(?:[ \u00a0]\p{Lu}[\p{Lu}\p{M}'’.-]*){0,3})(?=[ \u00a0]?\(|,[ \u00a0](?:\d|early|mid|late))/gu;

/** Every word of the characters' names, lower case, from profiles, cues and introductions. */
function characterWords(doc: PmNode, blocks: readonly StyleBlock[], profiles: readonly string[]): Set<string> {
  const names = new Set(profiles);
  doc.descendants((node) => {
    if (node.type.name === 'character') names.add(node.textContent.replace(/\(.*$/u, ''));
    return !node.isTextblock;
  });
  for (const { text } of blocks) for (const m of text.matchAll(INTRODUCTION)) names.add(m[1]);
  return new Set([...names].flatMap((name) => name.toLowerCase().match(/[\p{L}\p{M}]+(?:-[\p{L}\p{M}]+)*/gu) ?? []));
}
