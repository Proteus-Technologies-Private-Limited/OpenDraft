import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { EditorState } from '@tiptap/pm/state';
import { Schema } from '@tiptap/pm/model';
import { lineHistories } from './paragraphHistory';
import { putBackTransaction } from './putBackLines';

const block = (attrs = {}) => ({ group: 'block', content: 'inline*', attrs: { suggestedSplit: { default: null }, ...attrs } });
const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    text: { group: 'inline' },
    sceneHeading: block({ sceneNumber: { default: null }, locked: { default: false }, sceneUid: { default: null } }),
    action: block(),
    character: block(),
    dialogue: block(),
  },
  marks: { suggestionDelete: { attrs: { id: { default: null } } } },
});

const el = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent =>
  ({ type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const kitchen = el('sceneHeading', 'INT. KITCHEN - NIGHT', { sceneNumber: '1', sceneUid: 'k' });
const kettle = el('action', 'A kettle screams on the stove.');
const dog = el('action', 'The dog digs up a tin box.');

function setUp(now: JSONContent, before: JSONContent) {
  const histories = lineHistories(now);
  histories.add({ hash: 'c1', short_hash: 'c1', message: '', date: '', doc: before });
  return { state: EditorState.create({ schema, doc: schema.nodeFromJSON(now) }), cuts: histories.cuts() };
}
const lines = (state: EditorState) => {
  const out: string[] = [];
  state.doc.forEach((node) => out.push(node.textContent));
  return out;
};

describe('putting cut lines back', () => {
  it('puts a line back where it was, in one step', () => {
    const { state, cuts } = setUp(doc(kitchen, dog), doc(kitchen, kettle, dog));
    const tr = putBackTransaction(state, cuts[0], state.doc)!;
    expect(tr.steps).toHaveLength(1);
    expect(lines(state.apply(tr))).toEqual(['INT. KITCHEN - NIGHT', 'A kettle screams on the stove.', 'The dog digs up a tin box.']);
  });

  it('puts the first and the last lines back', () => {
    const first = setUp(doc(dog), doc(kettle, dog));
    expect(lines(first.state.apply(putBackTransaction(first.state, first.cuts[0], first.state.doc)!))[0]).toBe('A kettle screams on the stove.');
    const last = setUp(doc(dog), doc(dog, kettle));
    expect(lines(last.state.apply(putBackTransaction(last.state, last.cuts[0], last.state.doc)!))[1]).toBe('A kettle screams on the stove.');
  });

  it('gives a speech its cue again only where it has none', () => {
    const maya = el('character', 'MAYA');
    const [one, two] = [el('dialogue', 'You came back for it.'), el('dialogue', 'Nobody ever does that here.')];
    const { state, cuts } = setUp(doc(kitchen, maya, one), doc(kitchen, maya, one, two));
    expect(lines(state.apply(putBackTransaction(state, cuts[0], state.doc)!)))
      .toEqual(['INT. KITCHEN - NIGHT', 'MAYA', 'You came back for it.', 'Nobody ever does that here.']);
    // The cue is known, but the speech lands after an action.
    const placed = { ...cuts[0], after: 0 };
    expect(lines(state.apply(putBackTransaction(state, placed, state.doc)!)).slice(0, 3))
      .toEqual(['INT. KITCHEN - NIGHT', 'MAYA', 'Nobody ever does that here.']);
  });

  it('never gives a speech to the character before it', () => {
    const [maya, sam] = [el('character', 'MAYA'), el('character', 'SAM')];
    const [hers, his, more] = [el('dialogue', 'You came back for it.'), el('dialogue', 'Nobody ever does that here.'), el('dialogue', 'Then go.')];
    // Sam's line was cut first, and the cue it leaves is gone from today's script.
    const { state, cuts } = setUp(doc(kitchen, maya, hers), doc(kitchen, maya, hers, sam, his));
    const placed = { ...cuts[0], after: 2, cue: sam, lines: cuts[0].lines.filter((l) => l.node.type === 'dialogue') };
    expect(lines(state.apply(putBackTransaction(state, placed, state.doc)!)).slice(1))
      .toEqual(['MAYA', 'You came back for it.', 'SAM', 'Nobody ever does that here.']);

    // Inside her speech, the rest of it stays hers.
    const inside = EditorState.create({ schema, doc: schema.nodeFromJSON(doc(kitchen, maya, hers, more)) });
    expect(lines(inside.apply(putBackTransaction(inside, placed, inside.doc)!)).slice(1))
      .toEqual(['MAYA', 'You came back for it.', 'SAM', 'Nobody ever does that here.', 'MAYA', 'Then go.']);

    // "MAYA (V.O.)" is still Maya.
    const own = { ...placed, cue: el('character', 'MAYA (V.O.)') };
    expect(lines(inside.apply(putBackTransaction(inside, own, inside.doc)!)).slice(1))
      .toEqual(['MAYA', 'You came back for it.', 'Nobody ever does that here.', 'Then go.']);
  });

  it('drops a scene id and number the script uses again, and settled suggestions', () => {
    const struck: JSONContent = {
      type: 'action', attrs: { suggestedSplit: { id: 's', by: 'Ana' } },
      content: [{ type: 'text', text: 'Rain hammers at the window glass.', marks: [{ type: 'suggestionDelete', attrs: { id: 's' } }] }],
    };
    const { state, cuts } = setUp(
      doc(el('sceneHeading', 'EXT. YARD - DAY', { sceneNumber: '1', sceneUid: 'k' }), dog),
      doc(el('sceneHeading', 'EXT. YARD - DAY', { sceneNumber: '1', sceneUid: 'k' }), dog, kitchen, struck),
    );
    const after = state.apply(putBackTransaction(state, cuts[0], state.doc)!).doc;
    expect(after.child(2).attrs).toMatchObject({ sceneNumber: null, sceneUid: null });
    expect(after.child(3).attrs.suggestedSplit).toBeNull();
    expect(after.child(3).firstChild!.marks).toEqual([]);
  });

  it('refuses when the script changed around the place', () => {
    const { state, cuts } = setUp(doc(kitchen, dog), doc(kitchen, kettle, dog));
    const changed = state.apply(state.tr.insert(0, schema.nodeFromJSON(dog)));
    expect(putBackTransaction(changed, cuts[0], state.doc)).toBeNull();
  });
});
