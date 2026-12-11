/**
 * Remove every element of chosen types from a script: all parentheticals, all
 * unprinted notes, or everything but the dialogue. The same removal runs on
 * the open script, where one Undo brings it all back, and on a copy.
 */
import { Fragment, type Node as PmNode, type Schema } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { hasSuggestions, withoutSuggestionsJSON } from '../editor/suggestions';

/** The element types that can be removed, in the order they are offered. */
export const REMOVABLE_ELEMENTS = [
  'parenthetical', 'action', 'transition', 'shot', 'general', 'lyrics',
  'note', 'section', 'newAct', 'endOfAct', 'showEpisode', 'castList', 'screenplayImage',
] as const;
export type RemovableElement = (typeof REMOVABLE_ELEMENTS)[number];

/** What "Dialogue only" removes: everything offered but parentheticals and lyrics, which are spoken or sung. */
export const DIALOGUE_ONLY: RemovableElement[] = REMOVABLE_ELEMENTS.filter((type) => type !== 'parenthetical' && type !== 'lyrics');

const REMOVABLE = new Set<string>(REMOVABLE_ELEMENTS);

/** How many of each removable element the script has; types it has none of are left out. */
export function countElements(doc: PmNode): Partial<Record<RemovableElement, number>> {
  const counts: Partial<Record<RemovableElement, number>> = {};
  doc.descendants((node) => {
    if (node.type.name === 'titlePage') return false;
    if (REMOVABLE.has(node.type.name)) {
      const type = node.type.name as RemovableElement;
      counts[type] = (counts[type] ?? 0) + 1;
      return false;
    }
    return true;
  });
  return counts;
}

/** How many elements of `types` are gone from `after` that `before` had. */
export function removedCount(before: PmNode, after: PmNode, types: Iterable<RemovableElement>): number {
  const was = countElements(before);
  const now = countElements(after);
  let removed = 0;
  for (const type of types) removed += (was[type] ?? 0) - (now[type] ?? 0);
  return removed;
}

/**
 * The ranges to delete, last first. A container left with nothing in it — an
 * alternate — goes with its contents. One its schema would not allow with
 * what is left, such as a dual dialogue down to one column, is left as it
 * was. Returns null when nothing would be left of the script.
 */
function removalRanges(doc: PmNode, types: ReadonlySet<string>): Array<[number, number]> | null {
  const ranges: Array<[number, number]> = [];
  const visit = (parent: PmNode, start: number): boolean => {
    const root = parent === doc;
    const first = ranges.length;
    const kept: PmNode[] = [];
    parent.forEach((child, offset) => {
      const pos = start + offset;
      if (types.has(child.type.name)) {
        ranges.push([pos, pos + child.nodeSize]);
        return;
      }
      if (child.isTextblock || child.isLeaf || child.type.name === 'titlePage') {
        kept.push(child);
        return;
      }
      const mark = ranges.length;
      if (visit(child, pos + 1)) ranges.splice(mark, ranges.length - mark, [pos, pos + child.nodeSize]);
      else kept.push(child);
    });
    // A title page alone is not a script.
    if (root && kept.every((child) => child.type.name === 'titlePage')) return true;
    if (kept.length === parent.childCount) return false;
    if (kept.length === 0) return true;
    if (!parent.type.validContent(Fragment.fromArray(kept))) ranges.splice(first);
    return false;
  };
  if (visit(doc, 0)) return null;
  return ranges.reverse();
}

/**
 * A transaction removing every element of `types` (and, with `notes`, every
 * script note's highlight), or null when that would leave the script empty.
 */
export function removeElementsTransaction(
  state: EditorState,
  types: Iterable<RemovableElement>,
  notes = false,
): Transaction | null {
  const ranges = removalRanges(state.doc, new Set(types));
  if (!ranges) return null;
  const tr = state.tr;
  for (const [from, to] of ranges) tr.delete(from, to);
  const noteMark = (state.schema as Schema).marks.scriptNote;
  if (notes && noteMark) tr.removeMark(0, tr.doc.content.size, noteMark);
  return tr;
}

/**
 * The script as it stands without anyone's pending suggestions, as exports
 * print it: what a copy is made from, so a suggested type or split cannot
 * bring back an element after the removal.
 */
export function withoutSuggestionsDoc(doc: PmNode): PmNode {
  return hasSuggestions(doc) ? doc.type.schema.nodeFromJSON(withoutSuggestionsJSON(doc.toJSON())) : doc;
}
