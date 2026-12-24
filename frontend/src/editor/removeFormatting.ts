/**
 * Format → Remove Formatting: the writer's own character styling comes off —
 * all of it, or only the kinds chosen in RemoveFormattingDialog — leaving the
 * text as the script's format draws it.
 *
 * Only styling goes. Script notes, production tags, suggestions, revision
 * marks, authorship and text language are part of the script's record, not
 * its look, so they stay — `textStyle` carries some of them alongside the
 * colour, size and font, which is why it is trimmed rather than removed.
 *
 * While suggesting, only the styles a suggestion can carry come off, so the
 * whole edit becomes one proposal instead of part proposal, part refusal.
 */
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { SUGGESTIBLE_FORMATS } from './suggestions';

/**
 * `formatOverride` turns off a style the script's format applies ("not bold"
 * in a bold scene heading). Taking it off brings that style back, so it goes
 * only with all formatting, never because the writer chose to remove bold.
 */
export const STYLE_MARKS = [
  'bold', 'italic', 'underline', 'strike', 'subscript', 'superscript', 'highlight', 'formatOverride',
] as const;

/** The `textStyle` attributes that are styling. */
export const STYLE_TEXT_ATTRS = ['color', 'fontSize', 'fontFamily'] as const;

export type FormattingKind = (typeof STYLE_MARKS)[number] | (typeof STYLE_TEXT_ATTRS)[number];

/** Whether a kind can be taken off as a suggestion. */
export const isSuggestibleKind = (kind: FormattingKind): boolean =>
  (SUGGESTIBLE_FORMATS as readonly string[]).includes(kind);

/** The selection — or, with nothing selected, the whole element the cursor is in. */
function targetRange({ selection }: EditorState): { from: number; to: number } | null {
  let { from, to } = selection;
  if (selection.empty) {
    if (!selection.$from.parent.isTextblock) return null;
    from = selection.$from.start();
    to = selection.$from.end();
  }
  return from < to ? { from, to } : null;
}

/** The kinds of styling found where Remove Formatting would act. */
export function formattingPresent(state: EditorState): Set<FormattingKind> {
  const found = new Set<FormattingKind>();
  const range = targetRange(state);
  if (!range) return found;
  state.doc.nodesBetween(range.from, range.to, (node) => {
    // Inline nodes other than text (a line break) can carry marks too.
    if (!node.isInline) return;
    for (const mark of node.marks) {
      const name = mark.type.name;
      if ((STYLE_MARKS as readonly string[]).includes(name)) found.add(name as FormattingKind);
      else if (name === 'textStyle' && node.isText) {
        for (const attr of STYLE_TEXT_ATTRS) if (mark.attrs[attr] != null) found.add(attr);
      }
    }
  });
  return found;
}

/**
 * The transaction that removes styling from the selection — or, with nothing
 * selected, from the whole element the cursor is in. `kinds` limits it to the
 * styles chosen; left out, every style goes. Null when there is none.
 */
export function removeFormattingTransaction(
  state: EditorState,
  opts: { suggesting?: boolean; kinds?: ReadonlySet<FormattingKind> } = {},
): Transaction | null {
  const { schema, doc } = state;
  const range = targetRange(state);
  if (!range) return null;
  const { from, to } = range;
  const wanted = (kind: FormattingKind) =>
    (!opts.kinds || opts.kinds.has(kind)) && (!opts.suggesting || isSuggestibleKind(kind));
  const tr = state.tr;
  for (const name of STYLE_MARKS) {
    const type = schema.marks[name];
    if (type && wanted(name)) tr.removeMark(from, to, type);
  }
  const textAttrs = STYLE_TEXT_ATTRS.filter(wanted);
  const textStyle = textAttrs.length ? schema.marks.textStyle : undefined;
  if (textStyle) {
    doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isText) return;
      const mark = textStyle.isInSet(node.marks);
      if (!mark || !textAttrs.some((a) => mark.attrs[a] != null)) return;
      const attrs: Record<string, unknown> = { ...mark.attrs };
      for (const a of textAttrs) if (a in attrs) attrs[a] = null;
      const start = Math.max(pos, from);
      const end = Math.min(pos + node.nodeSize, to);
      tr.removeMark(start, end, textStyle);
      if (Object.values(attrs).some((v) => v != null)) tr.addMark(start, end, textStyle.create(attrs));
    });
  }
  return tr.docChanged ? tr : null;
}
