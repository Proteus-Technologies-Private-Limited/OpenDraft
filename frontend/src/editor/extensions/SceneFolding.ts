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
import { ReplaceStep } from '@tiptap/pm/transform';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { t } from '../../i18n';

export interface SceneFoldingOptions {
  /** Called whenever the script goes from no folded scenes to some, or back. */
  onFoldedChange: (anyFolded: boolean) => void;
  /** Called whenever a scene folds or opens, for anything measured from the screen. */
  onFoldsChange: () => void;
}

interface FoldState {
  /** Positions of the folded scene headings, ascending. */
  folded: number[];
  /** Positions of every scene heading, ascending, as the decorations were built for. */
  heads: number[];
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

/**
 * The folded headings found again after `oldDoc` was replaced as a whole, as
 * y-prosemirror applies every remote change and collaborative undo: mapping
 * marks every heading deleted. Each is looked for by its text near the same
 * place among the headings, then by its place alone.
 */
export function refindFolded(oldDoc: PMNode, doc: PMNode, folded: number[]): number[] {
  const oldHeads = sceneHeadingPositions(oldDoc);
  const newHeads = sceneHeadingPositions(doc);
  const out = new Set<number>();
  for (const pos of folded) {
    const index = oldHeads.indexOf(pos);
    if (index < 0) continue;
    const text = oldDoc.nodeAt(pos)!.textContent;
    let best = -1;
    newHeads.forEach((p, i) => {
      if (doc.nodeAt(p)!.textContent !== text) return;
      if (best < 0 || Math.abs(i - index) < Math.abs(best - index)) best = i;
    });
    if (best < 0 && newHeads.length === oldHeads.length) best = index;
    if (best >= 0) out.add(newHeads[best]);
  }
  return [...out].sort((a, b) => a - b);
}

/**
 * Whether the old decorations still describe the document after `tr`: the
 * same headings and folds, just moved, and no edit inside a folded range
 * (a collaborator's new line there would miss its hidden class).
 */
function canMap(tr: Transaction, old: FoldState, folded: number[], heads: number[]): boolean {
  if (!tr.docChanged) return false;
  if (heads.length !== old.heads.length || folded.length !== old.folded.length) return false;
  if (heads.some((p, i) => tr.mapping.map(old.heads[i], 1) !== p)) return false;
  if (folded.some((p, i) => tr.mapping.map(old.folded[i], 1) !== p)) return false;
  const ranges = old.folded.map((pos) => foldedRange(tr.before, pos));
  let touched = false;
  for (const map of tr.mapping.maps) {
    map.forEach((from, to) => {
      if (ranges.some((r) => from <= r.to && to >= r.from - 1)) touched = true;
    });
  }
  return !touched;
}

const replacesWholeDoc = (tr: Transaction) =>
  tr.steps.some((step) => step instanceof ReplaceStep && step.from === 0 && step.to >= tr.docs[tr.steps.indexOf(step)].content.size);

function nextFolded(tr: Transaction, prev: number[], state: EditorState): number[] {
  const { doc } = state;
  let folded = prev;
  if (tr.docChanged) {
    folded = [];
    for (const pos of prev) {
      const mapped = tr.mapping.mapResult(pos, 1);
      if (!mapped.deleted && doc.nodeAt(mapped.pos)?.type.name === 'sceneHeading') folded.push(mapped.pos);
    }
    if (folded.length < prev.length && replacesWholeDoc(tr)) folded = refindFolded(tr.before, doc, prev);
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
    return { onFoldedChange: () => {}, onFoldsChange: () => {} };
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
    const { onFoldedChange, onFoldsChange } = this.options;
    return [
      new Plugin<FoldState>({
        key: sceneFoldingPluginKey,
        state: {
          init: (_, state) => ({ folded: [], heads: sceneHeadingPositions(state.doc), decorations: buildDecorations(state.doc, []) }),
          apply: (tr, old, _oldState, newState) => {
            const folded = nextFolded(tr, old.folded, newState);
            if (folded === old.folded && !tr.docChanged) return old;
            const heads = sceneHeadingPositions(newState.doc);
            // Typing in the script moves the toggles and fold classes but
            // changes neither: map them rather than rebuild every one.
            if (canMap(tr, old, folded, heads)) return { folded, heads, decorations: old.decorations.map(tr.mapping, tr.doc) };
            return { folded, heads, decorations: buildDecorations(newState.doc, folded) };
          },
        },
        props: {
          decorations: (state) => sceneFoldingPluginKey.getState(state)?.decorations,
        },
        // A scene folded by its arrow (a meta-only transaction) would leave a
        // selection inside the hidden text, where Backspace deletes what the
        // writer can't see. Collapse it onto the end of the folded heading.
        appendTransaction: (trs, _old, state) => {
          if (!trs.some((tr) => tr.getMeta(sceneFoldingPluginKey))) return null;
          const folded = sceneFoldingPluginKey.getState(state)?.folded ?? [];
          const { from, to } = state.selection;
          for (const pos of folded) {
            const range = foldedRange(state.doc, pos);
            if (range.from === range.to || to < range.from || from >= range.to) continue;
            const end = pos + state.doc.nodeAt(pos)!.nodeSize - 1;
            return state.tr.setSelection(TextSelection.create(state.doc, end)).setMeta('addToHistory', false);
          }
          return null;
        },
        view: () => {
          let wasFolded = false;
          let lastFolds: number[] | undefined;
          return {
            update: (view) => {
              const folds = sceneFoldingPluginKey.getState(view.state)?.folded;
              if (folds !== lastFolds) {
                lastFolds = folds;
                onFoldsChange();
              }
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
