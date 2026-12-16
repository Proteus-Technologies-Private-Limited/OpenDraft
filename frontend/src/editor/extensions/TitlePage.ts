import { Node, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { titlePageAlignment, titlePageStyleField, titlePageTextSize } from '../../utils/customTitlePage';
import { bodyWordCount, roundWordCount, withWordCount, WORD_COUNT_FIELD } from '../../utils/titlePageWordCount';

export interface TitlePageAttrs {
  field: string;
  // Structured title page metadata
  tpTitle: string;
  /** A play's genre line under the title — "A Comedy in Two Acts". */
  tpGenre?: string;
  /** The label line above the author — Fountain's `Credit:`. Blank = "Written by". */
  tpCredit: string;
  tpWrittenBy: string;
  tpBasedOn: string;
  tpDraft: string;
  tpDraftDate: string;
  tpContact: string;
  tpCopyright: string;
  tpWgaRegistration: string;
  tpNotes: string;
  /** The word count line ("about 85,000 words"); its number is kept current. */
  tpWordCount: string;
  /** Title font size in points (default 12). */
  tpTitleFontSize: number;
}

export const TitlePage = Node.create({
  name: 'titlePage',
  group: 'block',
  content: 'inline*',
  defining: true,

  addAttributes() {
    return {
      field: { default: 'title' },
      tpCustom: { default: false },
      tpAlign: { default: null },
      // Structured fields (stored on the title node with field='title')
      tpTitle: { default: '' },
      tpGenre: { default: '' },
      tpCredit: { default: '' },
      tpWrittenBy: { default: '' },
      tpBasedOn: { default: '' },
      tpDraft: { default: '' },
      tpDraftDate: { default: '' },
      tpContact: { default: '' },
      tpCopyright: { default: '' },
      tpWgaRegistration: { default: '' },
      tpNotes: { default: '' },
      tpWordCount: { default: '' },
      tpTitleFontSize: { default: 12 },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="title-page"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const field = node.attrs.field || 'title';
    const size = Number(node.attrs.tpTitleFontSize) || 12;
    const attrs: Record<string, string> = {
      'data-type': 'title-page',
      class: `screenplay-element title-page title-page-${titlePageStyleField(field)}`,
      'data-field': field,
    };
    // Apply a custom title font size (default 12pt is left to CSS).
    if (field === 'title' && size !== 12) attrs.style = `font-size: ${size}pt`;
    // A line placed against the page's usual alignment (a short story's contact block).
    else if (node.attrs.tpAlign) attrs.style = `text-align: ${titlePageAlignment(field, node.attrs.tpAlign)}`;
    if (node.attrs.tpCustom) {
      const fontPt = titlePageTextSize(field, size);
      attrs.style = `text-align: ${titlePageAlignment(field, node.attrs.tpAlign)}; font-size: ${fontPt}pt; line-height: ${fontPt}pt`;
    }
    return ['div', mergeAttributes(HTMLAttributes, attrs), 0];
  },

  addProseMirrorPlugins() {
    return [wordCountPlugin()];
  },
});

const wordCountKey = new PluginKey<boolean>('titlePageWordCount');
/** How long typing has to pause before the count is taken again. */
const WORD_COUNT_DELAY_MS = 1000;

/**
 * The transaction that brings the title page's word count up to date — the
 * line's text and the copy on the title node, which Final Draft export reads —
 * or null when it already is, or the page has no word count.
 */
export function wordCountUpdate(state: EditorState): Transaction | null {
  const targets: { pos: number; node: typeof state.doc }[] = [];
  let titlePos = -1;
  state.doc.forEach((node, pos) => {
    if (node.type.name !== 'titlePage') return;
    if (node.attrs.field === WORD_COUNT_FIELD) targets.push({ pos, node });
    if (node.attrs.field === 'title' && titlePos < 0) titlePos = pos;
  });
  if (!targets.length) return null;
  const count = roundWordCount(bodyWordCount(state.doc));
  const tr = state.tr;
  // From the bottom up, so a replaced line does not move the ones above it.
  for (const { pos, node } of targets.reverse()) {
    const line = withWordCount(node.textContent, count);
    if (line === node.textContent) continue;
    tr.insertText(line, tr.mapping.map(pos + 1), tr.mapping.map(pos + node.nodeSize - 1));
  }
  const title = titlePos >= 0 ? tr.doc.nodeAt(tr.mapping.map(titlePos)) : null;
  if (title?.attrs.tpWordCount) {
    const line = withWordCount(title.attrs.tpWordCount, count);
    if (line !== title.attrs.tpWordCount) tr.setNodeAttribute(tr.mapping.map(titlePos), 'tpWordCount', line);
  }
  return tr.docChanged ? tr : null;
}

/** Whether `tr` puts a whole document in (a script opened, a version restored), not an edit. */
function loadsDocument(tr: Transaction): boolean {
  if (tr.getMeta('preventUpdate')) return true;
  const size = tr.before.content.size;
  return tr.steps.some((step) => {
    const { from, to } = step as unknown as { from?: number; to?: number };
    return from === 0 && to === size && size > 0;
  });
}

/** Whether the page has a word count line, read from the top of the document where the title page is. */
function hasWordCountLine(doc: EditorState['doc']): boolean {
  for (let i = 0; i < doc.childCount; i++) {
    const node = doc.child(i);
    if (node.type.name !== 'titlePage') return false;
    if (node.attrs.field === WORD_COUNT_FIELD) return true;
  }
  return false;
}

/** Whether the editor is in a shared session (y-prosemirror's sync plugin is there). */
function collaborative(state: EditorState): boolean {
  return state.plugins.some((plugin) => (plugin as unknown as { key?: string }).key === 'y-sync$');
}

/**
 * Keeps the number in the title page's word count current.
 *
 * Only the editor that made an edit recounts, a second after typing stops, and
 * only while it can be edited; opening a script never rewrites it. In a shared
 * session no editor rewrites it as people type: two at once would both
 * replace the number and the shared text would merge them. There the count
 * is brought up to date when the title page is opened and at every export
 * (titlePageWordCountJSON). The rewrite is left out of undo history: it is
 * bookkeeping, not something the writer did.
 */
function wordCountPlugin(): Plugin<boolean> {
  return new Plugin<boolean>({
    key: wordCountKey,
    state: {
      init: () => false,
      apply: (tr, pending) => {
        const meta = tr.getMeta(wordCountKey) as boolean | undefined;
        if (meta !== undefined) return meta;
        if (tr.docChanged && !tr.getMeta('y-sync$') && !loadsDocument(tr)) return true;
        return pending;
      },
    },
    view: (view) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const recount = () => {
        timer = undefined;
        if (view.isDestroyed || !wordCountKey.getState(view.state) || !view.editable) return;
        const tr = wordCountUpdate(view.state);
        // Nothing to change sends nothing: the next edit schedules the next look.
        if (tr) view.dispatch(tr.setMeta(wordCountKey, false).setMeta('addToHistory', false));
      };
      return {
        update: (_view, prev) => {
          if (view.state.doc === prev.doc || !wordCountKey.getState(view.state) || !view.editable) return;
          if (collaborative(view.state) || !hasWordCountLine(view.state.doc)) return;
          clearTimeout(timer);
          timer = setTimeout(recount, WORD_COUNT_DELAY_MS);
        },
        destroy: () => clearTimeout(timer),
      };
    },
  });
}

/** The document as JSON with its word count brought up to date, for an export. */
export function titlePageWordCountJSON(state: EditorState): Record<string, unknown> {
  return (wordCountUpdate(state)?.doc ?? state.doc).toJSON();
}
