import { describe, expect, it } from 'vitest';
import { EditorState } from '@tiptap/pm/state';
import { schema } from '@tiptap/pm/schema-basic';
import { getChangedRange } from './SpellCheck';

function stateWith(...paragraphs: string[]) {
  const doc = schema.node('doc', null, paragraphs.map((text) => schema.node('paragraph', null, text ? [schema.text(text)] : [])));
  return EditorState.create({ schema, doc });
}

describe('getChangedRange', () => {
  it('covers a mark-only change, whose step map is empty', () => {
    // Format › Language of Text adds a mark: no text moves, but the words
    // checked change, so the range must still be rescanned.
    const state = stateWith('first line', 'bonjour le monde');
    const from = 13;
    const to = from + 'bonjour'.length;
    const tr = state.tr.addMark(from, to, schema.marks.em.create());
    expect(tr.docChanged).toBe(true);
    expect(getChangedRange(tr)).toEqual({ from, to });
  });

  it('covers a mark removal too', () => {
    const state = stateWith('bonjour');
    const marked = state.apply(state.tr.addMark(1, 8, schema.marks.em.create()));
    const tr = marked.tr.removeMark(1, 8, schema.marks.em);
    expect(getChangedRange(tr)).toEqual({ from: 1, to: 8 });
  });

  it('still reports typed text', () => {
    const state = stateWith('hello');
    const tr = state.tr.insertText(' there', 6);
    expect(getChangedRange(tr)).toEqual({ from: 6, to: 12 });
  });

  it('maps an earlier mark range through later insertions', () => {
    const state = stateWith('abc def');
    const tr = state.tr.addMark(5, 8, schema.marks.em.create()).insertText('XX', 1);
    const range = getChangedRange(tr);
    expect(range).toEqual({ from: 1, to: 10 });
  });

  it('is null when nothing changed', () => {
    expect(getChangedRange(stateWith('x').tr)).toBeNull();
  });
});
