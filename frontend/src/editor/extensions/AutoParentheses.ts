import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { backspaceInPair, clearUntouchedPair, parenthesisInput, stepPastClosing } from '../autoParentheses';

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
    // Empty the untouched pair, or step past the closing ")", then let Tab or
    // Enter do what it does: both split the line at the cursor.
    const leave = () => {
      const { view, state } = this.editor;
      if (!clearUntouchedPair(state, view.dispatch)) stepPastClosing(state, view.dispatch);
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
