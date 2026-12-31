/**
 * Suggested Tags: words in the script's description that look like something
 * to break down and are not tagged yet, for the writer to accept or turn down
 * in the Production Tags panel. Nothing is tagged until they do, and nothing
 * leaves the device: the script is only compared with lists.
 *
 * Three things are looked for:
 * - more mentions of what the writer already tagged, in any language;
 * - the words of utils/tagWords, in an English script;
 * - sounds written in capitals, as the captions export reads them
 *   (utils/subtitles soundsInAction), also English.
 *
 * Cast is left out: reports and breakdown sheets already find who is in a
 * scene without tags. So is dialogue, where a thing is talked about more often
 * than it is there.
 */
import type { Node as PMNode } from '@tiptap/pm/model';
import type { TagCategory, TagItem } from '../stores/editorStore';
import { SUGGEST_DELETE } from '../editor/suggestions';
import { cueName } from './scriptStatistics';
import { isSoundWord, soundsInAction, soundStem } from './subtitles';
import { IRREGULAR_FORMS, NOT_TAGS, TAG_NOUNS, TAG_VERBS } from './tagWords';

export interface TagMention {
  from: number;
  to: number;
  text: string;
  /** The words around it, to judge it by. */
  before: string;
  after: string;
  /** Position among the script's scenes, or -1 before the first. */
  sceneIndex: number;
  sceneName: string;
  elementType: string;
}

export interface TagSuggestion {
  /** Stable between runs: how a turned-down suggestion is remembered. */
  key: string;
  name: string;
  categoryId: string;
  /** The tag these are more mentions of; absent for a new one. */
  tagId?: string;
  mentions: TagMention[];
}

export interface TagSuggestionInput {
  doc: PMNode;
  tags: TagItem[];
  tagCategories: TagCategory[];
  dismissed: readonly string[];
  /** Whether the English word lists apply. */
  english: boolean;
}

/** Elements that describe what is seen and done. */
export const DESCRIPTION = new Set(['action', 'general', 'shot', 'parenthetical', 'avPara', 'avDirection', 'avShot', 'avGraphic', 'customElement']);

/** Stands in for a character that must not be read, keeping one character per document position. */
const GAP = '\uFFFC';
const TOKEN = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;
const CONTEXT = 32;
/** A tag name longer than this is a description, not a phrase the script repeats. */
const MAX_NAME_WORDS = 6;

interface Token { word: string; start: number; end: number; possessive: boolean }
interface Term { words: string[]; name: string; categoryId: string | null; tagId?: string; needsArticle: boolean }
type Lexicon = Map<string, Term[]>;

const plain = (text: string) => text.toLowerCase().replace(/’/g, "'");
const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function tokenize(text: string): Token[] {
  return [...text.matchAll(TOKEN)].map((m) => {
    const word = plain(m[0]);
    const possessive = word.endsWith("'s");
    const length = possessive ? m[0].length - 2 : m[0].length;
    return { word: possessive ? word.slice(0, -2) : word, start: m.index, end: m.index + length, possessive };
  });
}

function nounForms(word: string): string[] {
  const irregular = IRREGULAR_FORMS.get(word);
  if (irregular) return [word, ...irregular];
  if (/[^aeiou]y$/.test(word)) return [word, `${word.slice(0, -1)}ies`];
  return [word, /(?:s|x|z|ch|sh)$/.test(word) ? `${word}es` : `${word}s`];
}

function verbForms(word: string): string[] {
  const irregular = IRREGULAR_FORMS.get(word);
  if (irregular && !['dive', 'leap'].includes(word)) return [word, ...irregular];
  const stem = word.replace(/e$/, '');
  return [word, /(?:s|x|z|ch|sh)$/.test(word) ? `${word}es` : `${word}s`, `${stem}ing`, `${stem}ed`, ...(irregular ?? [])];
}

function addTerm(lexicon: Lexicon, term: Term): void {
  const first = lexicon.get(term.words[0]);
  if (first) first.push(term);
  else lexicon.set(term.words[0], [term]);
}

/** A term under every form its `at`th word takes. */
function addForms(lexicon: Lexicon, term: Term, at: number, forms: (word: string) => string[]): void {
  for (const form of forms(term.words[at])) {
    addTerm(lexicon, { ...term, words: term.words.map((w, i) => (i === at ? form : w)) });
  }
}

/** The words of a phrase as the script's own text is split, possessives and all. */
const phraseWords = (phrase: string) => tokenize(phrase).map((t) => t.word);

let english: Lexicon | null = null;

function englishLexicon(): Lexicon {
  if (english) return english;
  const lexicon: Lexicon = new Map();
  for (const [categoryId, nouns] of Object.entries(TAG_NOUNS)) {
    for (const entry of nouns) {
      const noun = entry.replace(/\*$/, '');
      const words = phraseWords(noun);
      addForms(lexicon, { words, name: capitalise(noun), categoryId, needsArticle: entry !== noun }, words.length - 1, nounForms);
    }
  }
  for (const [categoryId, verbs] of Object.entries(TAG_VERBS)) {
    for (const verb of verbs) {
      addForms(lexicon, { words: phraseWords(verb), name: capitalise(verb), categoryId, needsArticle: false }, 0, verbForms);
    }
  }
  for (const phrase of NOT_TAGS) {
    const words = phraseWords(phrase);
    addForms(lexicon, { words, name: phrase, categoryId: null, needsArticle: false }, words.length - 1, nounForms);
  }
  english = lexicon;
  return lexicon;
}

/** What the writer tagged, by name. A name the lists doubt ("Watch") is doubted here too. */
function taggedLexicon(input: TagSuggestionInput): Lexicon {
  const lexicon: Lexicon = new Map();
  const words = input.english ? englishLexicon() : null;
  const known = new Set(input.tagCategories.map((c) => c.id));
  for (const tag of input.tags) {
    if (tag.categoryId === 'cast' || !known.has(tag.categoryId)) continue;
    const name = tag.name.trim();
    const parts = phraseWords(name);
    if (!parts.length || parts.length > MAX_NAME_WORDS || parts.join('').length < 2) continue;
    const doubted = parts.length === 1 && !!words?.get(parts[0])?.some((t) => t.words.length === 1 && t.needsArticle);
    const term: Term = { words: parts, name, categoryId: tag.categoryId, tagId: tag.id, needsArticle: doubted };
    addForms(lexicon, term, parts.length - 1, input.english ? nounForms : (word) => [word]);
  }
  return lexicon;
}

const ARTICLES = new Set(list(`a an the his her their its my your our this that these those another each every some
  one two three four five six seven eight nine ten several both many`));
/** Words that may stand between an article and its noun. A verb after a noun ("the man watches") never follows one of these. */
const ADJECTIVES = new Set(list(`old new small little big large huge tiny long short heavy light broken empty full open closed torn dirty clean
  red blue green black white yellow brown grey gray pink purple orange gold golden silver wooden metal leather plastic glass paper steel brass
  expensive cheap fancy vintage antique ancient rusty worn battered beautiful strange single second last first same other burning loaded`));

function list(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

function afterArticle(tokens: Token[], at: number): boolean {
  let i = at - 1;
  while (i >= 0 && i >= at - 3 && ADJECTIVES.has(tokens[i].word)) i--;
  return i >= 0 && (ARTICLES.has(tokens[i].word) || tokens[i].possessive || /^\d+$/.test(tokens[i].word));
}

/** The longest term starting at `at`, its words with nothing but space between them. */
function termAt(lexicon: Lexicon, text: string, tokens: Token[], at: number): Term | null {
  let best: Term | null = null;
  for (const term of lexicon.get(tokens[at].word) ?? []) {
    if (best && term.words.length <= best.words.length) continue;
    const fits = term.words.every((word, i) => tokens[at + i]?.word === word
      && (i === 0 || /^(?:['’]s)?\s+$/i.test(text.slice(tokens[at + i - 1].end, tokens[at + i].start))));
    if (fits) best = term;
  }
  return best;
}

/** A block's text with one character for each document position, what is struck out blanked. */
function readBlock(node: PMNode): { text: string; tagged: boolean[] } {
  let text = '';
  const tagged: boolean[] = [];
  node.forEach((child) => {
    const struck = child.marks.some((m) => m.type.name === SUGGEST_DELETE);
    const part = child.type.name === 'hardBreak' ? '\n'
      : child.isText && !struck ? child.text ?? '' : GAP.repeat(child.nodeSize);
    const isTagged = child.marks.some((m) => m.type.name === 'productionTag');
    for (let i = 0; i < part.length; i++) tagged.push(isTagged);
    text += part;
  });
  return { text, tagged };
}

/** Sounds the cast makes in the performance, which nobody has to find or make. */
const PERFORMED = new Set(list(`APPLAUD APPLAUSE BELLOW CHEER CHUCKLE CLAP COUGH CRY GASP GIGGLE GROAN HUM LAUGH LAUGHTER MOAN SCREAM SHOUT
  SHRIEK SIGH SING SLAP SNEEZE SNORE SOB SQUEAL STOMP WAIL WHIMPER WHISTLE YELL YELP`));

interface Found { start: number; end: number; name: string; categoryId: string; tagId?: string }

/** The sounds written in capitals, each on the words that are not something else already found. */
function findSounds(text: string, names: Set<string>): Array<{ start: number; end: number; name: string }> {
  const flat = text.replace(/[\s\uFFFC]/g, ' ');
  let from = 0;
  return soundsInAction(flat, names).flatMap((line) => {
    const words = line.slice(1, -1).split(/\s+/);
    const pattern = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^\\p{L}\\p{N}]+'), 'u');
    const m = pattern.exec(flat.slice(from));
    if (!m) return [];
    const start = from + m.index;
    from = start + m[0].length;
    const stems = words.map(soundStem);
    if (stems.every((stem) => stem === null || PERFORMED.has(stem))) return [];
    // One word is named plainly, so RINGS and RINGING are one suggestion.
    const name = words.length === 1 ? stems[0]! : words.join(' ');
    return [{ start, end: from, name: capitalise(name.toLowerCase()) }];
  });
}

/** Everything one block offers, in order and without overlaps. */
function findInBlock(text: string, tagged: boolean[], lexicons: { own: Lexicon; words: Lexicon | null }, names: Set<string>): Found[] {
  const tokens = tokenize(text);
  const sounds = lexicons.words ? findSounds(text, names) : [];
  const found: Found[] = [];
  const isFree = (start: number, end: number) => !tagged.slice(start, end).includes(true);
  const inSound = (token: Token) => sounds.some((s) => token.start >= s.start && token.end <= s.end)
    && isSoundWord(text.slice(token.start, token.end));

  for (let i = 0; i < tokens.length; i++) {
    const own = termAt(lexicons.own, text, tokens, i);
    const word = lexicons.words ? termAt(lexicons.words, text, tokens, i) : null;
    // The longer phrase is the better reading; on a tie, the writer's own tag.
    const term = own && own.words.length >= (word?.words.length ?? 0) ? own : word;
    if (!term) continue;
    const last = i + term.words.length - 1;
    const start = tokens[i].start;
    const end = tokens[last].end;
    const raw = text.slice(start, end);
    const isName = /^\p{Lu}/u.test(raw) && names.has(cueName(raw));
    const skip = term.categoryId === null || isName || !isFree(start, end)
      || (term.needsArticle && !afterArticle(tokens, i))
      || (!term.tagId && tokens.slice(i, last + 1).some(inSound));
    if (skip && term.words.length === 1) continue;
    i = last;
    if (!skip) found.push({ start, end, name: term.name, categoryId: term.categoryId!, tagId: term.tagId });
  }

  for (const sound of sounds) {
    const free = tokens.filter((t) => t.start >= sound.start && t.end <= sound.end
      && !found.some((f) => t.start < f.end && t.end > f.start));
    const heard = free.findIndex((t) => isSoundWord(text.slice(t.start, t.end)));
    if (heard < 0) continue;
    const between = (a: Token, b: Token) => !found.some((f) => f.start >= a.end && f.end <= b.start);
    let a = heard;
    let b = heard;
    while (a > 0 && between(free[a - 1], free[a])) a--;
    while (b < free.length - 1 && between(free[b], free[b + 1])) b++;
    if (isFree(free[a].start, free[b].end)) found.push({ start: free[a].start, end: free[b].end, name: sound.name, categoryId: 'sound' });
  }
  return found.sort((x, y) => x.start - y.start);
}

/** Speakers, and each word of their names, so ROSE and Bishop are people and not things. */
export function speakerNames(doc: PMNode): Set<string> {
  const names = new Set<string>();
  doc.descendants((node) => {
    if (node.type.name !== 'character') return;
    const name = cueName(node.textContent);
    if (!name) return;
    names.add(name);
    name.split(/\s+/).forEach((w) => names.add(w));
  });
  return names;
}

export function findTagSuggestions(input: TagSuggestionInput): TagSuggestion[] {
  const lexicons = { own: taggedLexicon(input), words: input.english ? englishLexicon() : null };
  const names = speakerNames(input.doc);
  const order = new Map(input.tagCategories.map((c, i) => [c.id, i]));
  const dismissed = new Set(input.dismissed);
  const byKey = new Map<string, TagSuggestion>();
  let sceneIndex = -1;
  let sceneName = '';

  input.doc.descendants((node, pos, parent) => {
    if (node.type.name === 'sceneHeading') { sceneIndex++; sceneName = node.textContent; return false; }
    if (!node.isTextblock) return true;
    const type = node.type.name;
    // An AV script's audio column is what is said.
    const spoken = type === 'avPara' && parent?.attrs.side === 'audio';
    if (!DESCRIPTION.has(type) || spoken) return false;
    const { text, tagged } = readBlock(node);
    for (const f of findInBlock(text, tagged, lexicons, names)) {
      if (!order.has(f.categoryId)) continue;
      const key = `${f.categoryId}:${plain(f.name)}`;
      if (dismissed.has(key)) continue;
      let suggestion = byKey.get(key);
      if (!suggestion) byKey.set(key, suggestion = { key, name: f.name, categoryId: f.categoryId, mentions: [] });
      if (f.tagId) suggestion.tagId ??= f.tagId;
      const tidy = (part: string) => part.replace(/[\s\uFFFC]+/g, ' ');
      suggestion.mentions.push({
        from: pos + 1 + f.start, to: pos + 1 + f.end, text: text.slice(f.start, f.end),
        // Cut at a word, not through one.
        before: tidy(f.start > CONTEXT ? text.slice(f.start - CONTEXT, f.start).replace(/^\S*\s/, '') : text.slice(0, f.start)),
        after: tidy(f.end + CONTEXT < text.length ? text.slice(f.end, f.end + CONTEXT).replace(/\s\S*$/, '') : text.slice(f.end)),
        sceneIndex, sceneName, elementType: type,
      });
    }
    return false;
  });

  return [...byKey.values()].sort((a, b) => order.get(a.categoryId)! - order.get(b.categoryId)!
    || b.mentions.length - a.mentions.length || a.mentions[0].from - b.mentions[0].from);
}
