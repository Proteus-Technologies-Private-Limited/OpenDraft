/**
 * Flat-text view of the document for find & replace, plus the position map
 * that takes a match back to ProseMirror coordinates.
 *
 * Extracted from SearchReplace.tsx so it can be unit-tested — the vitest setup
 * only collects `*.test.ts` and runs without a DOM.
 *
 * Hard breaks matter here in a way `leafText` does not solve: this walker never
 * calls `textContent`, it visits nodes directly. Without an explicit arm, a
 * `hardBreak` contributes nothing to the haystack, so `NIGHT<br>FALL` reads as
 * `NIGHTFALL` and matches a search for "nightfall" that the writer never typed.
 */
import type { Node as PMNode } from '@tiptap/pm/model';
import { SPEECH_TYPES, speakerBlocks } from '../utils/dialogueTuner';
import { elementIdOf as getElementId } from '../utils/nodeText';

export interface MatchResult {
  from: number;
  to: number;
}

/**
 * Where to look: only in one kind of element (dialogue, action, scene
 * headings, or a custom element by its id), and for speech, only one
 * character's lines. Null for each means anywhere.
 */
export interface SearchScope {
  element: string | null;
  speaker: string | null;
}

export interface ScriptElement {
  /** A built-in element's type, or a custom element's id. */
  id: string;
  /** A custom element's own name; built-in ones are named by the app. */
  customLabel?: string;
}

/** The kinds of element the script has text in, for choosing where to search. */
export function scriptElements(doc: PMNode): ScriptElement[] {
  const found = new Map<string, ScriptElement>();
  doc.descendants((node) => {
    if (!node.isTextblock) return true;
    const id = getElementId(node);
    if (node.textContent.trim() && !found.has(id)) {
      const label = node.type.name === 'customElement' ? (node.attrs as { customLabel?: string }).customLabel : undefined;
      found.set(id, label ? { id, customLabel: label } : { id });
    }
    return false;
  });
  return [...found.values()];
}

/** The characters who speak in the script, for choosing whose lines to search. */
export function scriptSpeakers(doc: PMNode): string[] {
  const names = speakerBlocks(doc).filter((b) => SPEECH_TYPES.has(b.node.type.name)).map((b) => b.speaker);
  return [...new Set(names.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/** The text spans of the blocks `scope` covers, in document order: one walk, however many matches. */
function scopeSpans(doc: PMNode, scope: SearchScope): Array<[number, number]> {
  return speakerBlocks(doc)
    .filter(({ node, speaker }) => (!scope.element || getElementId(node) === scope.element)
      && (!scope.speaker || (SPEECH_TYPES.has(node.type.name) && speaker === scope.speaker)))
    .map(({ node, pos }) => [pos + 1, pos + node.nodeSize - 1]);
}

/**
 * Walk the doc and build a flat text string plus `map[flatIndex] → PM position`.
 *
 * Invariant: `map.length === text.length`. Every character appended to `text`
 * pushes exactly one entry, so a match's start and end indices always resolve.
 * A `-1` entry marks a boundary a match must not span.
 */
export function buildTextMap(doc: PMNode): { text: string; map: number[] } {
  let text = '';
  const map: number[] = [];

  doc.descendants((node, pos) => {
    if (node.isText) {
      const t = node.text!;
      for (let i = 0; i < t.length; i++) map.push(pos + i);
      text += t;
    } else if (node.isLeaf && !node.isText) {
      // Inline leaves — hardBreak today, any future inline atom. Tested BEFORE
      // the isBlock arm, and keyed on isLeaf rather than isInline, so a new
      // atom is covered automatically instead of silently gluing words.
      map.push(-1);
      text += '\n';
    } else if (node.isBlock && text.length > 0) {
      // Insert a sentinel so searches don't span across blocks
      map.push(-1);
      text += '\n';
    }
  });

  return { text, map };
}

/** Lower case, one unit for one, so an index in the result is one in `text`: "İ" alone would become two. */
function foldCase(text: string): string {
  const folded = text.toLowerCase();
  if (folded.length === text.length) return folded;
  return text.replace(/[^]/gu, (c) => {
    const low = c.toLowerCase();
    return low.length === c.length ? low : c;
  });
}

// Letters of every script with their vowel signs and joiners, where `\b` knows only a-z.
const WORD_CHAR = /[\p{L}\p{M}\p{N}_\u200c\u200d]/u;

/**
 * Where `searchTerm` starts in `text`, in order. Shared by Find & Replace and
 * the search of a project's saved scripts (utils/projectFind), so both count
 * the same matches.
 */
export function matchStarts(text: string, searchTerm: string, matchCase: boolean, wholeWord: boolean): number[] {
  if (!searchTerm) return [];
  const haystack = matchCase ? text : foldCase(text);
  const needle = matchCase ? searchTerm : foldCase(searchTerm);
  const wordStart = WORD_CHAR.test(needle[0]);
  const wordEnd = WORD_CHAR.test(needle[needle.length - 1]);
  const starts: number[] = [];
  let idx = 0;
  while ((idx = haystack.indexOf(needle, idx)) !== -1) {
    const end = idx + needle.length;
    const whole = !wholeWord || (
      !(wordStart && idx > 0 && WORD_CHAR.test(haystack[idx - 1]))
      && !(wordEnd && end < haystack.length && WORD_CHAR.test(haystack[end])));
    if (whole) starts.push(idx);
    idx += whole && wholeWord ? needle.length : 1;
  }
  return starts;
}

export function findAllMatches(
  doc: PMNode,
  searchTerm: string,
  matchCase: boolean,
  wholeWord: boolean,
  scope: SearchScope = { element: null, speaker: null },
): MatchResult[] {
  if (!searchTerm) return [];

  const { text, map } = buildTextMap(doc);
  const results: MatchResult[] = [];
  for (const start of matchStarts(text, searchTerm, matchCase, wholeWord)) {
    // A match that touches a sentinel would cross a block boundary or a hard
    // break, which is never a real match.
    const span = map.slice(start, start + searchTerm.length);
    if (span.some((pos) => pos < 0)) continue;
    results.push({ from: span[0], to: span[span.length - 1] + 1 });
  }

  if (!scope.element && !scope.speaker) return results;
  // Matches and spans are both in document order, so one pass pairs them.
  const spans = scopeSpans(doc, scope);
  let i = 0;
  return results.filter((m) => {
    while (i < spans.length && spans[i][1] < m.from) i++;
    return i < spans.length && spans[i][0] <= m.from;
  });
}
