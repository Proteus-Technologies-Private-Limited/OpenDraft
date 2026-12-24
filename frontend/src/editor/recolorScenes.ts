import type { EditorState, Transaction } from '@tiptap/pm/state';
import { sceneHeadingPositions } from '../utils/sceneHeadingPositions';

/**
 * One transaction giving several scenes the same colour, by their place among
 * the scene headings (as the Index Cards and the Navigator count them). Applied as
 * one step, so a single Undo takes every card back to its old colour.
 */
export function recolorScenesTransaction(state: EditorState, sceneIndexes: Iterable<number>, color: string): Transaction | null {
  const positions = sceneHeadingPositions(state.doc);
  const tr = state.tr;
  for (const i of new Set(sceneIndexes)) {
    const pos = positions[i];
    const node = pos == null ? null : state.doc.nodeAt(pos);
    if (!node || node.type.name !== 'sceneHeading' || (node.attrs.sceneColor ?? '') === color) continue;
    tr.setNodeMarkup(pos, undefined, { ...node.attrs, sceneColor: color });
  }
  return tr.docChanged ? tr : null;
}

/** Colours picked one after another in an open colour picker: the first change, and the script after the latest. */
export interface ColorPick {
  first: Transaction;
  doc: EditorState['doc'];
}

/**
 * Make `tr` part of the undo step `pick` began. Some systems' pickers report
 * every shade tried as a choice; one Undo still takes them all back. False
 * when the script has changed since, which makes `tr` a step of its own.
 */
export function joinColorPick(state: EditorState, tr: Transaction, pick: ColorPick | null): boolean {
  if (!pick || pick.doc !== state.doc) return false;
  tr.setMeta('appendedTransaction', pick.first);
  return true;
}
