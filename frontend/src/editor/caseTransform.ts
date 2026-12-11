/**
 * Changing the case of a selection without changing anything else.
 *
 * The obvious implementation — read the selection as a string, upper-case it,
 * write it back over the range — destroys the document. `insertText` over a
 * multi-block range replaces the block boundaries too, so several selected
 * lines came back as one, and the inserted plain text carried none of the marks
 * the original had: bold, italic, script notes and revision highlights all went
 * with it.
 *
 * Each text node is rewritten where it sits instead. Block structure is never
 * part of the replaced range, and each piece is re-created with the marks it
 * already had.
 */
import type { Node as PMNode } from '@tiptap/pm/model';
import { TextSelection, type Transaction } from '@tiptap/pm/state';

export type CaseTransform = 'upper' | 'lower' | 'capitalize';

const LETTER = /\p{L}/u;
const WORD_CONT = /[\p{N}\p{M}]/u;
const APOSTROPHE = /['’]/;

/**
 * Whether a selection should be raised to capitals or dropped out of them.
 * Already all-caps means the writer is toggling it back off.
 */
export function shouldUpperCase(text: string): boolean {
  return text !== text.toUpperCase();
}

/**
 * Capitalize the first letter of every word and lowercase the remaining
 * letters, carrying `inWord` across adjacent text nodes so split marks or
 * mid-word selections never capitalize mid-word letters.
 */
function stepWordCapitalization(text: string, inWord: boolean): { next: string; inWord: boolean } {
  let next = '';
  for (const ch of text) {
    if (LETTER.test(ch)) {
      next += inWord ? ch.toLowerCase() : ch.toUpperCase();
      inWord = true;
    } else if (WORD_CONT.test(ch)) {
      next += ch;
      inWord = true;
    } else if (APOSTROPHE.test(ch)) {
      next += ch;
      // An apostrophe inside a word (don't, John's) keeps the word going;
      // one at the start ('hello) leaves the next letter as a word start.
    } else {
      next += ch;
      inWord = false;
    }
  }
  return { next, inWord };
}

/** Whether `targetOffset` inside `block` continues a word that started earlier in the block. */
function wordStateBefore(block: PMNode, targetOffset: number): boolean {
  let inWord = false;
  let offset = 0;
  for (let i = 0; i < block.childCount && offset < targetOffset; i++) {
    const child = block.child(i);
    if (child.isText && child.text) {
      const take = Math.min(child.text.length, targetOffset - offset);
      inWord = stepWordCapitalization(child.text.slice(0, take), inWord).inWord;
    } else {
      inWord = false;
    }
    offset += child.nodeSize;
  }
  return inWord;
}

/**
 * Rewrites the case of every text node between `from` and `to`. Returns whether
 * anything changed, so a caller can leave the document untouched when nothing
 * would move — an all-digit selection, say.
 */
export function applyCaseToRange(
  tr: Transaction,
  doc: PMNode,
  from: number,
  to: number,
  mode: CaseTransform | boolean,
): boolean {
  const resolved: CaseTransform = typeof mode === 'boolean' ? (mode ? 'upper' : 'lower') : mode;
  let changed = false;
  let inWord = false;

  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isTextblock) {
      inWord = resolved === 'capitalize' && from > pos + 1
        ? wordStateBefore(node, from - (pos + 1))
        : false;
      return true;
    }
    if (!node.isText || !node.text) {
      if (node.isInline) inWord = false;
      return true;
    }
    // Only the part of this text node that is actually selected.
    const start = Math.max(pos, from);
    const end = Math.min(pos + node.nodeSize, to);
    if (start >= end) return true;
    const slice = node.text.slice(start - pos, end - pos);
    let next: string;
    if (resolved === 'upper') {
      next = slice.toUpperCase();
    } else if (resolved === 'lower') {
      next = slice.toLowerCase();
    } else {
      const stepped = stepWordCapitalization(slice, inWord);
      next = stepped.next;
      inWord = stepped.inWord;
    }
    if (next === slice) return true;
    // Mapped, because a case change is not always length-preserving — German ß
    // upper-cases to SS — and an earlier rewrite in this same pass may already
    // have shifted everything after it.
    tr.replaceWith(
      tr.mapping.map(start),
      tr.mapping.map(end),
      tr.doc.type.schema.text(next, node.marks),
    );
    changed = true;
    return true;
  });
  return changed;
}

/**
 * Apply a case transform (or toggle ALL CAPS) to `[from, to]` and keep the
 * changed range selected. Returns `false` when nothing changed.
 */
export function applyCaseToSelection(
  tr: Transaction,
  from: number,
  to: number,
  mode: CaseTransform | 'toggle',
): boolean {
  if (from >= to) return false;
  const resolved: CaseTransform = mode === 'toggle'
    ? (shouldUpperCase(tr.doc.textBetween(from, to, '\n')) ? 'upper' : 'lower')
    : mode;
  if (!applyCaseToRange(tr, tr.doc, from, to, resolved)) return false;
  // Keep the selection on what was just changed, so the writer can see it
  // and toggle or switch case straight away.
  tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(from, -1), tr.mapping.map(to, 1)));
  return true;
}
