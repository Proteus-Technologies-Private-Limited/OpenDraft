import { describe, expect, it } from 'vitest';
import { EditorState } from '@tiptap/pm/state';
import { history, undo } from '@tiptap/pm/history';
import type { Editor } from '@tiptap/core';
import { block, doc, testSchema } from '../test/screenplaySchema';
import { loadDraftIntoEditor } from './loadDraft';

/** As much of an editor as loading a draft uses. */
function editorWith(...lines: string[]) {
  let state = EditorState.create({
    schema: testSchema, doc: testSchema.nodeFromJSON(doc(...lines.map((l) => block('action', l)))), plugins: [history()],
  });
  const seen: boolean[] = [];
  const editor = {
    schema: testSchema,
    get state() { return state; },
    view: {
      dispatch: (tr: EditorState['tr']) => {
        if (tr.docChanged) seen.push(tr.getMeta('addToHistory') === false);
        state = state.apply(tr);
      },
    },
  };
  return { editor: editor as unknown as Editor, seen, dispatch: editor.view.dispatch };
}

describe('loadDraftIntoEditor', () => {
  it('replaces the text, and undo cannot bring the other draft back', () => {
    const { editor, seen, dispatch } = editorWith('first draft');
    dispatch(editor.state.tr.insertText('typed ', 1));
    loadDraftIntoEditor(editor, doc(block('action', 'second draft')));
    expect(editor.state.doc.textContent).toBe('second draft');
    // Outside the history, which is also what keeps Revision Mode from marking it.
    expect(seen).toEqual([false, true]);
    expect(undo(editor.state)).toBe(false);
  });

  it('leaves the script alone when the draft cannot be read', () => {
    const { editor } = editorWith('first draft');
    expect(() => loadDraftIntoEditor(editor, { type: 'doc', content: [{ type: 'noSuchElement' }] })).toThrow();
    expect(editor.state.doc.textContent).toBe('first draft');
  });
});
