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
import { suggestTransaction } from './suggestions';
import { retypeBlankLine, splitInto } from './tabToElement';
import { COMIC_TEMPLATE, COMIC_PANEL } from '../stores/templates/comicTemplate';

/** A state with the cursor at the end of the top-level block at `index`. */
function stateAt(json: JSONContent, index: number): EditorState {
  const state = EditorState.create({ doc: testSchema.nodeFromJSON(json), schema: testSchema });
  let pos = 0;
  for (let i = 0; i <= index; i++) pos += state.doc.child(i).nodeSize;
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos - 1)));
}

/** Tab on a blank line; null when the line is left to the split. */
function tab(state: EditorState, type: string, attrs?: Record<string, unknown>, suggesting = false): EditorState | null {
  let out: Transaction | null = null;
  if (!retypeBlankLine(state, (tr) => { out = tr; }, type, attrs, suggesting)) {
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

  it('leaves a blank scene heading or section, whose plan no other element can hold', () => {
    const attrs = { synopsis: 'They meet.' };
    expect(tab(stateAt(doc({ type: 'sceneHeading', attrs }), 0), 'action')).toBeNull();
    expect(tab(stateAt(doc({ type: 'section', attrs }), 0), 'action')).toBeNull();
  });

  it('leaves one custom element for another to the split while suggesting, which cannot carry the change', () => {
    const cue = { type: 'customElement', attrs: { customTypeId: 'sfx', customLabel: 'SFX' } };
    const next = { customTypeId: 'atmos', customLabel: 'ATMOS' };
    const s = stateAt(doc(cue), 0);
    expect(tab(s, 'customElement', next, true)).toBeNull();
    expect(tab(s, 'customElement', next)!.doc.child(0).attrs).toMatchObject(next);
    // A change of type is something a suggestion carries.
    expect(lines(tab(s, 'action', {}, true)!)).toEqual(['action:']);
  });

  it('leaves a line with text, or a selection, to the split', () => {
    const s = stateAt(doc(block('action', 'She waits.'), { type: 'action' }), 0);
    expect(tab(s, 'character')).toBeNull();
    const selected = s.apply(s.tr.setSelection(TextSelection.create(s.doc, 1, s.doc.content.size - 1)));
    expect(tab(selected, 'character')).toBeNull();
  });
});

describe('Tab from one custom element to another while suggesting', () => {
  const next = { customTypeId: 'atmos', customLabel: 'ATMOS' };

  it.each([['blank', undefined], ['with text', [{ type: 'text', text: 'Door.' }]]])('starts the next element below a line %s', (_, content) => {
    const s = stateAt(doc({ type: 'customElement', attrs: { customTypeId: 'sfx', customLabel: 'SFX' }, content }), 0);
    let out = s;
    expect(splitInto(s, (tr) => { out = s.apply(suggestTransaction(s, tr, { by: 'Ann', now: 1 })); }, 'customElement', next)).toBe(true);
    expect(out.doc.childCount).toBe(2);
    expect(out.doc.child(0).attrs.customTypeId).toBe('sfx');
    expect(out.doc.child(1).attrs).toMatchObject(next);
    expect(out.doc.child(1).attrs.suggestedSplit).toMatchObject({ by: 'Ann' });
    expect(out.selection.$from.parent).toBe(out.doc.child(1));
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
