/**
 * Collapsible scenes: a scene can be folded down to its heading, hiding
 * everything up to the next scene heading or act, so the script can be
 * scrolled as a list of headings without leaving the editor.
 *
 * Folding is a view of the script, never part of it: nothing is written to the
 * document, so saving, exporting, page counts and collaborators are unaffected.
 * A folded scene opens again on its own when the caret lands inside it — from
 * Find, the Scene Navigator, or an undo.
 */
import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { t } from '../../i18n';

export interface SceneFoldingOptions {
  /** Called whenever the script goes from no folded scenes to some, or back. */
  onFoldedChange: (anyFolded: boolean) => void;
}

interface FoldState {
  /** Positions of the folded scene headings, ascending. */
  folded: number[];
  decorations: DecorationSet;
}

type FoldMeta = { toggle: number } | { all: boolean };

export const sceneFoldingPluginKey = new PluginKey<FoldState>('sceneFolding');

const isBoundary = (n: PMNode) => n.type.name === 'sceneHeading' || n.type.name === 'newAct';

/** Top-level offsets of the scene headings in `doc`. */
export function sceneHeadingPositions(doc: PMNode): number[] {
  const out: number[] = [];
  doc.forEach((node, offset) => {
    if (node.type.name === 'sceneHeading') out.push(offset);
  });
  return out;
}

/** The range a folded heading at `pos` hides: from after it to the next scene or act. */
export function foldedRange(doc: PMNode, pos: number): { from: number; to: number } {
  const from = pos + doc.nodeAt(pos)!.nodeSize;
  let to = from;
  for (let i = doc.resolve(from).index(0); i < doc.childCount; i++) {
    const child = doc.child(i);
    if (isBoundary(child)) break;
    to += child.nodeSize;
  }
  return { from, to };
}

/** The scene heading at or above `pos`, or null in the lines before the first one. */
export function headingAbove(doc: PMNode, pos: number): number | null {
  const index = doc.resolve(Math.max(0, Math.min(pos, doc.content.size))).index(0);
  let offset = 0;
  let found: number | null = null;
  for (let i = 0; i <= Math.min(index, doc.childCount - 1); i++) {
    const child = doc.child(i);
    if (child.type.name === 'sceneHeading') found = offset;
    else if (child.type.name === 'newAct') found = null;
    offset += child.nodeSize;
  }
  return found;
}

function toggleWidget(folded: boolean) {
  return (view: EditorView, getPos: () => number | undefined) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `sp-fold-toggle${folded ? ' is-folded' : ''}`;
    button.contentEditable = 'false';
    const label = folded ? t('editor:sceneFolding.expand') : t('editor:sceneFolding.collapse');
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-expanded', String(!folded));
    button.addEventListener('mousedown', (e) => e.preventDefault());
    button.addEventListener('click', (e) => {
      e.preventDefault();
      const pos = getPos();
      if (pos !== undefined) view.dispatch(view.state.tr.setMeta(sceneFoldingPluginKey, { toggle: pos - 1 }));
    });
    return button;
  };
}

function buildDecorations(doc: PMNode, folded: number[]): DecorationSet {
  const foldedSet = new Set(folded);
  const decos: Decoration[] = [];
  for (const pos of sceneHeadingPositions(doc)) {
    const isFolded = foldedSet.has(pos);
    decos.push(Decoration.widget(pos + 1, toggleWidget(isFolded), {
      side: -1,
      ignoreSelection: true,
      key: isFolded ? 'fold-closed' : 'fold-open',
      stopEvent: () => true,
    }));
    if (!isFolded) continue;
    const heading = doc.nodeAt(pos)!;
    decos.push(Decoration.node(pos, pos + heading.nodeSize, { class: 'sp-scene-folded' }));
    const { from, to } = foldedRange(doc, pos);
    doc.nodesBetween(from, to, (node, p) => {
      decos.push(Decoration.node(p, p + node.nodeSize, { class: 'sp-folded-away' }));
      return false;
    });
  }
  return DecorationSet.create(doc, decos);
}

function nextFolded(tr: Transaction, prev: number[], state: EditorState): number[] {
  const { doc } = state;
  let folded = prev;
  if (tr.docChanged) {
    folded = [];
    for (const pos of prev) {
      const mapped = tr.mapping.mapResult(pos, 1);
      if (!mapped.deleted && doc.nodeAt(mapped.pos)?.type.name === 'sceneHeading') folded.push(mapped.pos);
    }
  }
  const meta = tr.getMeta(sceneFoldingPluginKey) as FoldMeta | undefined;
  if (meta && 'all' in meta) folded = meta.all ? sceneHeadingPositions(doc) : [];
  else if (meta && doc.nodeAt(meta.toggle)?.type.name === 'sceneHeading') {
    folded = folded.includes(meta.toggle)
      ? folded.filter((p) => p !== meta.toggle)
      : [...folded, meta.toggle].sort((a, b) => a - b);
  }
  if (folded.length && (tr.selectionSet || tr.docChanged)) {
    const { from, to } = state.selection;
    folded = folded.filter((pos) => {
      const range = foldedRange(doc, pos);
      return to < range.from || from >= range.to || range.from === range.to;
    });
  }
  return folded.length === prev.length && folded.every((p, i) => p === prev[i]) ? prev : folded;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    sceneFolding: {
      /** Folds or opens the scene the caret is in. */
      toggleSceneFold: () => ReturnType;
      /** Folds every scene (true) or opens them all (false). */
      foldAllScenes: (fold: boolean) => ReturnType;
    };
  }
}

/** Whether any scene is folded in `state`. */
export function anyScenesFolded(state: EditorState): boolean {
  return (sceneFoldingPluginKey.getState(state)?.folded.length ?? 0) > 0;
}

const isFoldedAt = (state: EditorState, pos: number) =>
  sceneFoldingPluginKey.getState(state)?.folded.includes(pos) ?? false;

/** Moves the caret to the end of the heading at `pos`, out of the text about to be hidden. */
function parkCaret(tr: Transaction, pos: number): void {
  const end = pos + tr.doc.nodeAt(pos)!.nodeSize - 1;
  if (tr.selection.from > end) tr.setSelection(TextSelection.create(tr.doc, end));
}

export const SceneFolding = Extension.create<SceneFoldingOptions>({
  name: 'sceneFolding',

  addOptions() {
    return { onFoldedChange: () => {} };
  },

  addCommands() {
    return {
      toggleSceneFold: () => ({ state, tr, dispatch }) => {
        const pos = headingAbove(state.doc, state.selection.from);
        if (pos === null) return false;
        if (!isFoldedAt(state, pos)) parkCaret(tr, pos);
        dispatch?.(tr.setMeta(sceneFoldingPluginKey, { toggle: pos }));
        return true;
      },
      foldAllScenes: (fold) => ({ state, tr, dispatch }) => {
        const pos = headingAbove(state.doc, state.selection.from);
        if (fold && pos !== null) parkCaret(tr, pos);
        dispatch?.(tr.setMeta(sceneFoldingPluginKey, { all: fold }));
        return true;
      },
    };
  },

  addProseMirrorPlugins() {
    const { onFoldedChange } = this.options;
    return [
      new Plugin<FoldState>({
        key: sceneFoldingPluginKey,
        state: {
          init: (_, state) => ({ folded: [], decorations: buildDecorations(state.doc, []) }),
          apply: (tr, old, _oldState, newState) => {
            const folded = nextFolded(tr, old.folded, newState);
            if (folded === old.folded && !tr.docChanged) return old;
            return { folded, decorations: buildDecorations(newState.doc, folded) };
          },
        },
        props: {
          decorations: (state) => sceneFoldingPluginKey.getState(state)?.decorations,
        },
        view: () => {
          let wasFolded = false;
          return {
            update: (view) => {
              const nowFolded = anyScenesFolded(view.state);
              if (nowFolded !== wasFolded) {
                wasFolded = nowFolded;
                onFoldedChange(nowFolded);
              }
            },
            destroy: () => { if (wasFolded) onFoldedChange(false); },
          };
        },
      }),
    ];
  },
});
