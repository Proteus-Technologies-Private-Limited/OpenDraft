/**
 * How the script uses its words, for Tools → Analytics → Reports: the words
 * it leans on, scene by scene and speaker by speaker, and the phrases it
 * says more than once — the "again?" a reader notices before the writer does.
 *
 * Only what is read or heard counts: action, dialogue and the like. Scene
 * headings, cues, transitions and parentheticals ("beat", "pause") repeat by
 * design, and the characters' own names are left out of the word list for
 * the same reason.
 *
 * Common words are left out two ways: a list for English, the language most
 * scripts are written in, and, in a script in another language that is long
 * enough to tell, any word in a large share of its passages — the "de" or
 * "है" of whatever language it is in. An English script is left to the list
 * alone, so a word it really does overuse is never taken for glue.
 */
import type { JSONContent } from '@tiptap/react';
import type { ReportTable } from '../plugins/registry';
import { collectReportScenes, cueName, type ReportInput } from './scriptReports';
import { jsonBlockText } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { t } from '../i18n';

/** Words too common to tell anything, in English — the language most scripts are written in. */
const STOP_WORDS = new Set(`
a about above after again against all am an and any are as at be because been before being below between both
but by can could did do does doing down during each few for from further had has have having he her here hers
herself him himself his how i if in into is it its itself just let me more most my myself no nor not now of
off on once only or other our ours ourselves out over own same she should so some such than that the their
theirs them themselves then there these they this those through to too under until up very was we were what
when where which while who whom why will with would you your yours yourself yourselves im youre dont cant
wont isnt its thats theres hes shes theyre were ive youve weve id youd hed shed wed ill youll hell shell
well yeah oh uh um okay ok got get gets go goes going gonna wanna one two back like just
beat pause continued contd more
`.trim().split(/\s+/));

/** A script needs this many passages before how widely a word is spread says it is common. */
const COMMON_MIN_PASSAGES = 30;
/** A word in at least this share of the passages is the language's own glue, not the script's. */
const COMMON_SHARE = 0.35;
/**
 * Below this share of English common words, the script is in another
 * language. English prose runs at 30% and more; Spanish or French, whose
 * "a", "no" or "me" the list happens to share, at a few per cent.
 */
const ENGLISH_SHARE = 0.2;

/** The most a report lists; a script's long tail of words used twice says little. */
const MAX_ROWS = 300;
/** The longest and shortest phrases looked for, in words. */
const PHRASE_MAX = 6;
const PHRASE_MIN = 3;

/** Elements written to be read or heard, rather than to label, join or direct. */
const SKIPPED = new Set(['sceneHeading', 'character', 'transition', 'titlePage', 'parenthetical']);
const DIALOGUE = new Set(['dialogue', 'lyrics']);

/** Where a sentence ends, in the scripts OpenDraft writes. A phrase never runs across one. */
const SENTENCE_END = /[.!?…।॥؟۔。！？]+/u;

interface Token {
  word: string;
  /** As it is written, lower-cased, apostrophes and all ("don't"). */
  written: string;
  /**
   * Written as a name can be: with a capital ("Will", not "will"), or in a
   * script that has no capitals (Devanagari, Arabic, Chinese…), where any
   * word may be one.
   */
  capital: boolean;
}

interface Passage {
  scene: string;
  /** Who says it; empty for action and the like. */
  speaker: string;
  /** Its sentences, each a run of words. */
  sentences: Token[][];
}

let segmenter: Intl.Segmenter | null | undefined;

/**
 * A word as the list keeps it: lower-cased, a French or Italian elided article
 * taken off ("l'homme" → "homme", "c'est" → "est") and any other apostrophe
 * dropped ("don't" → "dont").
 */
function cleanWord(raw: string): string {
  const parts = raw.split(/['’]/);
  const word = parts.length === 2 && parts[0].length <= 2 && parts[1].length >= 3 && /[^aeiou]$/i.test(parts[0])
    ? parts[1]
    : parts.join('');
  // toLowerCase, not toLocaleLowerCase: a Turkish interface would read "IT" as "ıt".
  return word.toLowerCase();
}

export function tokensOf(text: string): Token[] {
  if (segmenter === undefined) {
    segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
  }
  const raw = segmenter
    ? [...segmenter.segment(text)].filter((s) => s.isWordLike).map((s) => s.segment)
    : text.match(/[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}'’]*/gu) ?? [];
  return raw
    .map((w) => ({ word: cleanWord(w), written: w.replace(/’/g, "'").toLowerCase(), capital: !/^\p{Ll}/u.test(w) }))
    .filter((t) => t.word && !/^\p{N}+$/u.test(t.word));
}

/** The words of a passage, lower-cased: by the locale's own word breaks where the browser has them. */
export function wordsOf(text: string): string[] {
  return tokensOf(text).map((t) => t.word);
}

/** Every passage the script reads or speaks, with its scene and speaker. */
function passages(doc: JSONContent, input: ReportInput): Passage[] {
  const sceneAt = new Map(collectReportScenes(doc, input.timing).map((s) => [s.nodeIndex, s.number]));
  const out: Passage[] = [];
  let scene = '';
  let speaker = '';
  const visit = (node: JSONContent) => {
    const type = node.type || '';
    if (type === 'dualDialogue' || type === 'dualDialogueColumn') {
      for (const child of node.content ?? []) visit(child);
      return;
    }
    if (type === 'character') {
      speaker = cueName(jsonBlockText(node));
      return;
    }
    if (type === 'parenthetical') return;
    if (SKIPPED.has(type) || isNonPrintingType(type)) return;
    const isDialogue = DIALOGUE.has(type);
    if (!isDialogue) speaker = '';
    const sentences = jsonBlockText(node).split(SENTENCE_END).map(tokensOf).filter((s) => s.length);
    if (sentences.length) out.push({ scene, speaker: isDialogue ? speaker : '', sentences });
  };
  (doc.content ?? []).forEach((node, i) => {
    if (sceneAt.has(i)) {
      scene = sceneAt.get(i)!;
      speaker = '';
      return;
    }
    if (node.type === 'sceneHeading') return;
    visit(node);
  });
  return out;
}

/** The words of the characters' names, which the word list leaves out where they are written as names. */
export function nameWords(input: ReportInput, speakers: Iterable<string>): Set<string> {
  const names = new Set<string>(speakers);
  for (const profile of input.characterProfiles) if (profile.name) names.add(profile.name);
  return new Set([...names].flatMap((name) => wordsOf(name)));
}

/**
 * Words common to so many passages that they are the language's own, not
 * the script's: none in an English script, which the list covers, or in one
 * too short to tell.
 */
function commonWords(found: Passage[]): Set<string> {
  if (found.length < COMMON_MIN_PASSAGES) return new Set();
  const tokens = found.flatMap((p) => p.sentences.flat());
  if (tokens.filter((tk) => STOP_WORDS.has(tk.word)).length >= tokens.length * ENGLISH_SHARE) return new Set();
  const spread = new Map<string, number>();
  for (const p of found) {
    for (const word of new Set(p.sentences.flatMap((s) => s.map((t) => t.word)))) spread.set(word, (spread.get(word) ?? 0) + 1);
  }
  return new Set([...spread].filter(([, n]) => n / found.length >= COMMON_SHARE).map(([word]) => word));
}

const sceneList = (scenes: Set<string>) => [...scenes].join(', ');

/** Each word the script leans on: how often, in how many scenes, in dialogue or action, and who says it most. */
export function wordUsageReport(input: ReportInput): ReportTable {
  const found = passages(input.doc, input);
  const names = nameWords(input, found.map((p) => p.speaker));
  const common = commonWords(found);
  const byWord = new Map<string, { uses: number; dialogue: number; scenes: Set<string>; speakers: Map<string, number> }>();
  for (const p of found) {
    for (const { word, capital } of p.sentences.flat()) {
      // A name only where it is written as one: a character called WILL leaves "will" alone.
      if (STOP_WORDS.has(word) || common.has(word) || (capital && names.has(word)) || (word.length < 3 && /^[a-z]+$/.test(word))) continue;
      const entry = byWord.get(word) ?? { uses: 0, dialogue: 0, scenes: new Set<string>(), speakers: new Map<string, number>() };
      entry.uses++;
      if (p.scene) entry.scenes.add(p.scene);
      if (p.speaker) {
        entry.dialogue++;
        entry.speakers.set(p.speaker, (entry.speakers.get(p.speaker) ?? 0) + 1);
      }
      byWord.set(word, entry);
    }
  }
  const listed = [...byWord.entries()].filter(([, e]) => e.uses > 1);
  const rows = listed
    .sort((a, b) => b[1].uses - a[1].uses || a[0].localeCompare(b[0]))
    .slice(0, MAX_ROWS)
    .map(([word, e]) => {
      const [top] = [...e.speakers.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      return [word, e.uses, e.scenes.size, e.dialogue, e.uses - e.dialogue, top ? `${top[0]} (${top[1]})` : ''];
    });
  return {
    title: t('messages:reports.wordUsage.label'),
    // What the table lists: words used more than once, and how often in all.
    summary: t('messages:reports.wordUsage.summary', { words: listed.length, uses: listed.reduce((n, [, e]) => n + e.uses, 0) }),
    columns: [
      t('messages:reports.wordUsage.columns.word'), t('messages:reports.wordUsage.columns.uses'),
      t('messages:reports.wordUsage.columns.scenes'), t('messages:reports.wordUsage.columns.dialogue'),
      t('messages:reports.wordUsage.columns.action'), t('messages:reports.wordUsage.columns.mostBy'),
    ],
    rows,
  };
}

/**
 * Phrases of three to six words the script uses more than once, within a
 * sentence, longest first; a phrase that only ever comes as part of a longer
 * one is that one.
 */
export function repeatedPhrasesReport(input: ReportInput): ReportTable {
  const found = passages(input.doc, input);
  const counts = new Map<string, { uses: number; scenes: Set<string>; words: string[] }>();
  for (const p of found) {
    for (const sentence of p.sentences) {
      const words = sentence.map((t) => t.word);
      for (let size = PHRASE_MIN; size <= PHRASE_MAX; size++) {
        for (let i = 0; i + size <= words.length; i++) {
          const run = words.slice(i, i + size);
          if (run.every((w) => STOP_WORDS.has(w))) continue;
          const phrase = run.join(' ');
          const entry = counts.get(phrase) ?? { uses: 0, scenes: new Set<string>(), words: run };
          entry.uses++;
          if (p.scene) entry.scenes.add(p.scene);
          counts.set(phrase, entry);
        }
      }
    }
  }
  const repeated = [...counts].filter(([, e]) => e.uses > 1);
  // Each phrase hides the two one word shorter inside it when they are used
  // no more often than it is: the chain covers every shorter piece, in time
  // that grows with the number of phrases, not its square.
  const hidden = new Set<string>();
  for (const [, e] of repeated) {
    if (e.words.length <= PHRASE_MIN) continue;
    for (const piece of [e.words.slice(1), e.words.slice(0, -1)]) {
      const key = piece.join(' ');
      if (counts.get(key)?.uses === e.uses) hidden.add(key);
    }
  }
  const kept = repeated.filter(([phrase]) => !hidden.has(phrase));
  const rows = kept
    .sort((a, b) => b[1].uses - a[1].uses || b[1].words.length - a[1].words.length || a[0].localeCompare(b[0]))
    .slice(0, MAX_ROWS)
    .map(([phrase, e]) => [phrase, e.uses, sceneList(e.scenes)]);
  return {
    title: t('messages:reports.repeatedPhrases.label'),
    summary: t('messages:reports.repeatedPhrases.summary', { phrases: kept.length }),
    columns: [
      t('messages:reports.repeatedPhrases.columns.phrase'), t('messages:reports.wordUsage.columns.uses'),
      t('messages:reports.repeatedPhrases.columns.sceneNumbers'),
    ],
    rows,
  };
}
