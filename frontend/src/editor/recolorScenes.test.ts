import { describe, it, expect } from 'vitest';
import { EditorState } from '@tiptap/pm/state';
import { history, undo } from '@tiptap/pm/history';
import { testSchema, block, doc } from '../test/screenplaySchema';
import { joinColorPick, recolorScenesTransaction, type ColorPick } from './recolorScenes';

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

  it('makes every shade tried in one open picker one undo step', () => {
    const undone = (s: EditorState) => {
      let out = s;
      undo(s, (t) => { out = s.apply(t); });
      return out;
    };
    let s = state();
    let pick: ColorPick | null = null;
    let time = 0;
    const choose = (color: string) => {
      const tr = recolorScenesTransaction(s, [0, 2], color)!;
      tr.setTime(time += 5000); // Far apart, so the history would not group them itself.
      const joined = joinColorPick(s, tr, pick);
      s = s.apply(tr);
      pick = { first: joined ? pick!.first : tr, doc: s.doc };
      return joined;
    };
    expect(['#110000', '#220000', '#330000'].map(choose)).toEqual([false, true, true]);
    expect(colors(s)).toEqual(['#330000', '', '#330000']);
    expect(colors(undone(s))).toEqual(['', '', '']);

    // Typing in between, or an Undo, ends the step.
    s = s.apply(s.tr.insertText('x', 1).setTime(time += 5000));
    expect(choose('#440000')).toBe(false);
    s = undone(s);
    expect(colors(s)).toEqual(['#330000', '', '#330000']);
    expect(choose('#550000')).toBe(false);
  });
});
