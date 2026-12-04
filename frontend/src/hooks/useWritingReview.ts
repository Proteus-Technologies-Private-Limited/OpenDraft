import { useCallback, useEffect, useRef } from 'react';
import type { Editor, EditorEvents } from '@tiptap/react';
import type { Node } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { isLocalEdit } from '../editor/suggestions';
import { canRequestReview, recordSavedWriting } from '../services/storeReview';

function changedText({ before, doc }: Transaction): boolean {
  const start = before.content.findDiffStart(doc.content);
  const end = before.content.findDiffEnd(doc.content);
  if (start === null || !end) return false;
  // Common prefixes and suffixes can overlap when adjacent text repeats.
  const overlap = Math.max(0, start - Math.min(end.a, end.b));
  return before.textBetween(start, end.a + overlap) !== doc.textBetween(start, end.b + overlap);
}

/** Capture the edits a save is about to write. Commit the milestone on success. */
export function useWritingReview(editor: Editor | null, enabled: boolean): () => (() => void) | undefined {
  const pending = useRef<{ before: Node; editedAt: number } | null>(null);

  useEffect(() => {
    if (!editor || !enabled || !canRequestReview()) return;
    const onTransaction = ({ transaction }: EditorEvents['transaction']) => {
      if (isLocalEdit(transaction) && changedText(transaction)) {
        pending.current = { before: pending.current?.before ?? transaction.before, editedAt: Date.now() };
      } else if (transaction.docChanged && transaction.getMeta('preventUpdate') !== undefined) {
        // Loading another screenplay retires edits still pending on this one.
        pending.current = null;
      }
    };
    editor.on('transaction', onTransaction);
    return () => {
      editor.off('transaction', onTransaction);
      pending.current = null;
    };
  }, [editor, enabled]);

  return useCallback(() => {
    const edits = pending.current;
    if (!editor || !edits || editor.state.doc.textContent === edits.before.textContent) return;
    return () => {
      if (pending.current === edits) pending.current = null;
      recordSavedWriting(edits.editedAt);
    };
  }, [editor]);
}
