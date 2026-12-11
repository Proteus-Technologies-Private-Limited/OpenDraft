import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { smartPunctuation } from '../smartPunctuation';
import { useSettingsStore } from '../../stores/settingsStore';

/**
 * Curly quotes and em dashes while typing, when Settings → Editing → Smart
 * punctuation is on. The change goes through the view's dispatch like any
 * typing, so Suggest mode and Revision Mode mark it as they would the
 * character typed, and Undo takes it back to that character's place.
 *
 * Not in cues or scene headings: those are names the app matches against each
 * other (O'CONNOR in the cast list, the Location Database), and a curly
 * apostrophe would make a second character or place of the same name.
 */
const NAMES = new Set(['character', 'sceneHeading']);

export const SmartPunctuation = Extension.create({
  name: 'smartPunctuation',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: new PluginKey('smartPunctuation'),
      props: {
        handleTextInput(view, from, to, text) {
          if (!useSettingsStore.getState().smartPunctuation || text.length !== 1 || view.composing) return false;
          const $from = view.state.doc.resolve(from);
          if (!$from.parent.isTextblock || $from.parent.type.spec.code || NAMES.has($from.parent.type.name)) return false;
          // A line break (Shift+Enter) reads as one, so a quote after it opens.
          const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\n');
          const change = smartPunctuation(before, text);
          if (!change) return false;
          view.dispatch(view.state.tr.insertText(change.text, from - change.replace, to).scrollIntoView());
          return true;
        },
      },
    })];
  },
});
