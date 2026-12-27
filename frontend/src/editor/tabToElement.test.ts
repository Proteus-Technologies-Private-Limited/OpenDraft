/**
 * Tab on a blank line changes that line's type, rather than leaving it empty
 * and starting another below it (#633).
 */
import { describe, it, expect } from 'vitest';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import type { JSONContent } from '@tiptap/react';
import { testSchema, doc, block } from '../test/screenplaySchema';
import { clearUntouchedPair } from './autoParentheses';
import { showsInlineNumber } from './numberedHeadingEnter';
import { retypeBlankLine } from './tabToElement';
import { COMIC_TEMPLATE, COMIC_PANEL } from '../stores/templates/comicTemplate';

/** A state with the cursor at the end of the top-level block at `index`. */
function stateAt(json: JSONContent, index: number): EditorState {
  const state = EditorState.create({ doc: testSchema.nodeFromJSON(json), schema: testSchema });
  let pos = 0;
  for (let i = 0; i <= index; i++) pos += state.doc.child(i).nodeSize;
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos - 1)));
}

/** Tab on a blank line; null when the line is left to the split. */
function tab(state: EditorState, type: string, attrs?: Record<string, unknown>): EditorState | null {
  let out: Transaction | null = null;
  if (!retypeBlankLine(state, (tr) => { out = tr; }, type, attrs)) {
    expect(out).toBeNull();
    return null;
  }
  return state.apply(out!);
}

const lines = (s: EditorState) => {
  const all: string[] = [];
  s.doc.forEach((n) => all.push(`${n.type.name}:${n.textContent}`));
  return all;
};

describe('Tab on a blank line', () => {
  it('changes the line in place, with the cursor on it', () => {
    const next = tab(stateAt(doc(block('action', 'She waits.'), { type: 'action' }), 1), 'character')!;
    expect(lines(next)).toEqual(['action:She waits.', 'character:']);
    expect(next.selection.$from.parent.type.name).toBe('character');
  });

  it('leaves no line behind however many times it is pressed', () => {
    let s = tab(stateAt(doc(block('character', 'ANA'), { type: 'dialogue' }), 1), 'parenthetical')!;
    expect(lines(s)).toEqual(['character:ANA', 'parenthetical:()']);
    expect(s.selection.$from.parentOffset).toBe(1);
    // Tab leaves the untouched "()" by emptying it first (extensions/AutoParentheses).
    clearUntouchedPair(s, (tr) => { s = s.apply(tr); });
    expect(lines(tab(s, 'dialogue')!)).toEqual(['character:ANA', 'dialogue:']);
  });

  it('counts a line of spaces as blank and drops the spaces', () => {
    expect(lines(tab(stateAt(doc(block('action', '   ')), 0), 'character')!)).toEqual(['character:']);
  });

  it('changes to and from a custom element', () => {
    const custom = tab(stateAt(doc({ type: 'action' }), 0), 'customElement', { customTypeId: 'sfx', customLabel: 'SFX' })!;
    expect(custom.doc.child(0).attrs).toMatchObject({ customTypeId: 'sfx', customLabel: 'SFX' });
    expect(lines(tab(custom, 'character')!)).toEqual(['character:']);
  });

  it('keeps a forced page break on the line', () => {
    const s = stateAt(doc(block('action', 'a'), { type: 'action', attrs: { startsNewPage: true } }), 1);
    expect(tab(s, 'character')!.doc.child(1).attrs.startsNewPage).toBe(true);
  });

  it('leaves a line with text, or a selection, to the split', () => {
    const s = stateAt(doc(block('action', 'She waits.'), { type: 'action' }), 0);
    expect(tab(s, 'character')).toBeNull();
    const selected = s.apply(s.tr.setSelection(TextSelection.create(s.doc, 1, s.doc.content.size - 1)));
    expect(tab(selected, 'character')).toBeNull();
  });
});

describe('showsInlineNumber', () => {
  const panel = testSchema.nodes.customElement.create({ customTypeId: COMIC_PANEL, customLabel: 'Panel' });

  it('is true for an empty PANEL 3, only while numbers are shown', () => {
    expect(showsInlineNumber(panel, COMIC_TEMPLATE.rules, true)).toBe(true);
    expect(showsInlineNumber(panel, COMIC_TEMPLATE.rules, false)).toBe(false);
    expect(showsInlineNumber(testSchema.nodes.action.create(), COMIC_TEMPLATE.rules, true)).toBe(false);
  });
});
