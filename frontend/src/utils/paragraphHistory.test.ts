import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { lineHistories, matchLines, type Checkpoint } from './paragraphHistory';

const el = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });
const doc = (...nodes: JSONContent[]): JSONContent => ({ type: 'doc', content: nodes });
const at = (hash: string, content: JSONContent | null): Checkpoint =>
  ({ hash, short_hash: hash, message: `checkpoint ${hash}`, date: '', doc: content });

const read = (current: JSONContent, checkpoints: Checkpoint[]) => {
  const histories = lineHistories(current);
  for (const checkpoint of checkpoints) if (!histories.add(checkpoint)) break;
  return histories;
};
const cut = (h: ReturnType<typeof read>) => h.cuts().map((p) => p.lines.map((l) => l.text));

const now = doc(
  el('sceneHeading', 'INT. KITCHEN - NIGHT'),
  el('action', 'Maya grips the knife and waits.'),
  el('character', 'MAYA'),
  el('dialogue', 'You came back for it.'),
);

describe('paragraph history', () => {
  it('finds the paragraph in an older draft that moved and changed around it', () => {
    const older = doc(
      el('sceneHeading', 'INT. KITCHEN - NIGHT'),
      el('action', 'A kettle screams.'),
      el('action', 'Maya grips the knife.'),
      el('character', 'MAYA'),
      el('dialogue', 'You came back.'),
    );
    expect(matchLines(older, now)).toEqual([0, 2, 3, 4]);
  });

  it('lists each different earlier text once, newest first, and where the paragraph began', () => {
    const history = read(now, [
      at('c4', now),
      at('c3', doc(el('sceneHeading', 'INT. KITCHEN - NIGHT'), el('character', 'MAYA'), el('dialogue', 'You came back.'))),
      at('c2', doc(el('sceneHeading', 'INT. KITCHEN - NIGHT'), el('character', 'MAYA'), el('dialogue', 'You came back.'))),
      at('c1', doc(el('sceneHeading', 'INT. KITCHEN - NIGHT'), el('character', 'MAYA'), el('dialogue', 'Back again.'))),
      at('c0', doc(el('sceneHeading', 'INT. KITCHEN - NIGHT'))),
    ]).line(3)!;
    expect(history.revisions.map((r) => [r.checkpoint.hash, r.text, r.alsoIn])).toEqual([
      ['c3', 'You came back.', 1],
      ['c1', 'Back again.', 0],
    ]);
    expect(history.addedAfter?.hash).toBe('c0');
  });

  it('stops at a checkpoint the script was not in', () => {
    const history = read(now, [at('c1', null)]).line(1);
    expect(history).toEqual({ revisions: [], addedAfter: expect.objectContaining({ hash: 'c1' }) });
  });

  it('can be followed one checkpoint at a time, showing what it has so far', () => {
    const histories = lineHistories(now);
    expect(histories.add(at('c1', doc(el('sceneHeading', 'INT. KITCHEN - NIGHT'), el('action', 'Maya grips the knife.'))))).toBe(true);
    const first = histories.line(1)!;
    expect(first.revisions.map((r) => r.text)).toEqual(['Maya grips the knife.']);
    expect(histories.add(at('c2', doc(el('sceneHeading', 'INT. KITCHEN - NIGHT'), el('action', 'Maya grips the knife.'))))).toBe(true);
    expect(first.revisions[0].alsoIn).toBe(0); // an earlier snapshot is not changed under the dialog
    expect(histories.line(1)!.revisions[0].alsoIn).toBe(1);
    expect(histories.add(at('c3', null))).toBe(false);
    expect(histories.add(at('c4', now))).toBe(false);
    expect(histories.line(1)!.addedAfter?.hash).toBe('c3');
  });
});

const kitchen = el('sceneHeading', 'INT. KITCHEN - NIGHT');
const yard = el('sceneHeading', 'EXT. YARD - DAY');
const maya = el('character', 'MAYA');
const kettle = el('action', 'A kettle screams on the stove.');
const dog = el('action', 'The dog digs up a tin box.');

describe('lines that moved', () => {
  it('follows a line edited and moved to another scene, and says where it was', () => {
    const history = read(
      doc(kitchen, kettle, yard, dog, maya, el('dialogue', 'I buried it here the night he left us.')),
      [at('c1', doc(kitchen, kettle, maya, el('dialogue', 'I buried it here the night he left.'), yard, dog))],
    );
    expect(history.line(5)!.revisions).toMatchObject([
      { text: 'I buried it here the night he left.', movedFrom: 'INT. KITCHEN - NIGHT' },
    ]);
    // Its cue went with it, so nothing reads as cut.
    expect(history.line(4)!.addedAfter).toBeNull();
    expect(cut(history)).toEqual([]);
  });

  it('does not guess between two equally good matches', () => {
    const a = el('dialogue', 'We should leave the city tonight.');
    const matches = matchLines(
      doc(kitchen, el('dialogue', 'We should leave the city tonight then.'), kettle, el('dialogue', 'We should leave the city tonight now.'), yard, dog),
      doc(kitchen, kettle, yard, dog, a),
    );
    expect(matches).toEqual([0, 2, 4, 5, -1]);
  });

  it('does not call a renamed scene a move', () => {
    const history = read(
      doc(el('sceneHeading', 'INT. KITCHEN - DAWN'), kettle),
      [at('c1', doc(kitchen, kettle))],
    );
    expect(history.line(1)!.revisions).toEqual([]);
  });
});

describe('lines that were cut', () => {
  const speech = [maya, el('dialogue', 'You came back for it.')];

  it('lists a cut line with its own history, where it was and what last had it', () => {
    const [passage, ...others] = read(doc(kitchen, dog), [
      at('c3', doc(kitchen, dog)),
      at('c2', doc(kitchen, kettle, dog)),
      at('c1', doc(kitchen, el('action', 'A kettle screams.'), dog)),
    ]).cuts();
    expect(others).toEqual([]);
    expect(passage).toMatchObject({
      lastIn: { hash: 'c2' }, scene: 'INT. KITCHEN - NIGHT', after: 0,
    });
    expect(passage.lines[0].text).toBe('A kettle screams on the stove.');
    expect(passage.lines[0].history.revisions.map((r) => r.text)).toEqual(['A kettle screams.']);
  });

  it('keeps lines cut together together, and starts anew at each scene', () => {
    const history = read(doc(kitchen, kettle), [
      at('c1', doc(kitchen, kettle, ...speech, yard, dog)),
    ]);
    expect(cut(history)).toEqual([['MAYA', 'You came back for it.'], ['EXT. YARD - DAY', 'The dog digs up a tin box.']]);
    expect(history.cuts()[1].scene).toBeNull();
  });

  it('puts a cut scene between scenes, and keeps its speeches with their cues', () => {
    const history = read(
      doc(kitchen, kettle, maya, el('dialogue', 'I buried it here the night he left us.')),
      [at('c1', doc(kitchen, kettle, yard, dog, maya, el('dialogue', 'You came back for it.')))],
    );
    expect(cut(history)).toEqual([['EXT. YARD - DAY', 'The dog digs up a tin box.', 'MAYA', 'You came back for it.']]);
    expect(history.cuts()[0].after).toBe(3);
  });

  it('remembers who spoke when only the words were cut', () => {
    const [passage] = read(doc(kitchen, maya, el('dialogue', 'You came back for it.')), [
      at('c1', doc(kitchen, maya, el('dialogue', 'You came back for it.'), el('parenthetical', '(beat)'), el('dialogue', 'Nobody ever does.'))),
    ]).cuts();
    expect(passage.lines.map((l) => l.text)).toEqual(['(beat)', 'Nobody ever does.']);
    expect(passage.cue).toEqual(maya);
  });

  it('does not list a cue left without its speech', () => {
    expect(cut(read(doc(kitchen, kettle), [at('c1', doc(kitchen, kettle, maya))]))).toEqual([]);
  });

  it('joins a speech cut and brought back into one history', () => {
    const whole = doc(kitchen, kettle, maya, el('dialogue', 'Yes.'), el('action', 'Maya grips the knife and waits.'));
    const history = read(whole, [
      at('c3', whole),
      at('c2', doc(kitchen, kettle)),
      at('c1', whole),
    ]);
    for (const line of [2, 3, 4]) {
      expect(history.line(line)).toMatchObject({ addedAfter: null, revisions: [{ checkpoint: { hash: 'c1' }, cutAfter: true }] });
    }
    expect(cut(history)).toEqual([]);
  });

  it('places a cut line by its scene, not by a neighbour that moved away', () => {
    const [passage] = read(doc(kitchen, dog, yard, kettle), [
      at('c1', doc(kitchen, kettle, el('action', 'Rain hammers at the window glass.'), dog, yard)),
    ]).cuts();
    expect(passage.after).toBe(0);
  });
});
