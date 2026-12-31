/**
 * Keeps a script's words as they are while it is studied (utils/wordsLock).
 *
 * The editor stays editable, so everything a reader adds still works: notes,
 * tags, highlights and what is kept on a scene heading. An edit that would
 * change a word, or which element a line is, or suggest such a change, is
 * refused.
 */
import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, type Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { yUndoPluginKey } from 'y-prosemirror';
import type * as Y from 'yjs';
import { replacesWholeDoc, SUGGEST_DELETE, SUGGEST_INSERT, SUGGESTION_BLOCK_ATTRS } from '../suggestions';

export interface StudyLockOptions {
  isLocked: () => boolean;
  /** An edit was refused. */
  onBlocked: () => void;
}

/** Which of a line's words are suggested to be added or cut, so suggesting a change counts as making one. */
function suggestedWords(node: PMNode): string {
  const ranges: { key: string; from: number; to: number }[] = [];
  node.forEach((child, from) => {
    const to = from + child.nodeSize;
    for (const { type, attrs } of child.marks) {
      if (type.name !== SUGGEST_INSERT && type.name !== SUGGEST_DELETE) continue;
      const key = `${type.name} ${attrs.id}`;
      // One suggestion, however many pieces a highlight cuts it into.
      const before = ranges.find((r) => r.key === key && r.to === from);
      if (before) before.to = to;
      else ranges.push({ key, from, to });
    }
  });
  return JSON.stringify(ranges);
}

/** Whether two versions of the script read the same: the same elements with the same words, and the same suggested changes to them. */
export function sameWords(a: PMNode, b: PMNode): boolean {
  if (a === b) return true;
  if (a.type !== b.type || (a.childCount === 0) !== (b.childCount === 0)) return false;
  if (SUGGESTION_BLOCK_ATTRS.some((name) => JSON.stringify(a.attrs[name] ?? null) !== JSON.stringify(b.attrs[name] ?? null))) return false;
  if (a.isTextblock) return a.content.size === b.content.size && a.textContent === b.textContent && suggestedWords(a) === suggestedWords(b);
  if (a.childCount !== b.childCount) return false;
  for (let i = 0; i < a.childCount; i++) if (!sameWords(a.child(i), b.child(i))) return false;
  return true;
}

/** Whether a locked script refuses a transaction. */
export function breaksStudyLock(tr: Transaction): boolean {
  if (!tr.docChanged) return false;
  // A collaborator's edit, already made for everyone: refusing it here would leave this copy behind.
  if (tr.getMeta('y-sync$')) return false;
  // A script being opened, or an earlier version put back.
  if (tr.getMeta('addToHistory') === false && replacesWholeDoc(tr)) return false;
  if (tr.getMeta('preventUpdate') !== undefined && replacesWholeDoc(tr)) return false;
  return !sameWords(tr.before, tr.doc);
}

/** Undo in a live session arrives as if from a collaborator, so it is refused before it starts. */
export function guardLockedUndo(manager: Pick<Y.UndoManager, 'undo' | 'redo'>, { isLocked, onBlocked }: StudyLockOptions): () => void {
  const { undo, redo } = manager;
  const guarded = (run: typeof undo): typeof undo => () => {
    if (!isLocked()) return run.call(manager);
    onBlocked();
    return null;
  };
  manager.undo = guarded(undo);
  manager.redo = guarded(redo);
  return () => { manager.undo = undo; manager.redo = redo; };
}

export const StudyLock = Extension.create<StudyLockOptions>({
  name: 'studyLock',

  addOptions() {
    return { isLocked: () => false, onBlocked: () => {} };
  },

  addStorage() {
    return { restoreUndo: () => {} };
  },

  onCreate() {
    const undoManager = yUndoPluginKey.getState(this.editor.state)?.undoManager;
    if (undoManager) this.storage.restoreUndo = guardLockedUndo(undoManager, this.options);
  },

  onDestroy() {
    this.storage.restoreUndo?.();
  },

  addProseMirrorPlugins() {
    const { isLocked, onBlocked } = this.options;
    let live: EditorView | null = null;
    return [new Plugin({
      view: (view) => {
        live = view;
        return { destroy: () => { live = null; } };
      },
      filterTransaction(tr, state) {
        if (!isLocked() || !breaksStudyLock(tr)) return true;
        // The app's own housekeeping, or a plugin following up on an edit that was let in: nobody typed it.
        const ownWork = tr.getMeta('addToHistory') === false || (live !== null && live.state !== state);
        // The editor would report a refused edit as made, and mark the script unsaved.
        tr.setMeta('preventUpdate', true);
        if (!ownWork) onBlocked();
        return false;
      },
    })];
  },
});
