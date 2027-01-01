/**
 * Directions on an iPhone or iPad: the keyboard's own capital comes off, the
 * writer's stays, and the on-screen Tab (which arrives as Shift+Tab) is a Tab.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { testSchema, doc, block } from '../test/screenplaySchema';
import { parentheticalKeyboardPlugin, smallFirstLetter } from './extensions/ParentheticalKeyboard';

const hadKeyboardEvent = 'KeyboardEvent' in globalThis;
beforeAll(() => {
  if (hadKeyboardEvent) return;
  (globalThis as Record<string, unknown>).KeyboardEvent = class {
    type: string;
    constructor(type: string, init: object) { this.type = type; Object.assign(this, init); }
  };
});
afterAll(() => { if (!hadKeyboardEvent) delete (globalThis as Record<string, unknown>).KeyboardEvent; });

/** One line of `type` holding `text`, the cursor `back` characters from its end. */
function lineOf(type: string, text = '', back = 0) {
  const plugin = parentheticalKeyboardPlugin();
  const json = doc(text ? block(type, text) : block(type));
  let state = EditorState.create({ doc: testSchema.nodeFromJSON(json), schema: testSchema, plugins: [plugin] });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1 + text.length - back)));
  const tabs: { shiftKey?: boolean }[] = [];
  const props = plugin.props as unknown as {
    handleTextInput: (v: EditorView, from: number, to: number, text: string) => boolean;
    handleKeyDown: (v: EditorView, e: object) => boolean;
    handleDOMEvents: Record<string, (v: EditorView, e: object) => boolean>;
  };
  const view = {
    composing: false,
    get state() { return state; },
    dispatch: (tr: Transaction) => { state = state.apply(tr); },
    // What ProseMirror does: this plugin first, then the script's own Tab handler.
    someProp: (_name: string, call: (handler: unknown) => unknown) =>
      call(props.handleKeyDown) || call((_v: EditorView, e: { shiftKey?: boolean }) => { tabs.push(e); return true; }),
  } as unknown as EditorView;
  const api = {
    type(...texts: string[]) {
      for (const t of texts) {
        const { from, to } = state.selection;
        if (!props.handleTextInput(view, from, to, t)) state = state.apply(state.tr.insertText(t, from, to));
      }
      return api;
    },
    backspace() { const { from } = state.selection; state = state.apply(state.tr.delete(from - 1, from)); return api; },
    event(name: string, key: string, caps = false) {
      props.handleDOMEvents[name](view, { key, getModifierState: () => caps }); return api;
    },
    /** The keyboard's own correction, over text already there. */
    correct(from: number, to: number, text: string) {
      if (!props.handleTextInput(view, from, to, text)) state = state.apply(state.tr.insertText(text, from, to));
      return api;
    },
    moveTo(pos: number) { state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos))); return api; },
    bold() { state = state.apply(state.tr.addMark(1, state.doc.content.size - 1, testSchema.marks.bold.create())); return api; },
    line: () => state.selection.$from.parent,
    key: (init: object) => props.handleKeyDown(view, { key: 'Tab', shiftKey: true, ...init }),
    text: () => state.selection.$from.parent.textContent,
    tabs,
  };
  return api;
}

describe('the first letter of a direction', () => {
  it('loses the capital the keyboard gave it once the word is done', () => {
    const line = lineOf('parenthetical', '()', 1).type('O', 'n');
    // Not before: iOS would drop its suggestions for the word.
    expect(line.text()).toBe('(On)');
    expect(line.type(' ', 'h').text()).toBe('(on h)');
  });
  it('and when the cursor leaves it any other way', () => {
    expect(lineOf('parenthetical', '()', 1).type('Q', 'u').moveTo(5).text()).toBe('(qu)');
  });
  it('and when the writer types the bracket, or none', () => {
    expect(lineOf('parenthetical').type('(', 'B', 'e', ')').text()).toBe('(be)');
    expect(lineOf('parenthetical').type('B', 'e', ' ').text()).toBe('be ');
    expect(lineOf('parenthetical').type('(', 'A', ' ').text()).toBe('(a ');
  });
  it('and in a direction that opens a speech', () => {
    expect(lineOf('dialogue').type('(', 'B', 'e', ')').text()).toBe('(be)');
  });
  it('and for a word put in at once, or corrected', () => {
    expect(lineOf('parenthetical', '()', 1).type('Quietly', ' ').text()).toBe('(quietly )');
    expect(lineOf('parenthetical').type('(', 'T', 'e', 'h').correct(2, 5, 'The').type(' ').text()).toBe('(the ');
  });
  it('keeps its styling', () => {
    const line = lineOf('parenthetical', '()', 1).type('O', 'n').bold().type(' ').line();
    expect(line.textContent).toBe('(on )');
    expect(line.childCount).toBe(1);
  });
  it('leaves every other capital alone', () => {
    expect(lineOf('dialogue').type('H', 'i', ' ').text()).toBe('Hi ');
    expect(lineOf('action').type('(', 'H', 'i', ' ').text()).toBe('(Hi ');
    expect(lineOf('parenthetical', '(to )', 1).type('J', 'o', ' ').text()).toBe('(to Jo )');
    expect(lineOf('parenthetical', '(John)', 1).type(' ').text()).toBe('(John )');
  });
});

describe('a capital the writer means', () => {
  it('stays when typed with a real Shift or Caps Lock key', () => {
    expect(lineOf('parenthetical', '()', 1).event('keydown', 'Shift').type('J', 'o', ' ').text()).toBe('(Jo )');
    expect(lineOf('parenthetical', '()', 1).event('keydown', 'J', true).type('J', 'o', ' ').text()).toBe('(Jo )');
    expect(lineOf('parenthetical', '()', 1).event('keydown', 'Shift').event('keyup', 'Shift').type('J', 'o', ' ').text()).toBe('(jo )');
  });
  it('stays when typed again after losing it', () => {
    const line = lineOf('parenthetical', '()', 1).type('J', 'o', ' ');
    expect(line.text()).toBe('(jo )');
    expect(line.moveTo(3).backspace().type('J').moveTo(5).text()).toBe('(Jo )');
  });
  it('stays in capitals and initials', () => {
    expect(lineOf('parenthetical', '()', 1).type('S', 'H', 'O', ' ').text()).toBe('(SHO )');
    expect(lineOf('parenthetical', '()', 1).type('V', '.', 'O', '.').text()).toBe('(V.O.)');
  });
});

describe('smallFirstLetter', () => {
  it('is null for a word that has no capital of its place', () => {
    for (const text of ['on', '(', '4', 'I am', "I'm", 'I’m', 'McKee', "O'Brien", 'USA', 'V.O.', '']) expect(smallFirstLetter(text)).toBeNull();
  });
  it('follows the language of the line, and survives a bad one', () => {
    expect(smallFirstLetter('École')).toBe('é');
    expect(smallFirstLetter('Isırarak', 'tr')).toBe('ı');
    expect(smallFirstLetter('On his phone.', 'not a tag')).toBe('o');
  });
});

describe('the on-screen Tab, which arrives as Shift+Tab', () => {
  it('goes to the handlers as a plain Tab', () => {
    const line = lineOf('dialogue');
    expect(line.key({})).toBe(true);
    expect(line.tabs).toHaveLength(1);
    expect(line.tabs[0].shiftKey).toBeFalsy();
  });
  it('is left alone with a real Shift key or another modifier', () => {
    expect(lineOf('dialogue').event('keydown', 'Shift').key({})).toBe(false);
    expect(lineOf('dialogue').key({ ctrlKey: true })).toBe(false);
    expect(lineOf('dialogue').key({ shiftKey: false })).toBe(false);
  });
});
