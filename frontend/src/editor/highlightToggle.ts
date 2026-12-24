/**
 * The Highlight button, Format → Style → Highlight and Mod-Shift-H: one
 * control that puts a highlight on and takes it off, the way Bold works.
 */
import type { Editor } from '@tiptap/react';
import type { Mark } from '@tiptap/pm/model';
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { useEditorStore } from '../stores/editorStore';

export const HIGHLIGHT_SHORTCUT = 'Mod-Shift-h';

/** Whether the selection (or the text typed next) is highlighted, and the first colour in it. */
export function highlightAt(state: EditorState): { active: boolean; color: string | null } {
  const type = state.schema.marks.highlight;
  const { selection, doc } = state;
  if (!type) return { active: false, color: null };
  const colorOf = (mark: Mark | undefined) => (mark?.attrs.color as string | null | undefined) ?? null;
  if (selection.empty) {
    const mark = type.isInSet(state.storedMarks ?? selection.$from.marks());
    return { active: !!mark, color: colorOf(mark) };
  }
  let any = false;
  let all = true;
  let color: string | null = null;
  for (const range of selection.ranges) {
    doc.nodesBetween(range.$from.pos, range.$to.pos, (node) => {
      if (!node.isText) return;
      const mark = type.isInSet(node.marks);
      if (!mark) all = false;
      else color ??= colorOf(mark);
      any = true;
    });
  }
  return { active: any && all, color };
}

/** The stretch of one highlight around the cursor, however other styles split it. */
function highlightRun(state: EditorState): { from: number; to: number } | null {
  const { $from } = state.selection;
  const type = state.schema.marks.highlight;
  const here = type.isInSet($from.marks());
  if (!here) return null;
  let run: { from: number; to: number } | null = null;
  let found: { from: number; to: number } | null = null;
  $from.parent.forEach((node, offset) => {
    const mark = type.isInSet(node.marks);
    if (!mark || mark.attrs.color !== here.attrs.color) { run = null; return; }
    const from = $from.start() + offset;
    const to = from + node.nodeSize;
    if (run) run.to = to;
    else run = { from, to };
    if (run.from <= $from.pos && $from.pos <= run.to) found = run;
  });
  return found;
}

/**
 * Take the highlight, of any colour, off the selection. With nothing selected
 * it is the whole highlight the cursor is in. Null when there is none.
 */
export function removeHighlightTransaction(state: EditorState): Transaction | null {
  const { selection, tr } = state;
  const type = state.schema.marks.highlight;
  if (!type) return null;
  if (!selection.empty) {
    for (const range of selection.ranges) tr.removeMark(range.$from.pos, range.$to.pos, type);
    return tr.docChanged ? tr : null;
  }
  const run = highlightRun(state);
  if (run) tr.removeMark(run.from, run.to, type);
  else if (!highlightAt(state).active) return null;
  return tr.removeStoredMark(type);
}

/**
 * Highlight in `color`, or take the highlight off when all of the selection
 * already has one. With nothing selected it removes the highlight around the
 * cursor, or starts one for the text typed next. At the end of a highlight,
 * where a writer has just typed it, the cursor only leaves it.
 */
export function toggleHighlightTransaction(state: EditorState, color: string): Transaction | null {
  const { selection } = state;
  const type = state.schema.marks.highlight;
  if (!type || !(selection.empty ? selection instanceof TextSelection : true)) return null;
  if (highlightAt(state).active) {
    const atEnd = selection.empty && highlightRun(state)?.to === selection.from;
    // Cursor on its own at the end, or a highlight started and not typed in yet.
    if (atEnd) return state.tr.removeStoredMark(type);
    return removeHighlightTransaction(state);
  }
  const mark = type.create({ color });
  if (selection.empty) {
    return selection.$from.parent.type.allowsMarkType(type) ? state.tr.addStoredMark(mark) : null;
  }
  const tr = state.tr;
  for (const range of selection.ranges) tr.addMark(range.$from.pos, range.$to.pos, mark);
  return tr.docChanged ? tr : null;
}

function run(editor: Editor | null, build: (state: EditorState) => Transaction | null): void {
  if (!editor || editor.isDestroyed || !editor.isEditable) return;
  try {
    const tr = build(editor.state);
    if (tr) editor.view.dispatch(tr);
  } catch (err) {
    console.error('[highlight] could not change the highlight', err);
  }
  editor.commands.focus(undefined, { scrollIntoView: false });
}

/** On or off, in the colour the writer used last. */
export const toggleHighlight = (editor: Editor | null) =>
  run(editor, (state) => toggleHighlightTransaction(state, useEditorStore.getState().highlightColor));

export const removeHighlight = (editor: Editor | null) => run(editor, removeHighlightTransaction);
