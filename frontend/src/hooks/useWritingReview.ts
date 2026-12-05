import { useCallback, useEffect, useMemo } from 'react';
import type { Editor, EditorEvents } from '@tiptap/react';
import type { Node } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { isLocalEdit, replacesWholeDoc } from '../editor/suggestions';
import { canRequestReview, recordSavedWriting } from '../services/storeReview';

/** Whether a transaction changed what the script says, not only how it is laid out. */
export function changedText({ before, doc }: Transaction): boolean {
  const start = before.content.findDiffStart(doc.content);
  const end = before.content.findDiffEnd(doc.content);
  if (start === null || !end) return false;
  // Common prefixes and suffixes can overlap when adjacent text repeats.
  const overlap = Math.max(0, start - Math.min(end.a, end.b));
  return before.textBetween(start, end.a + overlap) !== doc.textBetween(start, end.b + overlap);
}

interface PendingEdits {
  before: Node;
  editedAt: number;
}

/**
 * Follows the writer's unsaved text edits for one editor. Free of React so it can be tested:
 * `onTransaction` is fed every transaction, `capture` is called just before a save.
 */
export function createWritingTracker(getDoc: () => Node | null, record: (editedAt: number) => void = recordSavedWriting) {
  let pending: PendingEdits | null = null;
  return {
    onTransaction(tr: Transaction): void {
      if (isLocalEdit(tr) && changedText(tr)) {
        pending = { before: pending?.before ?? tr.before, editedAt: Date.now() };
      } else if (tr.docChanged && tr.getMeta('preventUpdate') !== undefined && replacesWholeDoc(tr)) {
        // Loading another screenplay retires edits still pending on this one.
        pending = null;
      }
    },
    /** Returns a callback to run once the save succeeds, or undefined when there is nothing to credit. */
    capture(): (() => void) | undefined {
      const edits = pending;
      const doc = getDoc();
      if (!edits || !doc || doc.textContent === edits.before.textContent) return undefined;
      return () => {
        if (pending === edits) pending = null;
        record(edits.editedAt);
      };
    },
    reset(): void {
      pending = null;
    },
  };
}

/** Capture the edits a save is about to write. Commit the milestone on success. */
export function useWritingReview(editor: Editor | null, enabled: boolean): () => (() => void) | undefined {
  const tracker = useMemo(
    () => createWritingTracker(() => (editor && !editor.isDestroyed ? editor.state.doc : null)),
    [editor],
  );

  useEffect(() => {
    if (!editor || !enabled || !canRequestReview()) return;
    const onTransaction = ({ transaction }: EditorEvents['transaction']) => tracker.onTransaction(transaction);
    editor.on('transaction', onTransaction);
    return () => {
      editor.off('transaction', onTransaction);
      tracker.reset();
    };
  }, [editor, enabled, tracker]);

  return useCallback(() => tracker.capture(), [tracker]);
}
