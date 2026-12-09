import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { smartPunctuation } from '../smartPunctuation';
import { useSettingsStore } from '../../stores/settingsStore';

/**
 * Curly quotes and em dashes while typing, when Settings → Editing → Smart
 * punctuation is on. The change goes through the view's dispatch like any
 * typing, so Suggest mode and Revision Mode mark it as they would the
 * character typed, and Undo takes it back to that character's place.
 */
export const SmartPunctuation = Extension.create({
  name: 'smartPunctuation',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: new PluginKey('smartPunctuation'),
      props: {
        handleTextInput(view, from, to, text) {
          if (!useSettingsStore.getState().smartPunctuation || text.length !== 1) return false;
          const $from = view.state.doc.resolve(from);
          if (!$from.parent.isTextblock || $from.parent.type.spec.code) return false;
          const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼');
          const change = smartPunctuation(before, text);
          if (!change) return false;
          view.dispatch(view.state.tr.insertText(change.text, from - change.replace, to).scrollIntoView());
          return true;
        },
      },
    })];
  },
});
