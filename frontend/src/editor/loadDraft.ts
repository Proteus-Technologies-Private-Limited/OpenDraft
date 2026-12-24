import type { Editor, JSONContent } from '@tiptap/core';
import { clearEditorHistory } from './clearHistory';

/**
 * Put another draft of the script in the editor (utils/draftTree).
 *
 * Like opening a script, it is not an edit: Revision Mode marks nothing, and
 * the undo history starts again. An undo across the switch would put one
 * draft's text back under the other's name, and the next switch would save it
 * there.
 *
 * Throws, with the script unchanged, if the draft cannot be shown.
 */
export function loadDraftIntoEditor(editor: Editor, draft: JSONContent): void {
  const blocks = draft.content?.length ? draft.content : [{ type: 'action' }];
  const next = editor.schema.nodeFromJSON({ type: 'doc', content: blocks });
  next.check();
  const { state } = editor;
  editor.view.dispatch(state.tr.replaceWith(0, state.doc.content.size, next.content).setMeta('addToHistory', false));
  if (editor.state.doc.eq(state.doc) && !next.eq(state.doc)) throw new Error('The editor refused the draft');
  clearEditorHistory(editor);
}
