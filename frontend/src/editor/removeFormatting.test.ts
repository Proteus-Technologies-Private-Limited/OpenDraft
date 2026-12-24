import { describe, it, expect } from 'vitest';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { getSchema } from '@tiptap/core';
import type { JSONContent } from '@tiptap/core';
import { testExtensions, block, doc, marked } from '../test/screenplaySchema';
import { RevisionMark, RevisionTextStyle } from './extensions/RevisionMark';
import { InkAwareColor } from './extensions/InkAwareColor';
import { FontSize } from './extensions/FontSize';
import { ScreenplayFontFamily } from './extensions/ScreenplayFontFamily';
import { formattingPresent, removeFormattingTransaction } from './removeFormatting';

const schema = getSchema([...testExtensions, RevisionTextStyle, RevisionMark, InkAwareColor, FontSize, ScreenplayFontFamily]);

function stateOf(json: JSONContent, from: number, to = from) {
  const d = schema.nodeFromJSON(json);
  return EditorState.create({ schema, doc: d, selection: TextSelection.create(d, from, to) });
}

const marksOf = (state: EditorState) => {
  const out: Array<{ type: string; attrs: Record<string, unknown> }> = [];
  state.doc.descendants((n) => { if (n.isText) for (const m of n.marks) out.push({ type: m.type.name, attrs: m.attrs }); });
  return out;
};

describe('removeFormattingTransaction', () => {
  it('clears styling across the whole element when nothing is selected', () => {
    const state = stateOf(doc(marked('action', 'Loud noise', 'bold', 'italic', 'underline')), 3);
    const tr = removeFormattingTransaction(state)!;
    expect(marksOf(state.apply(tr))).toEqual([]);
  });

  it('touches only the selection', () => {
    const state = stateOf(doc(marked('action', 'Loud noise', 'bold')), 1, 5);
    const next = state.apply(removeFormattingTransaction(state)!);
    expect(next.doc.firstChild!.child(0).text).toBe('Loud');
    expect(next.doc.firstChild!.child(0).marks).toHaveLength(0);
    expect(next.doc.firstChild!.child(1).marks.map((m) => m.type.name)).toEqual(['bold']);
  });

  it('keeps notes, tags and revisions while dropping colour, size and font', () => {
    const state = stateOf(doc(marked('action', 'Rain',
      { type: 'scriptNote', attrs: { noteId: 'n1', color: '#ff0' } },
      { type: 'textStyle', attrs: { color: '#ff0000', fontSize: '14pt', fontFamily: 'Arial', revision: 'blue' } },
    )), 2);
    const marks = marksOf(state.apply(removeFormattingTransaction(state)!));
    expect(marks.map((m) => m.type).sort()).toEqual(['scriptNote', 'textStyle']);
    const style = marks.find((m) => m.type === 'textStyle')!.attrs;
    expect(style).toMatchObject({ color: null, fontSize: null, fontFamily: null, revision: 'blue' });
  });

  it('drops a textStyle that held only styling', () => {
    const state = stateOf(doc(marked('action', 'Rain', { type: 'textStyle', attrs: { color: '#ff0000' } })), 2);
    expect(marksOf(state.apply(removeFormattingTransaction(state)!))).toEqual([]);
  });

  it('while suggesting, removes only the styles a suggestion can carry', () => {
    const state = stateOf(doc(marked('action', 'Rain', 'bold', { type: 'textStyle', attrs: { color: '#ff0000' } })), 2);
    const marks = marksOf(state.apply(removeFormattingTransaction(state, { suggesting: true })!));
    expect(marks).toEqual([{ type: 'textStyle', attrs: expect.objectContaining({ color: '#ff0000' }) }]);
    const colourOnly = stateOf(doc(marked('action', 'Rain', { type: 'textStyle', attrs: { color: '#ff0000' } })), 2);
    expect(removeFormattingTransaction(colourOnly, { suggesting: true })).toBeNull();
  });

  it('removes only the kinds chosen', () => {
    const state = stateOf(doc(marked('action', 'Rain', 'bold', 'italic',
      { type: 'highlight', attrs: { color: '#ffff00' } },
      { type: 'textStyle', attrs: { color: '#ff0000', fontSize: '14pt', fontFamily: 'Arial' } },
    )), 1, 5);
    const noHighlight = marksOf(state.apply(removeFormattingTransaction(state, { kinds: new Set(['highlight']) })!));
    expect(noHighlight.map((m) => m.type).sort()).toEqual(['bold', 'italic', 'textStyle']);
    const uniform = marksOf(state.apply(removeFormattingTransaction(state, { kinds: new Set(['fontFamily', 'fontSize']) })!));
    expect(uniform.map((m) => m.type).sort()).toEqual(['bold', 'highlight', 'italic', 'textStyle']);
    expect(uniform.find((m) => m.type === 'textStyle')!.attrs).toMatchObject({ color: '#ff0000', fontSize: null, fontFamily: null });
    expect(removeFormattingTransaction(state, { kinds: new Set(['underline']) })).toBeNull();
  });

  it('removes a chosen kind across a selection of several lines', () => {
    const yellow = { type: 'highlight', attrs: { color: '#ffff00' } };
    const green = { type: 'highlight', attrs: { color: '#33cc33' } };
    const json = doc(marked('action', 'Rain', yellow, 'bold'), marked('action', 'Wind', green));
    const state = stateOf(json, 1, 11);
    const next = state.apply(removeFormattingTransaction(state, { kinds: new Set(['highlight']) })!);
    expect(marksOf(next).map((m) => m.type)).toEqual(['bold']);
  });

  it('while suggesting, ignores a chosen kind that cannot be suggested', () => {
    const state = stateOf(doc(marked('action', 'Rain', { type: 'highlight', attrs: { color: '#ffff00' } })), 2);
    expect(removeFormattingTransaction(state, { suggesting: true, kinds: new Set(['highlight']) })).toBeNull();
  });

  it('lists the styling in the selection and nothing else', () => {
    const json = doc(marked('action', 'Rain', 'bold',
      { type: 'scriptNote', attrs: { noteId: 'n1', color: '#ff0' } },
      { type: 'textStyle', attrs: { color: '#ff0000', revision: 'blue' } },
    ), marked('action', 'Wind', 'italic'));
    expect([...formattingPresent(stateOf(json, 1, 5))].sort()).toEqual(['bold', 'color']);
    expect([...formattingPresent(stateOf(json, 9))]).toEqual(['italic']);
    expect(formattingPresent(stateOf(doc(block('action', 'Plain')), 2)).size).toBe(0);
  });

  it('returns null when there is nothing to remove', () => {
    expect(removeFormattingTransaction(stateOf(doc(block('action', 'Plain')), 2))).toBeNull();
  });
});
