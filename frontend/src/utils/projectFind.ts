/**
 * Find in Every Script: the words of a project's saved scripts, searched as
 * Find & Replace searches the open one (editor/searchMap), so the n-th match
 * here is the n-th match there and a hit can be opened in its place.
 */
import type { JSONContent } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';
import { matchStarts, type MatchResult } from '../editor/searchMap';
import { SPEECH_TYPES } from './dialogueTuner';
import { characterKey, jsonBlockText } from './nodeText';

export interface FindQuery {
  term: string;
  matchCase: boolean;
  wholeWord: boolean;
}

/** One block of a script's text, with what the results say about it. */
export interface ScriptLine {
  text: string;
  /** The block's element: a built-in type or a custom element's id. */
  element: string;
  /** A custom element's own name. */
  customLabel?: string;
  /** Who speaks it, for speech. */
  speaker: string;
  /** The heading of the scene it is in; empty before the first. */
  scene: string;
}

export interface FindHit {
  /** Its place among all the matches in its script. */
  index: number;
  line: ScriptLine;
  /** Where the match starts in the line's text. */
  offset: number;
}

const INLINE = new Set(['text', 'hardBreak']);

/** The lines of a saved script that hold text, in order. */
export function scriptLines(doc: JSONContent | null | undefined): ScriptLine[] {
  const lines: ScriptLine[] = [];
  let scene = '';
  let speaker = '';
  const walk = (node: JSONContent) => {
    const children = node.content ?? [];
    if (!children.some((c) => INLINE.has(c.type ?? ''))) {
      // Each column of dual dialogue has its own speaker, and nobody speaks after it.
      if (node.type === 'dualDialogueColumn') speaker = '';
      children.forEach(walk);
      if (node.type === 'dualDialogueColumn') speaker = '';
      return;
    }
    const text = jsonBlockText(node);
    const type = node.type ?? '';
    const id = type === 'customElement' ? node.attrs?.customTypeId : null;
    if (type === 'sceneHeading') scene = text.replace(/\s+/g, ' ').trim();
    if (type === 'character') speaker = characterKey(text);
    else if (!SPEECH_TYPES.has(type)) speaker = '';
    lines.push({
      text,
      element: typeof id === 'string' && id ? id : type,
      ...(id && typeof node.attrs?.customLabel === 'string' ? { customLabel: node.attrs.customLabel } : {}),
      speaker: SPEECH_TYPES.has(type) ? speaker : '',
      scene,
    });
  };
  if (doc) walk(doc);
  return lines;
}

export function findInLines(lines: readonly ScriptLine[], { term, matchCase, wholeWord }: FindQuery): FindHit[] {
  const hits: FindHit[] = [];
  for (const line of lines) {
    for (const offset of matchStarts(line.text, term, matchCase, wholeWord)) hits.push({ index: hits.length, line, offset });
  }
  return hits;
}

/**
 * Which of the open script's matches a hit is: the nearest to its place whose
 * line reads the same, since the script may have changed since it was
 * searched; failing that, the one now in its place. -1 when there are none.
 */
export function hitIndex(doc: PMNode, matches: readonly MatchResult[], hit: { index: number; text: string; offset: number }): number {
  let best = -1;
  matches.forEach((m, i) => {
    const at = doc.resolve(m.from);
    if (at.parentOffset !== hit.offset || at.parent.textContent !== hit.text) return;
    if (best < 0 || Math.abs(i - hit.index) < Math.abs(best - hit.index)) best = i;
  });
  return best >= 0 ? best : Math.min(hit.index, matches.length - 1);
}
