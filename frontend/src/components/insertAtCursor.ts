/**
 * Text put into the script at the cursor from a dialog (Character Name
 * Ideas), as a macro is. Where the script is read-only (History mode, a
 * view-only collaborator) or the cursor is in no script line, the writer is
 * told so instead.
 */
import type { Editor } from '@tiptap/react';
import { insertTextTransaction } from '../utils/macros';
import { showToast } from './Toast';
import { t } from '../i18n';
import { refusedByWordsLock } from '../utils/wordsLock';

export function insertAtCursor(editor: Editor | null, text: string): boolean {
  if (!editor || editor.isDestroyed) return false;
  if (!editor.isEditable) {
    showToast(t('tools:insertText.readOnly'), 'info');
    return false;
  }
  if (refusedByWordsLock()) return false;
  const tr = insertTextTransaction(editor.state, text);
  if (!tr) {
    showToast(t('tools:insertText.noLine'), 'info');
    return false;
  }
  editor.view.dispatch(tr);
  return true;
}
