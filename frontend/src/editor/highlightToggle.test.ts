import { describe, it, expect } from 'vitest';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { getSchema } from '@tiptap/core';
import type { JSONContent } from '@tiptap/core';
import { testExtensions, block, doc, marked } from '../test/screenplaySchema';
import { highlightAt, removeHighlightTransaction, toggleHighlightTransaction } from './highlightToggle';

const schema = getSchema(testExtensions);
const YELLOW = '#ffff00';
const yellow = { type: 'highlight', attrs: { color: YELLOW } };
const green = { type: 'highlight', attrs: { color: '#33cc33' } };

function stateOf(json: JSONContent, from: number, to = from) {
  const d = schema.nodeFromJSON(json);
  return EditorState.create({ schema, doc: d, selection: TextSelection.create(d, from, to) });
}
const line = (...parts: Array<[string, ...unknown[]]>): JSONContent => ({
  type: 'action',
  content: parts.map(([text, ...marks]) => ({ type: 'text', text, ...(marks.length ? { marks } : {}) })) as JSONContent[],
});
/** Each piece of text with its highlight colour. */
const pieces = (state: EditorState) => {
  const out: string[] = [];
  state.doc.descendants((n) => {
    if (n.isText) out.push(`${n.text}:${n.marks.find((m) => m.type.name === 'highlight')?.attrs.color ?? '-'}`);
  });
  return out;
};
const toggle = (state: EditorState, color = YELLOW) => state.apply(toggleHighlightTransaction(state, color)!);

describe('the highlight toggle', () => {
  it('highlights a selection, then takes it off again', () => {
    const on = toggle(stateOf(doc(block('action', 'Loud noise')), 1, 5));
    expect(pieces(on)).toEqual([`Loud:${YELLOW}`, ' noise:-']);
    expect(highlightAt(on)).toEqual({ active: true, color: YELLOW });
    expect(pieces(toggle(on))).toEqual(['Loud noise:-']);
  });

  it('takes off a highlight of another colour rather than recolouring it', () => {
    expect(pieces(toggle(stateOf(doc(marked('action', 'Rain', green)), 1, 5)))).toEqual(['Rain:-']);
  });

  it('highlights all of a partly highlighted selection, across lines', () => {
    const state = stateOf(doc(marked('action', 'Rain', green), block('action', 'Wind')), 1, 11);
    expect(highlightAt(state).active).toBe(false);
    const on = toggle(state);
    expect(pieces(on)).toEqual([`Rain:${YELLOW}`, `Wind:${YELLOW}`]);
    expect(pieces(toggle(on))).toEqual(['Rain:-', 'Wind:-']);
  });

  it('with the cursor inside a highlight, removes all of that highlight and no other', () => {
    const state = stateOf(doc(line(['One ', yellow], ['two', yellow, { type: 'bold' }], [' and '], ['three', yellow])), 3);
    expect(pieces(toggle(state))).toEqual(['One :-', 'two:-', ' and :-', `three:${YELLOW}`]);
  });

  it('leaves a touching highlight of another colour', () => {
    const state = stateOf(doc(line(['One', yellow], ['two', green])), 2);
    expect(pieces(toggle(state))).toEqual(['One:-', 'two:#33cc33']);
  });

  it('at the end of a highlight, stops highlighting and keeps the text', () => {
    const state = stateOf(doc(line(['Loud', yellow], [' noise'])), 5);
    const off = toggle(state);
    expect(pieces(off)).toEqual(pieces(state));
    expect(highlightAt(off).active).toBe(false);
    expect(pieces(off.apply(off.tr.insertText('X')))).toEqual([`Loud:${YELLOW}`, 'X noise:-']);
  });

  it('on plain text with nothing selected, highlights what is typed next', () => {
    const on = toggle(stateOf(doc(block('action', 'Rain')), 5));
    expect(highlightAt(on).active).toBe(true);
    expect(pieces(on.apply(on.tr.insertText('!')))).toEqual(['Rain:-', `!:${YELLOW}`]);
    expect(highlightAt(toggle(on)).active).toBe(false);
  });

  it('No highlight removes the highlight at its end too, and is null when there is none', () => {
    const state = stateOf(doc(marked('action', 'Rain', yellow)), 5);
    expect(pieces(state.apply(removeHighlightTransaction(state)!))).toEqual(['Rain:-']);
    expect(removeHighlightTransaction(stateOf(doc(block('action', 'Rain')), 2))).toBeNull();
    expect(removeHighlightTransaction(stateOf(doc(block('action', 'Rain')), 1, 5))).toBeNull();
  });

  it('keeps the other styles', () => {
    const next = toggle(stateOf(doc(marked('action', 'Rain', 'bold', yellow)), 1, 5));
    expect(next.doc.firstChild!.firstChild!.marks.map((m) => m.type.name)).toEqual(['bold']);
  });
});
