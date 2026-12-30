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
import { canSplit } from '@tiptap/pm/transform';
import { PARENTHETICAL, wrapEmptyParenthetical } from './autoParentheses';
import { isBlankBlock } from './blankLine';

/** Headings that carry a plan (synopsis, scene details, status) before they are named. */
const HOLDS_A_PLAN = new Set(['sceneHeading', 'section']);

interface TabOptions {
  /**
   * For a line with nothing typed that does not look blank, such as a comic
   * script's PANEL 3: it stays, and the new element goes below it.
   */
  keepLine?: boolean;
  /** The writer is suggesting changes (editor/suggestions). */
  suggesting?: boolean;
}

/**
 * Turn the blank line the cursor is on into a `typeName`. False, with nothing
 * dispatched, when the line has text, its container does not take that type, or
 * changing it would lose something: a blank heading's plan, which no other
 * element can hold, or, while suggesting, the change itself. Two custom
 * elements differ only by attribute, and a suggestion cannot carry that.
 */
export function retypeBlankLine(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  typeName: string,
  attrs: Attrs = {},
  suggesting = false,
): boolean {
  const { $from, empty } = state.selection;
  const node = $from.parent;
  const type = state.schema.nodes[typeName];
  if (!empty || !type || $from.depth === 0 || !isBlankBlock(node)) return false;
  if (HOLDS_A_PLAN.has(node.type.name) || (suggesting && node.type === type)) return false;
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
 * Start a `typeName` below, taking what follows the cursor with it, in one step.
 * Splitting first and setting the attributes after is two, and while suggesting
 * the second is dropped: the new line stayed the custom element it came from.
 */
export function splitInto(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  typeName: string,
  attrs: Attrs,
): boolean {
  const type = state.schema.nodes[typeName];
  const tr = state.tr.deleteSelection();
  const at = tr.selection.from;
  if (!type || !canSplit(tr.doc, at, 1, [{ type, attrs }])) return false;
  dispatch?.(tr.split(at, 1, [{ type, attrs }]).scrollIntoView());
  return true;
}

/** Tab from the line the cursor is on to a `typeName`. */
export function tabToElement(
  editor: Editor,
  typeName: string,
  attrs: Attrs = {},
  { keepLine = false, suggesting = false }: TabOptions = {},
): boolean {
  if (!keepLine && retypeBlankLine(editor.state, editor.view.dispatch, typeName, attrs, suggesting)) return true;
  if (suggesting && editor.state.selection.$from.parent.type.name === typeName) {
    return splitInto(editor.state, editor.view.dispatch, typeName, attrs);
  }
  return editor.chain().splitBlock().setNode(typeName, attrs)
    // A new, empty direction line starts as "()" with the cursor between
    // (#438; editor/autoParentheses).
    .command(({ tr }) => { if (typeName === PARENTHETICAL) wrapEmptyParenthetical(tr); return true; })
    .run();
}
