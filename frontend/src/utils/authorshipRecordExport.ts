/** Gathers the open script's authorship record (utils/authorshipRecord) and saves it as a PDF. */
import type { Editor } from '@tiptap/react';
import { api } from '../services/api';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { useWritingGoalsStore } from '../stores/writingGoalsStore';
import { authorsIn } from '../editor/authorship';
import { authorshipRecord, type CheckIn } from './authorshipRecord';
import { saveTablesPdf } from './reportExport';
import { countWords } from './writingGoals';
import { t } from '../i18n';
import { showToast } from '../components/Toast';

/** False when the writer cancelled the save. */
export async function exportAuthorshipRecord(editor: Editor, now = new Date()): Promise<boolean> {
  const { currentProject, currentScriptId } = useProjectStore.getState();
  const { documentTitle, pageCount } = useEditorStore.getState();
  const scriptKey = currentScriptId || 'unsaved';
  let checkIns: CheckIn[] = [];
  if (currentProject && currentScriptId) {
    // A project that was never checked in, or a server that cannot list versions, simply has none to show.
    try { checkIns = await api.getVersions(currentProject.id, currentScriptId); } catch { checkIns = []; }
  }
  const doc = editor.state.doc;
  const text = doc.textBetween(0, doc.content.size, '\n', '\n');
  const tables = authorshipRecord({
    scriptTitle: documentTitle,
    text,
    words: countWords(text),
    pages: pageCount,
    sessions: useWritingGoalsStore.getState().sessions.filter((s) => s.script === scriptKey),
    checkIns,
    authors: authorsIn(doc),
    generatedAt: now,
  });
  return saveTablesPdf(tables, t('tools:authorship.title'), documentTitle);
}

/** The menu's and Script Statistics' action: save the record, and say so if it could not be made. */
export async function saveAuthorshipRecord(editor: Editor): Promise<void> {
  try {
    if (await exportAuthorshipRecord(editor)) showToast(t('tools:authorship.saved'), 'success');
  } catch (err) {
    showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
  }
}
