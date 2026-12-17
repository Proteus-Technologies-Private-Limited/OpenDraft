import type { EditorState, Transaction } from '@tiptap/pm/state';
import { sceneHeadingPositions } from '../utils/sceneHeadingPositions';

/**
 * One transaction giving several scenes the same colour, by their place among
 * the scene headings (as the Index Cards and the Navigator count them). Kept
 * out of the undo history, as a colour set on one card is.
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
  if (!tr.docChanged) return null;
  return tr.setMeta('addToHistory', false);
}
