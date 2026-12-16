import { describe, it, expect } from 'vitest';
import { EditorState } from '@tiptap/pm/state';
import { testSchema, block, marked, doc } from '../test/screenplaySchema';
import { countElements, DIALOGUE_ONLY, removedCount, removeElementsTransaction, withoutSuggestionsDoc } from './removeElements';

const state = (...blocks: ReturnType<typeof block>[]) =>
  EditorState.create({ schema: testSchema, doc: testSchema.nodeFromJSON(doc(...blocks)) });
const types = (s: EditorState | { doc: EditorState['doc'] }) => {
  const out: string[] = [];
  s.doc.forEach((n) => out.push(n.type.name));
  return out;
};

const scene = () => state(
  block('sceneHeading', 'INT. KITCHEN - DAY'),
  block('action', 'Ana pours coffee.'),
  block('character', 'ANA'),
  block('parenthetical', '(tired)'),
  block('dialogue', 'Morning.'),
  block('note', 'Make this funnier.'),
  block('transition', 'CUT TO:'),
);

describe('remove elements', () => {
  it('counts the removable elements a script has', () => {
    expect(countElements(scene().doc)).toEqual({ action: 1, parenthetical: 1, note: 1, transition: 1 });
  });

  it('removes every element of the chosen types and nothing else', () => {
    const tr = removeElementsTransaction(scene(), ['parenthetical', 'note'])!;
    expect(types(tr)).toEqual(['sceneHeading', 'action', 'character', 'dialogue', 'transition']);
  });

  it('leaves the dialogue, its parentheticals and the scene headings for a dialogue-only copy', () => {
    const tr = removeElementsTransaction(scene(), DIALOGUE_ONLY)!;
    expect(types(tr)).toEqual(['sceneHeading', 'character', 'parenthetical', 'dialogue']);
  });

  it('reaches inside dual dialogue, and drops a container its removal empties', () => {
    const dual = {
      type: 'dualDialogue',
      content: [
        { type: 'dualDialogueColumn', content: [block('character', 'ANA'), block('parenthetical', '(quietly)'), block('dialogue', 'Now?')] },
        { type: 'dualDialogueColumn', content: [block('character', 'BEN'), block('dialogue', 'Now.')] },
      ],
    };
    const s = EditorState.create({ schema: testSchema, doc: testSchema.nodeFromJSON(doc(block('sceneHeading', 'INT. CAR - NIGHT'), dual)) });
    const tr = removeElementsTransaction(s, ['parenthetical'])!;
    const columns = tr.doc.child(1).content.content.map((col) => col.content.content.map((n) => n.type.name));
    expect(columns).toEqual([['character', 'dialogue'], ['character', 'dialogue']]);
    const leading = EditorState.create({
      schema: testSchema,
      doc: testSchema.nodeFromJSON(doc(block('action', 'Rain.'), block('sceneHeading', 'INT. CAR - NIGHT'))),
    });
    expect(types(removeElementsTransaction(leading, ['action'])!)).toEqual(['sceneHeading']);
  });

  it('keeps lyrics in a dialogue-only copy', () => {
    const s = state(block('character', 'ANA'), block('lyrics', 'La la la.'), block('action', 'She sings.'));
    expect(types(removeElementsTransaction(s, DIALOGUE_ONLY)!)).toEqual(['character', 'lyrics']);
  });

  it('leaves a dual dialogue alone rather than break it', () => {
    const dual = {
      type: 'dualDialogue',
      content: [
        { type: 'dualDialogueColumn', content: [block('parenthetical', '(both)')] },
        { type: 'dualDialogueColumn', content: [block('character', 'BEN'), block('dialogue', 'Now.')] },
      ],
    };
    const s = EditorState.create({ schema: testSchema, doc: testSchema.nodeFromJSON(doc(block('action', 'Go.'), dual)) });
    const tr = removeElementsTransaction(s, ['parenthetical', 'action'])!;
    expect(types(tr)).toEqual(['dualDialogue']);
    expect(tr.doc.child(0).textContent).toBe('(both)BENNow.');
  });

  it('reaches inside AV cells, and leaves a cell its removal would empty as it was', () => {
    const cell = (...content: ReturnType<typeof block>[]) => ({ type: 'avCell', content });
    const av = {
      type: 'avBlock',
      content: [
        { type: 'avRow', content: [cell(block('character', 'ANA'), block('parenthetical', '(low)')), cell(block('avPara', 'Wide shot.'))] },
        { type: 'avRow', content: [cell(block('parenthetical', '(only this)')), cell(block('avPara', 'Close up.'))] },
      ],
    };
    const s = EditorState.create({ schema: testSchema, doc: testSchema.nodeFromJSON(doc(block('action', 'Go.'), av)) });
    expect(countElements(s.doc).parenthetical).toBe(2);
    const tr = removeElementsTransaction(s, ['parenthetical'])!;
    tr.doc.check();
    const rows = tr.doc.child(1);
    expect(rows.child(0).child(0).textContent).toBe('ANA');
    expect(rows.child(1).child(0).textContent).toBe('(only this)');
    expect(removedCount(s.doc, tr.doc, ['parenthetical'])).toBe(1);
  });

  it('counts nothing removed when every chosen element is alone in its cell', () => {
    const av = { type: 'avBlock', content: [{ type: 'avRow', content: [
      { type: 'avCell', content: [block('parenthetical', '(only this)')] },
      { type: 'avCell', content: [block('avPara', 'Close up.')] },
    ] }] };
    const s = EditorState.create({ schema: testSchema, doc: testSchema.nodeFromJSON(doc(block('action', 'Go.'), av)) });
    const tr = removeElementsTransaction(s, ['parenthetical'])!;
    expect(tr.docChanged).toBe(false);
    expect(removedCount(s.doc, tr.doc, ['parenthetical'])).toBe(0);
  });

  it('refuses to leave the script empty', () => {
    expect(removeElementsTransaction(state(block('action', 'Rain.'), block('note', 'Hm.')), ['action', 'note'])).toBeNull();
  });

  it('takes the script notes’ highlights off with the notes', () => {
    const noted = state(block('sceneHeading', 'INT. CAR - NIGHT'), marked('action', 'Rain.', { type: 'scriptNote', attrs: { noteId: 'n1', color: '#ff0' } }));
    const hasNote = (d: EditorState['doc']) => d.rangeHasMark(0, d.content.size, testSchema.marks.scriptNote);
    expect(hasNote(removeElementsTransaction(noted, [])!.doc)).toBe(true);
    expect(hasNote(removeElementsTransaction(noted, [], true)!.doc)).toBe(false);
  });

  it('refuses to leave only a title page', () => {
    const titled = state(block('titlePage', 'THE SCRIPT'), block('action', 'Ana pours coffee.'));
    expect(removeElementsTransaction(titled, ['action'])).toBeNull();
  });

  it('works on the script without pending suggestions when asked', () => {
    // Dialogue a reviewer suggested turning into: still action once the suggestion is set aside.
    const suggested = { ...block('dialogue', 'Ana pours coffee.'), attrs: { suggestedType: { id: 's1', by: 'Reviewer', from: 'action' } } };
    const live = state(block('sceneHeading', 'INT. KITCHEN - DAY'), suggested);
    const plain = withoutSuggestionsDoc(live.doc);
    expect(countElements(plain)).toEqual({ action: 1 });
    const tr = removeElementsTransaction(EditorState.create({ doc: plain }), ['action'])!;
    expect(types(tr)).toEqual(['sceneHeading']);
    // Nothing to set aside: the same document back.
    expect(withoutSuggestionsDoc(plain)).toBe(plain);
  });
});
