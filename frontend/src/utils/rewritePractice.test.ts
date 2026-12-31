import { describe, expect, it } from 'vitest';
import { block, doc, marked, pmDoc, BR } from '../test/screenplaySchema';
import { linkableScenes } from './beatScenes';
import {
  blankRewrite, canPractise, comparisonDoc, copyScene, hasRewrite, hintLines, holdsPractice, moveHint, newPractice, practiceBlocks, readPractices,
  shuffledOrder, withHints, withPractice, withoutPractice,
} from './rewritePractice';
import { computeScriptDiff } from './scriptDiff';

const script = pmDoc(doc(
  block('action', 'Before any scene.'),
  block('sceneHeading', 'INT. KITCHEN - DAY'),
  marked('action', 'Anna waits.', 'bold', 'suggestionInsert'),
  block('action', 'The kettle', BR, 'boils.'),
  block('note', 'My private note'),
  { type: 'dualDialogue', content: [
    { type: 'dualDialogueColumn', content: [block('character', 'ANNA'), block('dialogue', 'Tea?')] },
    { type: 'dualDialogueColumn', content: [block('character', 'BEN'), block('dialogue', 'Coffee.')] },
  ] },
  { type: 'action' },
  block('sceneHeading', 'EXT. GARDEN - DAY'),
  block('newAct', 'ACT TWO'),
  block('action', 'Rain.'),
));
const scenes = linkableScenes(script);
const kitchen = copyScene(script, scenes[0]);
const practice = (over = {}) => ({ ...newPractice('p1', scenes[0], kitchen, new Date('2026-12-30T10:00:00Z')), ...over });
const texts = (blocks: ReturnType<typeof practiceBlocks>) => comparisonDoc(blocks).content!.map((b) => [b.type, b.content!.map((c) => c.text ?? '|').join('')]);

describe('copying a scene', () => {
  it('takes one scene, without suggestions, notes or blank lines, and reads columns in turn', () => {
    expect(texts(kitchen)).toEqual([
      ['sceneHeading', 'INT. KITCHEN - DAY'], ['action', 'The kettle|boils.'],
      ['character', 'ANNA'], ['dialogue', 'Tea?'], ['character', 'BEN'], ['dialogue', 'Coffee.'],
    ]);
  });

  it('stops at an act line, and says when there is nothing to rewrite', () => {
    const garden = copyScene(script, scenes[1]);
    expect(texts(garden)).toEqual([['sceneHeading', 'EXT. GARDEN - DAY']]);
    expect(canPractise(garden)).toBe(false);
    expect(canPractise(kitchen)).toBe(true);
  });

  it('leaves the script as it was', () => {
    const before = JSON.stringify(script.toJSON());
    const copy = copyScene(script, scenes[0]);
    copy[1].content![0].text = 'Changed';
    expect(JSON.stringify(script.toJSON())).toBe(before);
  });

  it('keeps basic emphasis and custom elements, and holds what it does not know as General', () => {
    expect(practiceBlocks([
      { type: 'customElement', attrs: { customTypeId: 'sound', customLabel: 'Sound', other: 1 }, content: [{ type: 'text', text: 'Bang', marks: [{ type: 'bold' }, { type: 'scriptNote', attrs: { id: 'x' } }] }] },
      { type: 'avPara', content: [{ type: 'text', text: 'Picture' }] },
      null, 'junk',
    ])).toEqual([
      { type: 'customElement', attrs: { customTypeId: 'sound', customLabel: 'Sound' }, content: [{ type: 'text', text: 'Bang', marks: [{ type: 'bold' }] }] },
      { type: 'general', content: [{ type: 'text', text: 'Picture' }] },
    ]);
  });
});

describe('hints', () => {
  it('are one a line, without blanks', () => expect(hintLines(' a \n\n b')).toEqual(['a', 'b']));

  it('never come back from a shuffle in the order they started in', () => {
    for (const random of [() => 0, () => 0.5, () => 0.999]) {
      const order = shuffledOrder(4, random);
      expect([...order].sort()).toEqual([0, 1, 2, 3]);
      expect(order).not.toEqual([0, 1, 2, 3]);
    }
    expect(shuffledOrder(1)).toEqual([0]);
    expect(shuffledOrder(0)).toEqual([]);
  });

  it('move one place, and not past the ends', () => {
    expect(moveHint([2, 0, 1], 0, 1)).toEqual([0, 2, 1]);
    expect(moveHint([2, 0, 1], 0, -1)).toEqual([2, 0, 1]);
    expect(moveHint([2, 0, 1], 2, 1)).toEqual([2, 0, 1]);
  });

  it('keep a shuffled order until a hint changes', () => {
    const p = practice({ hints: 'a\nb', order: [1, 0] });
    expect(withHints(p, 'a\nb\n').order).toEqual([1, 0]);
    expect(withHints(p, 'a\nbc').order).toBeNull();
  });
});

describe('the rewrite', () => {
  it('starts with the heading alone, which does not count as writing', () => {
    expect(blankRewrite(kitchen)).toEqual([kitchen[0], { type: 'action' }]);
    expect(hasRewrite(practice())).toBe(false);
    expect(hasRewrite(practice({ rewrite: [] }))).toBe(false);
    expect(hasRewrite(practice({ rewrite: [kitchen[0], block('action', 'Steam.')] }))).toBe(true);
  });

  it('is not marked different for typing a name or heading in lower case', () => {
    const typed = kitchen.map((b) => (b.type === 'character' ? block('character', b.content![0].text!.toLowerCase()) : b));
    expect(computeScriptDiff(comparisonDoc(kitchen), comparisonDoc(typed)).blocks.every((b) => b.type === 'unchanged')).toBe(true);
  });
});

describe('keeping practices in the script', () => {
  it('reads back what was saved, newest first, and replaces one by its id', () => {
    const older = practice();
    const newer = practice({ id: 'p2', started: '2026-12-31T10:00:00.000Z', hints: 'a\nb', order: [1, 0], hidden: true });
    const raw = JSON.parse(JSON.stringify(withPractice(withPractice(undefined, newer), older)));
    expect(readPractices(raw)).toEqual([newer, older]);
    const changed = { ...older, hints: 'x' };
    expect(readPractices(withPractice(raw, changed))).toEqual([newer, changed]);
  });

  it('clears the entry with the last one', () => {
    const raw = [practice(), practice({ id: 'p2' })];
    expect(withoutPractice(raw, 'p1')!.map((p) => p.id)).toEqual(['p2']);
    expect(withoutPractice([practice()], 'p1')).toBeUndefined();
  });

  it('knows the script a practice came from by the practice in it', () => {
    const kept = practice({ hints: 'a\nb' });
    const file = JSON.parse(JSON.stringify([practice({ id: 'p2' }), kept]));
    expect(holdsPractice(file, kept)).toBe(true);
    expect(holdsPractice(file, { ...kept, hints: 'a' })).toBe(false);
    expect(holdsPractice(undefined, kept)).toBe(false);
  });

  it('leaves out what it cannot use and repairs an order that does not fit', () => {
    expect(readPractices('nonsense')).toEqual([]);
    expect(readPractices([null, {}, { id: 'x' }, { id: 'y', scene: [kitchen[0]] }])).toEqual([]);
    const [read] = readPractices([{ ...practice(), hints: 'a\nb', order: [0, 0], rewrite: 'bad' }, practice()]);
    expect(read.order).toBeNull();
    expect(read.rewrite).toEqual(blankRewrite(kitchen));
    expect(readPractices([practice(), practice()])).toHaveLength(1);
  });
});
