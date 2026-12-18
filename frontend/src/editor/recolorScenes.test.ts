import { describe, it, expect } from 'vitest';
import { EditorState } from '@tiptap/pm/state';
import { testSchema, block, doc } from '../test/screenplaySchema';
import { recolorScenesTransaction } from './recolorScenes';

const state = () => EditorState.create({
  schema: testSchema,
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
  it('colours the chosen scenes in one step, outside the undo history', () => {
    const s = state();
    const tr = recolorScenesTransaction(s, [0, 2], '#ef4444')!;
    expect(tr.getMeta('addToHistory')).toBe(false);
    expect(colors(s.apply(tr))).toEqual(['#ef4444', '', '#ef4444']);
  });

  it('does nothing for scenes that already have the colour or do not exist', () => {
    const s = state();
    expect(recolorScenesTransaction(s, [7], '#ef4444')).toBeNull();
    expect(recolorScenesTransaction(s, [1], '')).toBeNull();
  });
});
