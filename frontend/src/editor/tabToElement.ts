/**
 * Tab: on to the element that follows this one.
 *
 * At the end of a line with text that is a new line below. On a blank line it
 * is the same line under another type: the writer pressed Enter, got a line and
 * wants it to be something else, and splitting it left an empty line behind
 * (#633).
 */
import type { Editor } from '@tiptap/core';
import type { Attrs } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { PARENTHETICAL, wrapEmptyParenthetical } from './autoParentheses';
import { isBlankBlock } from './blankLine';

/**
 * Turn the blank line the cursor is on into a `typeName`. False, with nothing
 * dispatched, when the line has text or its container does not take that type.
 */
export function retypeBlankLine(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  typeName: string,
  attrs: Attrs = {},
): boolean {
  const { $from, empty } = state.selection;
  const node = $from.parent;
  const type = state.schema.nodes[typeName];
  if (!empty || !type || $from.depth === 0 || !isBlankBlock(node)) return false;
  const index = $from.index($from.depth - 1);
  if (!$from.node($from.depth - 1).canReplaceWith(index, index + 1, type)) return false;
  if (dispatch) {
    const { tr } = state;
    // Stray spaces would indent whatever is typed next.
    if (node.content.size > 0) tr.delete($from.start(), $from.end());
    tr.setBlockType(tr.selection.from, tr.selection.from, type, { ...node.attrs, ...attrs });
    wrapEmptyParenthetical(tr);
    dispatch(tr.scrollIntoView());
  }
  return true;
}

/**
 * Tab from the line the cursor is on to a `typeName`. `keepLine` is for a line
 * with nothing typed that does not look blank, such as a comic script's PANEL 3:
 * it stays, and the new element goes below it.
 */
export function tabToElement(editor: Editor, typeName: string, attrs: Attrs = {}, keepLine = false): boolean {
  if (!keepLine && retypeBlankLine(editor.state, editor.view.dispatch, typeName, attrs)) return true;
  return editor.chain().splitBlock().setNode(typeName, attrs)
    // A new, empty direction line starts as "()" with the cursor between
    // (#438; editor/autoParentheses).
    .command(({ tr }) => { if (typeName === PARENTHETICAL) wrapEmptyParenthetical(tr); return true; })
    .run();
}
