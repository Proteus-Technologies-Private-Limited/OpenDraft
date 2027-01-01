import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { PARENTHETICAL } from '../autoParentheses';
import { getOS } from '../../services/platform';

/**
 * What an iPhone or iPad keyboard gets wrong in a direction line.
 *
 * It opens every line with a capital, and a direction is written in lower
 * case: PIERRE (on his phone). The `autocapitalize` attribute cannot say so:
 * iOS reads it when the editor takes focus and not again as the cursor moves
 * between lines. So the capital comes off once the cursor leaves the word, and
 * not before: iOS drops its corrections and suggestions for a word that is no
 * longer the one it typed. Capitals the writer means are kept:
 *
 * - typed with a real Shift or Caps Lock key;
 * - typed again after losing one, as with any autocorrection;
 * - in a word that has more of them, and in initials: (SHOUTING), (V.O.).
 *
 * The on-screen keyboard also turns Shift on by itself for that capital, and
 * its Tab key then arrives as Shift+Tab, which no script line answers to:
 * nothing was inserted and the cursor left the script.
 */

/** Whether what is typed at `pos` would be the first word of a direction. */
export function opensDirection(state: EditorState, pos: number): boolean {
  const $pos = state.doc.resolve(pos);
  const { parent } = $pos;
  const before = parent.textBetween(0, $pos.parentOffset, undefined, '\n');
  if (parent.type.name === PARENTHETICAL) return /^\s*\(?$/.test(before);
  // A direction typed at the start of a speech: "(beat) Fine."
  return parent.type.name === 'dialogue' && /^\s*\($/.test(before);
}

/**
 * The small letter for the word `text` opens with, or null when its capital
 * should stay, or it has none. "I" and "I'm" are capitals anywhere.
 */
export function smallFirstLetter(text: string, lang?: string | null): string | null {
  const word = wordAt(text);
  const [first = ''] = word;
  const rest = word.slice(first.length);
  if (first === first.toLowerCase() || rest !== rest.toLowerCase()) return null;
  if (/^I(['’]|$)/.test(word) || (!rest && text[first.length] === '.')) return null;
  try {
    return first.toLocaleLowerCase(lang || undefined);
  } catch {
    // A language tag the browser does not know.
    return first.toLowerCase();
  }
}

/** The word at the start of `text`. */
const wordAt = (text: string) => /^[\p{L}\p{M}'’]*/u.exec(text)![0];

/** In a two-column table Shift+Tab is the way back a cell. */
function inAvTable(state: EditorState): boolean {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.name === 'avBlock') return true;
  }
  return false;
}

/** The plugin itself, for iOS only (exported for its test). */
export function parentheticalKeyboardPlugin(): Plugin {
  // A real Shift key reports itself; the on-screen one never does.
  let shiftHeld = false;
  let capsLock = false;
  // Where the word being typed begins, when the keyboard gave it its capital.
  let opened: number | null = null;
  // Where a capital was last taken off: one typed there again is meant.
  let settled: number | null = null;

  return new Plugin({
    key: new PluginKey('parentheticalKeyboard'),
    props: {
      handleDOMEvents: {
        keydown: (_view, event) => {
          if (event.key === 'Shift') shiftHeld = true;
          capsLock = event.getModifierState?.('CapsLock') ?? false;
          return false;
        },
        keyup: (_view, event) => { if (event.key === 'Shift') shiftHeld = false; return false; },
        blur: () => { shiftHeld = false; return false; },
      },

      handleKeyDown(view, event) {
        if (event.key !== 'Tab' || !event.shiftKey || shiftHeld) return false;
        if (event.altKey || event.ctrlKey || event.metaKey || inAvTable(view.state)) return false;
        // The Tab the writer pressed, for the handlers that know where it leads.
        const tab = new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', bubbles: true, cancelable: true });
        return !!view.someProp('handleKeyDown', (handle) => handle(view, tab) || undefined);
      },

      handleTextInput(view, from, to, text) {
        // Only watched here: the letter goes in as typed.
        if (from !== to || !/^\p{Lu}/u.test(text) || !opensDirection(view.state, from)) return false;
        opened = shiftHeld || capsLock || settled === from ? null : from;
        settled = null;
        return false;
      },
    },

    appendTransaction(trs, _oldState, state) {
      if (opened === null) return null;
      for (const tr of trs) opened = tr.mapping.map(opened, -1);
      const at: number = opened;
      const $at = state.doc.resolve(Math.min(at, state.doc.content.size));
      const { parent } = $at;
      const text = parent.isTextblock ? parent.textBetween($at.parentOffset, parent.content.size, undefined, '\n') : '';
      const { head } = state.selection;
      if (text && head >= at && head <= at + wordAt(text).length) return null;
      opened = null;
      const small = text ? smallFirstLetter(text, parent.attrs.lang) : null;
      const letter = $at.nodeAfter;
      if (small === null || !letter?.isText) return null;
      settled = at;
      // With the marks it has: in Suggest Changes it stays part of the suggestion.
      return state.tr.replaceWith(at, at + 1, state.schema.text(small, letter.marks)).setStoredMarks(state.storedMarks);
    },
  });
}

export const ParentheticalKeyboard = Extension.create({
  name: 'parentheticalKeyboard',
  // Ahead of every Tab handler: they get the Tab the writer pressed.
  priority: 1002,

  addProseMirrorPlugins() {
    return getOS() === 'ios' ? [parentheticalKeyboardPlugin()] : [];
  },
});
