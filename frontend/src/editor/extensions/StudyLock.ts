/**
 * Keeps a script's words as they are while it is studied (utils/scriptStudy).
 *
 * The editor stays editable, so everything a reader adds still works: notes,
 * tags, highlights and what is kept on a scene heading. An edit that would
 * change a word, or which element a line is, is refused.
 */
import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, type Transaction } from '@tiptap/pm/state';
import { replacesWholeDoc } from '../suggestions';

export interface StudyLockOptions {
  isLocked: () => boolean;
  /** An edit was refused. */
  onBlocked: () => void;
}

/** Whether two versions of the script read the same: the same elements with the same words. */
export function sameWords(a: PMNode, b: PMNode): boolean {
  if (a === b) return true;
  if (a.type !== b.type || a.childCount === 0 !== (b.childCount === 0)) return false;
  if (a.isTextblock) return a.content.size === b.content.size && a.textContent === b.textContent;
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

export const StudyLock = Extension.create<StudyLockOptions>({
  name: 'studyLock',

  addOptions() {
    return { isLocked: () => false, onBlocked: () => {} };
  },

  addProseMirrorPlugins() {
    const { isLocked, onBlocked } = this.options;
    return [new Plugin({
      filterTransaction(tr) {
        if (!isLocked() || !breaksStudyLock(tr)) return true;
        onBlocked();
        return false;
      },
    })];
  },
});
