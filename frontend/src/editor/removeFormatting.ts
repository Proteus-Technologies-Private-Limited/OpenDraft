/**
 * Format → Remove Formatting: the writer's own character styling comes off,
 * leaving the text as the script's format draws it.
 *
 * Only styling goes. Script notes, production tags, suggestions, revision
 * marks, authorship and text language are part of the script's record, not
 * its look, so they stay — `textStyle` carries some of them alongside the
 * colour, size and font, which is why it is trimmed rather than removed.
 */
import type { EditorState, Transaction } from '@tiptap/pm/state';

export const STYLE_MARKS = [
  'bold', 'italic', 'underline', 'strike', 'subscript', 'superscript', 'highlight', 'formatOverride',
] as const;

/** The `textStyle` attributes that are styling. */
export const STYLE_TEXT_ATTRS = ['color', 'fontSize', 'fontFamily'] as const;

/**
 * The transaction that removes styling from the selection — or, with nothing
 * selected, from the whole element the cursor is in. Null when there is none.
 */
export function removeFormattingTransaction(state: EditorState): Transaction | null {
  const { selection, schema, doc } = state;
  let { from, to } = selection;
  if (selection.empty) {
    if (!selection.$from.parent.isTextblock) return null;
    from = selection.$from.start();
    to = selection.$from.end();
  }
  if (from >= to) return null;
  const tr = state.tr;
  for (const name of STYLE_MARKS) {
    const type = schema.marks[name];
    if (type) tr.removeMark(from, to, type);
  }
  const textStyle = schema.marks.textStyle;
  if (textStyle) {
    doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isText) return;
      const mark = textStyle.isInSet(node.marks);
      if (!mark || !STYLE_TEXT_ATTRS.some((a) => mark.attrs[a] != null)) return;
      const attrs: Record<string, unknown> = { ...mark.attrs };
      for (const a of STYLE_TEXT_ATTRS) if (a in attrs) attrs[a] = null;
      const start = Math.max(pos, from);
      const end = Math.min(pos + node.nodeSize, to);
      tr.removeMark(start, end, textStyle);
      if (Object.values(attrs).some((v) => v != null)) tr.addMark(start, end, textStyle.create(attrs));
    });
  }
  return tr.docChanged ? tr : null;
}
