/**
 * Parentheses for a direction line (#438).
 *
 * Tab into a new, empty Parenthetical writes "()" with the cursor between, so
 * the writer types the direction straight away: PIERRE (on his phone). Habits
 * from before keep working, and give the same text they always did:
 *
 * - typing "(" in the untouched "()" is taken as the one already there;
 * - typing ")" just before the closing one steps over it, instead of adding a second;
 * - Backspace in the untouched "()" removes both;
 * - leaving the untouched "()" with Tab or Enter empties it first, so the line
 *   is as blank as it was before this existed;
 * - leaving it with Tab or Enter with the cursor still before the closing ")"
 *   (the place typing leaves it) steps past it first: Tab and Enter split the
 *   line at the cursor, and would carry the ")" down onto the next one.
 *
 * Only a Parenthetical the writer has not typed in yet gets them: Tab from the
 * middle of a cue, which carries the rest of the cue onto the new line, adds nothing.
 */
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { Node as PmNode } from '@tiptap/pm/model';

export const PARENTHETICAL = 'parenthetical';
const PAIR = '()';

const isParenthetical = (node: PmNode) => node.type.name === PARENTHETICAL;

/** A Parenthetical holding nothing but the pair Tab put there. */
export function isUntouchedPair(node: PmNode): boolean {
  return isParenthetical(node) && node.childCount === 1 && node.textContent === PAIR;
}

/**
 * Within a transaction that just moved the cursor into a new line: when that
 * line is an empty Parenthetical, write "()" and put the cursor between them.
 * Returns whether it did.
 */
export function wrapEmptyParenthetical(tr: Transaction): boolean {
  const { $from, empty } = tr.selection;
  if (!empty || !isParenthetical($from.parent) || $from.parent.content.size > 0) return false;
  const start = $from.start();
  tr.insertText(PAIR, start);
  tr.setSelection(TextSelection.create(tr.doc, start + 1));
  return true;
}

/** Empty the untouched "()" the cursor is in, before Tab or Enter leaves it. */
export function clearUntouchedPair(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const { $from, empty } = state.selection;
  if (!empty || !isUntouchedPair($from.parent)) return false;
  if (dispatch) {
    const start = $from.start();
    const tr = state.tr.delete(start, start + PAIR.length);
    dispatch(tr.setSelection(TextSelection.create(tr.doc, start)));
  }
  return true;
}

/**
 * Before Tab or Enter leaves a Parenthetical whose rest is only its closing ")":
 * the cursor goes past it, so the line is split after it, not before.
 */
export function stepPastClosing(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const { $from, empty } = state.selection;
  const parent = $from.parent;
  if (!empty || !isParenthetical(parent)) return false;
  const rest = parent.textBetween($from.parentOffset, parent.content.size);
  if (!/^\)+$/.test(rest)) return false;
  if (dispatch) dispatch(state.tr.setSelection(TextSelection.create(state.doc, $from.end())));
  return true;
}

/**
 * A typed "(" or ")" in a Parenthetical: the transaction that stands for it
 * (a cursor move, or nothing at all), or null to type it as usual.
 */
export function parenthesisInput(state: EditorState, from: number, to: number, text: string): Transaction | null {
  if (from !== to || (text !== '(' && text !== ')')) return null;
  const $from = state.doc.resolve(from);
  const parent = $from.parent;
  if (!isParenthetical(parent)) return null;
  const offset = $from.parentOffset;
  if (text === '(') {
    // The "(" of the pair Tab wrote: taken as typed.
    return isUntouchedPair(parent) && offset === 1 ? state.tr : null;
  }
  // ")" just before the line's closing one: step over it.
  const closesLine = offset === parent.content.size - 1 && parent.textContent.endsWith(')');
  if (!closesLine) return null;
  return state.tr.setSelection(TextSelection.create(state.doc, from + 1));
}

/** Backspace between the untouched "(" and ")": both go. */
export function backspaceInPair(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const { $from, empty } = state.selection;
  if (!empty || !isUntouchedPair($from.parent) || $from.parentOffset !== 1) return false;
  return clearUntouchedPair(state, dispatch);
}
