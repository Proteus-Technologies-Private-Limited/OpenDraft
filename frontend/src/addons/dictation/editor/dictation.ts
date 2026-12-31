import type { Editor } from '@tiptap/core';
import { TextSelection, type EditorState, type SelectionBookmark, type Transaction } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { parseDictation } from '../utils/dictation';
import { refusedByWordsLock } from '../../../utils/wordsLock';

export function dictationTransaction(
  state: EditorState,
  text: string,
  commands: boolean,
  selection = state.selection,
): Transaction | null {
  const action = parseDictation(text, commands);
  if (!action) return null;
  const { $from, $to, from, to } = selection;
  const types = [
    'action',
    'dialogue',
    'character',
    'sceneHeading',
    'parenthetical',
    'transition',
    'general',
    'shot',
  ];
  if (!$from.sameParent($to) || !types.includes($from.parent.type.name)) return null;
  for (let depth = 1; depth <= $from.depth; depth++) {
    const name = $from.node(depth).type.name;
    if (name === 'titlePage' || name.startsWith('av')) return null;
  }
  const tr = closeHistory(state.tr);
  if (action.kind === 'text') {
    const before = $from.parent.textBetween(0, $from.parentOffset);
    const after = $to.parent.textBetween($to.parentOffset, $to.parent.content.size);
    const prefix = before && !/\s$/.test(before) && !/^[,.;:!?)]/.test(action.text) ? ' ' : '';
    const suffix = after && !/^[\s,.;:!?)]/.test(after) && !/\s$/.test(action.text) ? ' ' : '';
    return tr.insertText(prefix + action.text + suffix, from, to).scrollIntoView();
  }
  const container = $from.node($from.depth - 1);
  const paragraphType = container.type.name === 'dualDialogueColumn' ? 'dialogue' : 'action';
  const type = state.schema.nodes[action.kind === 'paragraph' ? paragraphType : action.type];
  const index = $from.index($from.depth - 1);
  if (!type || !container.canReplaceWith(index, index + 1, type)) return null;
  // Commands never convert or delete existing words, even with a selection.
  tr.setSelection(selection);
  if ($from.parent.content.size || action.kind === 'paragraph') {
    const end = $from.end();
    tr.setSelection(TextSelection.create(tr.doc, end));
    tr.split(end);
  }
  tr.setNodeMarkup(tr.selection.$from.before(), type, type.create().attrs);
  if (action.kind === 'element' && action.text) tr.insertText(action.text);
  return tr.scrollIntoView();
}

/**
 * `place` is where a phrase spoken earlier belongs; without it, the words go in
 * at the cursor and the editor takes the focus back from the dictation panel.
 */
export function insertDictation(editor: Editor, text: string, commands: boolean, place?: SelectionBookmark): boolean {
  if (!editor.isEditable || editor.isDestroyed) return false;
  const tr = dictationTransaction(editor.state, text, commands, place?.resolve(editor.state.doc));
  if (!tr || refusedByWordsLock()) return false;
  editor.view.dispatch(tr);
  if (!place) editor.commands.focus();
  return true;
}
