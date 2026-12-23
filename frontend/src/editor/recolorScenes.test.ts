import { describe, it, expect } from 'vitest';
import { EditorState } from '@tiptap/pm/state';
import { history, undo } from '@tiptap/pm/history';
import { testSchema, block, doc } from '../test/screenplaySchema';
import { recolorScenesTransaction } from './recolorScenes';

const state = () => EditorState.create({
  schema: testSchema,
  plugins: [history()],
  doc: testSchema.nodeFromJSON(doc(
    block('sceneHeading', 'INT. A - DAY'), block('action', 'One.'),
    block('sceneHeading', 'INT. B - DAY'), block('action', 'Two.'),
    block('sceneHeading', 'INT. C - DAY'),
  )),
});
const colors = (s: EditorState) => {
  const out: string[] = [];
  s.doc.forEach((n) => { if (n.type.name === 'sceneHeading') out.push(n.attrs.sceneColor ?? ''); });
  return out;
};

describe('recolorScenesTransaction', () => {
  it('colours the chosen scenes in one step that one Undo reverts', () => {
    const s = state();
    const tr = recolorScenesTransaction(s, [0, 2], '#ef4444')!;
    expect(tr.getMeta('addToHistory')).not.toBe(false);
    const coloured = s.apply(tr);
    expect(colors(coloured)).toEqual(['#ef4444', '', '#ef4444']);
    let undone: EditorState | null = null;
    expect(undo(coloured, (t) => { undone = coloured.apply(t); })).toBe(true);
    expect(colors(undone!)).toEqual(['', '', '']);
  });

  it('does nothing for scenes that already have the colour or do not exist', () => {
    const s = state();
    expect(recolorScenesTransaction(s, [7], '#ef4444')).toBeNull();
    expect(recolorScenesTransaction(s, [1], '')).toBeNull();
  });
});
