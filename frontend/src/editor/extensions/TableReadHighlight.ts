/**
 * Marks the line Table Read is reading, and the word it is on, in the script
 * itself (issue #131).
 *
 * Decorations only: nothing is written into the document, nothing reaches
 * collaborators, and the writer's selection is left where it was. The ranges
 * are mapped through edits, so typing while a read plays does not leave the
 * highlight stranded on the wrong words.
 */
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export interface TableReadRange { from: number; to: number }

interface HighlightState {
  block: TableReadRange | null;
  word: TableReadRange | null;
  /** Run Lines: the rehearsed character's lines, hidden so they can be learnt. */
  hidden: TableReadRange[];
  decorations: DecorationSet;
}

export interface TableReadMeta {
  block?: TableReadRange | null;
  word?: TableReadRange | null;
  hidden?: TableReadRange[] | null;
}

const EMPTY: HighlightState = { block: null, word: null, hidden: [], decorations: DecorationSet.empty };

export const tableReadPluginKey = new PluginKey<HighlightState>('tableReadHighlight');

function clamp(range: TableReadRange | null, size: number): TableReadRange | null {
  if (!range) return null;
  const from = Math.max(0, Math.min(range.from, size));
  const to = Math.max(from, Math.min(range.to, size));
  return to > from ? { from, to } : null;
}

/** The decoration that covers the whole block starting at `from`. */
function blockDecoration(state: EditorState, from: number, attrs: { class: string }): Decoration | null {
  const $pos = state.doc.resolve(from);
  if ($pos.depth === 0) return null;
  const start = $pos.before($pos.depth);
  const node = state.doc.nodeAt(start);
  return node ? Decoration.node(start, start + node.nodeSize, attrs) : null;
}

function build(
  state: EditorState,
  block: TableReadRange | null,
  word: TableReadRange | null,
  hidden: TableReadRange[],
): DecorationSet {
  const size = state.doc.content.size;
  const decos: Decoration[] = [];
  for (const range of hidden) {
    const h = clamp(range, size);
    const deco = h && blockDecoration(state, h.from, { class: 'tr-rehearse-hidden' });
    if (deco) decos.push(deco);
  }
  const b = clamp(block, size);
  if (b) {
    // The block's own node, so the whole element is tinted, not just its text.
    const deco = blockDecoration(state, b.from, { class: 'tr-reading-line' });
    if (deco) decos.push(deco);
  }
  const w = clamp(word, size);
  if (w) decos.push(Decoration.inline(w.from, w.to, { class: 'tr-reading-word' }));
  return DecorationSet.create(state.doc, decos);
}

export const TableReadHighlight = Extension.create({
  name: 'tableReadHighlight',

  addProseMirrorPlugins() {
    return [
      new Plugin<HighlightState>({
        key: tableReadPluginKey,
        state: {
          init: () => EMPTY,
          apply(tr: Transaction, prev: HighlightState, _old: EditorState, state: EditorState): HighlightState {
            const meta = tr.getMeta(tableReadPluginKey) as TableReadMeta | undefined;
            if (!meta && !tr.docChanged) return prev;
            const map = (r: TableReadRange | null) =>
              r && tr.docChanged ? { from: tr.mapping.map(r.from), to: tr.mapping.map(r.to, -1) } : r;
            const block = meta && 'block' in meta ? meta.block ?? null : map(prev.block);
            const word = meta && 'word' in meta ? meta.word ?? null : map(prev.word);
            const hidden = meta && 'hidden' in meta
              ? meta.hidden ?? []
              : tr.docChanged ? prev.hidden.map((r) => map(r)!) : prev.hidden;
            if (!block && !word && !hidden.length) return EMPTY;
            return { block, word, hidden, decorations: build(state, block, word, hidden) };
          },
        },
        props: {
          decorations(state) {
            return tableReadPluginKey.getState(state)?.decorations ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});
