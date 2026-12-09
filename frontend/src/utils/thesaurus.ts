/**
 * The English thesaurus behind Tools → Thesaurus… and the script's Synonyms
 * menu. The data (data/thesaurus/thesaurus-en.txt, from LibreOffice's WordNet-based
 * thesaurus; test-script/build_thesaurus.py) is one meaning per line:
 *   <n|v|a|r>|<word>[#rank]|=<word>|…|~<similar>|^<related>|!<opposite>
 * A word finds the meanings it is one of the plain words of; its rank orders
 * them, most common first. "=" words are shown with a meaning but don't find it.
 */

import type { EditorState } from '@tiptap/pm/state';

export type PartOfSpeech = 'noun' | 'verb' | 'adjective' | 'adverb';

export interface Meaning {
  pos: PartOfSpeech;
  /** The meaning's other words, then the similar ones. */
  synonyms: string[];
  related: string[];
  opposites: string[];
}

export interface Thesaurus {
  lines: string[];
  /** Lower-case word → [line, rank] pairs. */
  index: Map<string, [number, number][]>;
}

export interface LookUp {
  /** The word the meanings belong to: "walk" when "walked" was looked up. */
  word: string;
  meanings: Meaning[];
}

const POS: Record<string, PartOfSpeech> = { n: 'noun', v: 'verb', a: 'adjective', r: 'adverb' };

export function parseThesaurus(text: string): Thesaurus {
  // '#' lines are the WordNet licence, which travels in the file itself.
  const lines = text.split('\n').filter((line) => line && !line.startsWith('#'));
  const index = new Map<string, [number, number][]>();
  lines.forEach((line, i) => {
    for (const field of line.split('|').slice(1)) {
      if ('=~^!'.includes(field[0])) continue;
      const [word, rank] = field.split('#');
      const key = word.toLowerCase();
      const entries = index.get(key);
      if (entries) entries.push([i, Number(rank ?? 0)]);
      else index.set(key, [[i, Number(rank ?? 0)]]);
    }
  });
  return { lines, index };
}

function meaningOf(line: string, word: string): Meaning {
  const [pos, ...fields] = line.split('|');
  const meaning: Meaning = { pos: POS[pos], synonyms: [], related: [], opposites: [] };
  for (const field of fields) {
    if (field[0] === '^') meaning.related.push(field.slice(1));
    else if (field[0] === '!') meaning.opposites.push(field.slice(1));
    else if (field[0] === '~' || field[0] === '=') meaning.synonyms.push(field.slice(1));
    else {
      const other = field.split('#')[0];
      if (other.toLowerCase() !== word) meaning.synonyms.push(other);
    }
  }
  return meaning;
}

/** WordNet's detachment rules ("morphy"): the forms "walked" or "cities" may be inflections of. */
export function baseForms(word: string): string[] {
  const rules: [string, string][] = [
    ['iest', 'y'], ['ier', 'y'], ['ies', 'y'], ['ses', 's'], ['xes', 'x'], ['zes', 'z'], ['ches', 'ch'], ['shes', 'sh'], ['men', 'man'],
    ['es', 'e'], ['es', ''], ['s', ''], ['ed', 'e'], ['ed', ''], ['ing', 'e'], ['ing', ''],
    ['est', 'e'], ['est', ''], ['er', 'e'], ['er', ''],
  ];
  const forms: string[] = [];
  for (const [suffix, ending] of rules) {
    if (word.length <= suffix.length + 1 || !word.endsWith(suffix)) continue;
    const stem = word.slice(0, -suffix.length);
    forms.push(stem + ending);
    // "running" → "run", "bigger" → "big"
    if (!ending && /([^aeiou])\1$/.test(stem)) forms.push(stem.slice(0, -1));
  }
  return [...new Set(forms)];
}

/** The word's meanings, most common first, or null when the thesaurus has none for it. */
export function lookUp(thesaurus: Thesaurus, word: string): LookUp | null {
  const key = word.trim().toLowerCase().replace(/’/g, "'");
  if (!key) return null;
  for (const form of [key, ...baseForms(key)]) {
    const entries = thesaurus.index.get(form);
    if (!entries) continue;
    const meanings = [...entries]
      .sort((a, b) => a[1] - b[1])
      .map(([line]) => meaningOf(thesaurus.lines[line], form))
      .filter((m) => m.synonyms.length || m.related.length || m.opposites.length);
    if (meanings.length) return { word: form, meanings };
  }
  return null;
}

/** An abbreviation such as "BB" or "U.S.": no use in place of a word in prose. */
const isAbbreviation = (word: string) => /^[\p{Lu}\d.]+$/u.test(word) && /\p{Lu}/u.test(word);

/**
 * A few synonyms for a short menu, the most common meanings first: up to
 * three from each meaning in turn, then more from the first ones. The word
 * itself, its base form and abbreviations are left out.
 */
export function topSynonyms(result: LookUp, count: number, original = result.word): string[] {
  const skip = new Set([result.word, original.toLowerCase()]);
  const lists = result.meanings
    .map((m) => m.synonyms.filter((w) => !skip.has(w.toLowerCase()) && !isAbbreviation(w)))
    .filter((list) => list.length > 0);
  const chosen = new Set<string>();
  for (const take of [3, Infinity]) {
    for (const list of lists) {
      for (const word of list.slice(0, take)) {
        if (chosen.size >= count) return [...chosen];
        chosen.add(word);
      }
    }
  }
  return [...chosen];
}

/** The replacement written the way the word it replaces was: "WALK" → "STROLL", "Walk" → "Stroll". */
export function matchCase(replacement: string, original: string): string {
  const letters = original.replace(/[^\p{L}]/gu, '');
  if (letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) {
    return replacement.toUpperCase();
  }
  if (/^\p{Lu}/u.test(original) && /^\p{Ll}/u.test(replacement)) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

const WORD_CHAR = /[\p{L}\p{M}\p{N}'’-]/u;

/** The word around a character offset in a line of text, as [start, end), or null between words. */
export function wordAround(text: string, offset: number): [number, number] | null {
  let start = offset;
  let end = offset;
  while (start > 0 && WORD_CHAR.test(text[start - 1])) start--;
  while (end < text.length && WORD_CHAR.test(text[end])) end++;
  // Quotes and hyphens at the edges are punctuation: 'walk' or walk-
  while (start < end && /['’-]/.test(text[start])) start++;
  while (end > start && /['’-]/.test(text[end - 1])) end--;
  return end > start && /\p{L}/u.test(text.slice(start, end)) ? [start, end] : null;
}

let loading: Promise<Thesaurus> | null = null;

/** Whether the script is in English, the one language the thesaurus has: an English spelling language is on. */
export function thesaurusFits(enabledLanguages: readonly string[]): boolean {
  return enabledLanguages.some((code) => /^en([_-]|$)/i.test(code));
}

export function loadThesaurus(): Promise<Thesaurus> {
  loading ??= import('../data/thesaurus/thesaurus-en.txt?raw')
    .then((m) => parseThesaurus(m.default))
    .catch((err) => {
      loading = null;
      throw err;
    });
  return loading;
}

const LEAF = '\uFFFC';
const EDGE_SPACE = /^[\s\uFFFC]+|[\s\uFFFC]+$/g;

/**
 * The word to look up in the script: the selection when it is a few words on
 * one line, else the word at the cursor. Null when there is neither.
 */
export function wordAtSelection(state: Pick<EditorState, 'doc' | 'selection'>): { word: string; from: number; to: number } | null {
  const { from, to, $from } = state.selection;
  if (from !== to) {
    // One character per leaf (a line break, a picture), so offsets match the document's.
    const text = state.doc.textBetween(from, to, '\n', LEAF);
    const word = text.replace(EDGE_SPACE, '');
    if (!word || word.length > 60 || /[\n\uFFFC]/.test(word) || !$from.sameParent(state.selection.$to)) return null;
    const lead = text.length - text.replace(/^[\s\uFFFC]+/, '').length;
    return { word, from: from + lead, to: from + lead + word.length };
  }
  if (!$from.parent.isTextblock) return null;
  const text = $from.parent.textBetween(0, $from.parent.content.size, undefined, LEAF);
  const range = wordAround(text, $from.parentOffset);
  if (!range) return null;
  const start = $from.start();
  return { word: text.slice(range[0], range[1]), from: start + range[0], to: start + range[1] };
}
