/**
 * Script Health's action line check: habits that slow a reader of action down.
 *
 * - "begins to run" or "starts running", where "runs" says it;
 * - "we see" and "we hear", which bring up the camera;
 * - a "(beat)" that doesn't say what fills the pause;
 * - a paragraph that turns to one new thing after another;
 * - the past tense, where a script tells what happens now (utils/pastTense).
 *
 * English only, by fixed patterns, and each has good uses, so nothing is
 * changed for the writer. Passive voice is left to Writing Suggestions.
 */
import type { Node as PmNode } from '@tiptap/pm/model';
import { ABBREVIATION, MASK, styleBlocks } from './houseStyle';
import { pastTenseVerb } from './pastTense';
import { cueName } from './scriptStatistics';

export type ActionLineCheck = 'beginsTo' | 'weSee' | 'bareBeat' | 'manyImages' | 'pastTense';

export interface ActionLineFinding {
  check: ActionLineCheck;
  position: number;
  /** The sentence, or the paragraph for manyImages. */
  excerpt: string;
  /** The words found. */
  reference?: string;
  /** For manyImages: about how many. */
  images?: number;
}

/** A paragraph is reported from this many images, once it is also long enough to look dense on the page. */
export const MANY_IMAGES = 4;
const DENSE_WORDS = 40;

export interface ActionLinesInput {
  /** The characters' profiles: with the cues, the names that are not to be read as verbs. */
  characters: readonly { name: string }[];
}

export function actionLineFindings(doc: PmNode, input: ActionLinesInput = { characters: [] }): ActionLineFinding[] {
  const findings: ActionLineFinding[] = [];
  const names = nameWords(doc, input);
  for (const { type, text, pos } of styleBlocks(doc)) {
    const add = (check: ActionLineCheck, at: number, found: string) =>
      findings.push({ check, position: pos + at, reference: found.replace(/\s+/gu, ' '), excerpt: shown(sentenceAt(text, at)) });

    if (type === 'dialogue') {
      for (const m of text.matchAll(BEAT_IN_BRACKETS)) add('bareBeat', m.index, m[0]);
    } else if (type === 'parenthetical') {
      const m = BEAT_ALONE.exec(text);
      if (m) add('bareBeat', m[0].search(/\S/u), m[0].trim());
    } else if (type === 'action') {
      const read = withoutQuotes(text);
      for (const m of read.matchAll(BEGINS)) {
        if (!isCutShort(read, m.index + m[0].length)) add('beginsTo', m.index, m[0]);
      }
      for (const m of read.matchAll(WE_SEE)) add('weSee', m.index, m[0]);
      for (const { at, text: sentence } of sentences(read)) {
        const m = BEAT_ALONE.exec(sentence);
        if (m) add('bareBeat', at, m[0].trim());
        const verb = pastTenseVerb(sentence, names);
        // "Started to rain" is already listed, and has the one fix.
        if (verb && !findings.some((f) => f.position === pos + at + verb.at)) add('pastTense', at + verb.at, verb.word);
      }
      const images = countImages(read);
      if (images >= MANY_IMAGES && wordsOf(read).length >= DENSE_WORDS) {
        findings.push({ check: 'manyImages', position: pos + text.search(/\S/u), excerpt: shown(text), images });
      }
    }
  }
  return findings;
}

/** Every word of the names in the cues and the profiles, in lower case. */
function nameWords(doc: PmNode, input: ActionLinesInput): Set<string> {
  const names = input.characters.map(({ name }) => name);
  doc.descendants((node) => {
    if (node.type.name === 'character') names.push(cueName(node.textContent));
    return !node.isTextblock;
  });
  return new Set(names.flatMap((name) => wordsOf(name.toLowerCase())));
}

// ── Phrases ─────────────────────────────────────────────────────────────

/** After "starts to": "to his feet" and "to the door" are places, not verbs. */
const NOT_A_VERB = 'the|an?|his|her|its|their|my|your|our|this|that|these|those|him|them|me|you|us|it|one|no|and|or|\\w+wards?';
/** Words in -ing that are things: "starts something", "begins morning prayers". */
const NOT_DOING = '(?:some|any|every|no)?thing|morning|evening|king|ring|spring|string|wing|wedding|meeting|ceiling|during|being';
const BEGINS = new RegExp(
  `\\b(?:begin|begins|began|start|starts|started)\\s+(?:\\p{L}+ly\\s+)?(?:to\\s+(?!(?:${NOT_A_VERB})\\b)\\p{L}+|(?!(?:${NOT_DOING})\\b)\\p{L}{2,}ing\\b)`, 'giu');

/** "Begins to" is the right phrase for something that doesn't get done: "begins to speak, but stops". */
const CUT_SHORT = /^[^.!?\n]*(?:\b(?:but|when|until|before|stops?)\b|--|[—–…]|\.{3})/iu;
const STOPS_NEXT = /^[^.!?\n]*[.!?]\s+(?:(?:then|and|but|he|she|they|it)\s+)*(?:stops?|freezes?|hesitates?|halts?|pauses?)\b/iu;
const isCutShort = (text: string, from: number) => {
  const rest = text.slice(from);
  return CUT_SHORT.test(rest) || STOPS_NEXT.test(rest);
};

const WE_SEE = /\bwe\s+(?:(?:can|now|then|also|just|only|finally|suddenly|barely|clearly)\s+){0,2}(?:see|hear|notice|watch|glimpse)\b/giu;

const BEAT = '(?:(?:an?|another|one)\\s+)?(?:(?:long|short|brief|quick|small)\\s+)?(?:beat|pause)';
const BEAT_IN_BRACKETS = new RegExp(`\\(\\s*${BEAT}\\s*[.…]*\\s*\\)`, 'giu');
const BEAT_ALONE = new RegExp(`^\\s*\\(?\\s*${BEAT}\\s*[.…]*\\s*\\)?[.…]*\\s*$`, 'iu');

/** The text with what stands in quotation marks blanked out: a sign's or a song's words are not the writer's own. */
const withoutQuotes = (text: string) =>
  text.replace(/"[^"\n]*"|“[^”\n]*”/gu, (quote) => MASK.repeat(quote.length));

// ── Images ──────────────────────────────────────────────────────────────

const SENTENCE_BREAK = /\n+|[.!?…]["”’')\]\uFFFC]*[^\S\n]+/gu;

/** The sentences of `text`. No lookbehind: Safari before 16.4 cannot read one. */
function sentences(text: string): { at: number; text: string }[] {
  const out: { at: number; text: string }[] = [];
  let from = 0;
  const push = (to: number) => {
    if (text.slice(from, to).trim()) out.push({ at: from, text: text.slice(from, to).trimEnd() });
    from = to;
  };
  for (const found of text.matchAll(SENTENCE_BREAK)) {
    const end = found.index + found[0].length;
    const goesOn = !found[0].includes('\n')
      && (/^["“‘'([]*\p{Ll}/u.test(text.slice(end, end + 4)) || ABBREVIATION.test(text.slice(from, found.index + 1)));
    if (!goesOn) push(end);
  }
  push(text.length);
  return out;
}

const sentenceAt = (text: string, at: number) => sentences(text).filter((s) => s.at <= at).pop()?.text ?? text;
const shown = (text: string) => text.replaceAll(MASK, '');
const wordsOf = (text: string) => text.match(/[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu) ?? [];

/** What can stand before the one a sentence is about. */
const LEADS_IN = /^(?:and|but|then|so|now|as|when|while|still|finally|suddenly|once|again|\p{L}+ly)$/u;
const STILL_THE_SAME = /^(?:he|she|they|it|his|her|hers|their|theirs|its|him|them|both|each|this|that)$/u;
const ARTICLE = /^(?:the|an?|another|one|two|three|some|several)$/u;
/** After a first word in -s: "Grabs the gun" goes on about whoever did the last thing. */
const OBJECT = /^(?:the|an?|his|her|its|their|him|them|it|up|down|out|off|back|over|away)$/u;

/**
 * How many times the paragraph turns to someone or something new. A sentence
 * that goes on about the last one ("She…", "Grabs the gun.") or comes back to
 * one already named is the same image, and so is a single word ("Silence.").
 */
export function countImages(text: string): number {
  const seen = new Set<string>();
  for (const sentence of sentences(text)) {
    let words = wordsOf(sentence.text).map((word) => word.toLowerCase().replace(/['’]s$/u, ''));
    if (words.length < 2) continue;
    while (words.length > 1 && LEADS_IN.test(words[0])) words = words.slice(1);
    const [first, second] = words;
    const goesOn = STILL_THE_SAME.test(first) || /..ing$/u.test(first) || (/[^s]s$/u.test(first) && OBJECT.test(second ?? ''));
    if (goesOn && seen.size) continue;
    const subject = words.find((word) => !ARTICLE.test(word));
    if (subject) seen.add(subject);
  }
  return seen.size;
}
