import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { backspaceInPair, clearUntouchedPair, parenthesisInput } from '../autoParentheses';

/**
 * The typing side of the parentheses Tab writes into a direction line
 * (editor/autoParentheses): "(" and ")" over the pair, Backspace inside it, and
 * the pair emptied when Tab or Enter leaves it untouched. Writing the pair is
 * the Tab handler's (ScreenplayEditor), which knows where Tab leads.
 *
 * Ahead of the Enter and Tab handlers (priority 1000), which then go on from
 * the emptied line as they always did.
 */
export const AutoParentheses = Extension.create({
  name: 'autoParentheses',
  priority: 1001,

  addKeyboardShortcuts() {
    // Empty the untouched pair, then let Tab or Enter do what it does on a blank line.
    const leave = () => {
      const { view, state } = this.editor;
      clearUntouchedPair(state, view.dispatch);
      return false;
    };
    return {
      Tab: leave,
      Enter: leave,
      Backspace: () => backspaceInPair(this.editor.state, this.editor.view.dispatch),
    };
  },

  addProseMirrorPlugins() {
    return [new Plugin({
      key: new PluginKey('autoParentheses'),
      props: {
        handleTextInput(view, from, to, text) {
          if (view.composing) return false;
          const tr = parenthesisInput(view.state, from, to, text);
          if (!tr) return false;
          if (tr.docChanged || tr.selectionSet) view.dispatch(tr.scrollIntoView());
          return true;
        },
      },
    })];
  },
});
