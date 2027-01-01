/** Gathers the open script's authorship record (utils/authorshipRecord) and saves it as a PDF. */
import type { Editor } from '@tiptap/react';
import { api } from '../services/api';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { useWritingGoalsStore } from '../stores/writingGoalsStore';
import { authorsIn } from '../editor/authorship';
import { authorshipRecord, type CheckIn } from './authorshipRecord';
import { exportJSON, openTextExportOptions } from './exportDoc';
import { saveTablesPdf } from './reportExport';
import { countWords } from './writingGoals';
import { aiWordsIn, readKdpAiUse } from './kdpAiUse';
import { t } from '../i18n';
import { showToast } from '../components/Toast';

/**
 * False when the writer cancelled the save. Only a script saved in a project
 * has sessions of its own: a document with no script id logs none.
 */
export async function exportAuthorshipRecord(editor: Editor, now = new Date()): Promise<boolean> {
  const { currentProject, currentScriptId } = useProjectStore.getState();
  if (!currentProject || !currentScriptId) throw new NotSavedError();
  const { documentTitle, pageCount } = useEditorStore.getState();
  let checkIns: CheckIn[] | null;
  try {
    checkIns = await api.getVersions(currentProject.id, currentScriptId);
  } catch {
    checkIns = null;
  }
  const doc = editor.state.doc;
  const { exportPlainText } = await import('./textExport');
  const tables = authorshipRecord({
    scriptTitle: documentTitle,
    text: exportPlainText(exportJSON(editor), openTextExportOptions()),
    words: countWords(doc.textBetween(0, doc.content.size, '\n', '\n')),
    pages: pageCount,
    sessions: useWritingGoalsStore.getState().sessions.filter((s) => s.script === currentScriptId),
    checkIns,
    authors: authorsIn(doc),
    aiWords: aiWordsIn(currentScriptId),
    kdpAi: readKdpAiUse(),
    generatedAt: now,
  });
  return saveTablesPdf(tables, t('tools:authorship.title'), documentTitle);
}

class NotSavedError extends Error {}

/** Script Statistics' action: save the record, and say so if it could not be made. */
export async function saveAuthorshipRecord(editor: Editor): Promise<void> {
  try {
    if (await exportAuthorshipRecord(editor)) showToast(t('tools:authorship.saved'), 'success');
  } catch (err) {
    if (err instanceof NotSavedError) {
      showToast(t('menu:toasts.saveToProjectFirst'), 'info');
      return;
    }
    showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
  }
}
