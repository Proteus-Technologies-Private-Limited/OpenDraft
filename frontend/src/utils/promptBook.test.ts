import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import {
  EMPTY_BOOK, calledOn, cueLabel, cueProblems, findPlace, marksOf, nextNumber, normalizePromptBook, numberBetween, placeAt, promptScript,
  refreshPlaces, renameInPromptBook, renumbered, stepPlace, type Cue, type Department, type PromptBook,
} from './promptBook';
import { blockingReport, cueSheetParts, cueSheetReport } from './promptBookReports';
import { reportsFor } from './scriptReports';
import { STAGE_PLAY_TEMPLATE } from '../stores/templates/stagePlayTemplate';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';

const block = (type: string, text: string): JSONContent => ({ type, content: text ? [{ type: 'text', text }] : [] });
const PLAY: JSONContent[] = [
  block('newAct', 'ACT I'), // 0
  block('sceneHeading', 'SCENE 1'),
  block('action', 'Anna stands at the window.'),
  block('character', 'ANNA'),
  block('dialogue', 'He said he would never come back to this house.'), // 4
  block('character', 'TOM'),
  block('dialogue', 'Yes.'),
  block('newAct', 'ACT II'), // 7
  block('sceneHeading', 'SCENE 1'),
  block('character', 'ANNA'),
  block('dialogue', 'Turn off the lamp.'), // 10
  block('character', 'TOM'),
  block('dialogue', 'Yes.'), // 12
];
const doc = (content = PLAY): JSONContent => ({ type: 'doc', content });
const script = promptScript(doc());
const cue = (id: string, number: string, line: number, word: number, department: Department = 'light', more: Partial<Cue> = {}): Cue =>
  ({ id, number, department, text: '', at: placeAt(script, line, word), ...more });
const book = (cues: Cue[], more: Partial<PromptBook> = {}): PromptBook => ({ ...EMPTY_BOOK, cues, ...more });
const edited = (change: (content: JSONContent[]) => void) => {
  const content = [...PLAY];
  change(content);
  return promptScript(doc(content));
};

describe('a place in the words', () => {
  it('follows its line when lines are added above it, without asking', () => {
    const after = edited((c) => c.splice(1, 0, block('action', 'Rain.'), block('action', 'Thunder.')));
    expect(findPlace(placeAt(script, 4, 6), after)).toEqual({ line: 6, word: 6, check: false });
  });

  it('tells two lines with the same words apart by what is around them', () => {
    const after = edited((c) => c.splice(1, 0, block('action', 'Rain.')));
    expect(findPlace(placeAt(script, 12, 0), after)).toEqual({ line: 13, word: 0, check: false });
    expect(findPlace(placeAt(script, 6, 0), after)).toEqual({ line: 7, word: 0, check: false });
  });

  it('stays on its word when only the rest of the line was rewritten', () => {
    const after = edited((c) => { c[4] = block('dialogue', 'Tom swore he would never set foot in this house.'); });
    expect(findPlace(placeAt(script, 4, 4), after)).toEqual({ line: 4, word: 4, check: false });
    expect(findPlace(placeAt(script, 4, 9), after)).toEqual({ line: 4, word: 9, check: false });
  });

  it('is a guess when its word is gone', () => {
    const after = edited((c) => { c[4] = block('dialogue', 'He left.'); });
    expect(findPlace(placeAt(script, 4, 9), after)).toEqual({ line: 4, word: 1, check: true });
    const cut = edited((c) => { c.splice(3, 2); });
    expect(findPlace(placeAt(script, 4, 9), cut)?.check).toBe(true);
    expect(findPlace(placeAt(script, 4, 9), promptScript(doc([])))).toBeNull();
  });

  it('is a guess when the only line left with its words is among others', () => {
    const cut = edited((c) => c.splice(11, 2));
    expect(findPlace(placeAt(script, 12, 0), cut)).toEqual({ line: 6, word: 0, check: true });
    expect(findPlace(placeAt(script, 6, 0), cut)).toEqual({ line: 6, word: 0, check: false });
  });

  it('is kept up to date while it is certain, so a later guess lands near it', () => {
    const at = book([cue('a', '1', 4, 9, 'light', { standby: placeAt(script, 2, 0) })]);
    const added = Array.from({ length: 30 }, (_, i) => block('action', `Rain ${i}.`));
    const longer = edited((c) => c.splice(1, 0, ...added));
    const fresh = refreshPlaces(at, longer);
    expect([fresh.cues[0].at.line.index, fresh.cues[0].standby!.line.index]).toEqual([34, 32]);
    expect(refreshPlaces(fresh, longer)).toBe(fresh);
    const cut = edited((c) => c.splice(1, 4, ...added));
    expect(findPlace(at.cues[0].at, cut)).toMatchObject({ line: 4, check: true });
    expect(findPlace(fresh.cues[0].at, cut)).toMatchObject({ line: 34, check: true });
    expect(refreshPlaces(fresh, cut)).toBe(fresh);
  });

  it('works in a play with no scene headings', () => {
    const plain = promptScript(doc([block('action', 'Dark.'), block('character', 'ANNA'), block('dialogue', 'Hello.')]));
    expect(findPlace(placeAt(plain, 2, 0), plain)).toEqual({ line: 2, word: 0, check: false });
    expect(plain.scenes).toEqual(['', '', '']);
  });

  it('steps word by word over the ends of lines', () => {
    expect(stepPlace(script, { line: 4, word: 9 }, 1)).toEqual({ line: 5, word: 0 });
    expect(stepPlace(script, { line: 5, word: 0 }, -1)).toEqual({ line: 4, word: 9 });
    expect(stepPlace(script, { line: 0, word: 0 }, -1)).toEqual({ line: 0, word: 0 });
    expect(stepPlace(script, { line: 12, word: 0 }, 1)).toEqual({ line: 12, word: 0 });
  });

  it('is quoted by the words said before it', () => {
    expect(calledOn(script, { line: 4, word: 7 })).toBe('ANNA: …said he would never come back to…');
    expect(calledOn(script, { line: 2, word: 4 })).toBe('Anna stands at the window.');
  });
});

describe('cue numbers', () => {
  it('go between their neighbours without changing them', () => {
    expect([numberBetween(null, null), numberBetween(12, null), numberBetween(12, 20), numberBetween(12, 13), numberBetween(12.5, 13), numberBetween(null, 1), numberBetween(12.1, 12.2)])
      .toEqual(['1', '13', '13', '12.5', '12.7', '0.5', '12.15']);
    const marks = marksOf(book([cue('a', '1', 2, 0), cue('b', '2', 10, 0), cue('s', '7', 4, 0, 'sound')]), script);
    expect(nextNumber(marks, 'light', { line: 4, word: 3 })).toBe('1.5');
    expect(nextNumber(marks, 'light', { line: 12, word: 0 })).toBe('3');
    expect(nextNumber(marks, 'scenery', { line: 4, word: 3 })).toBe('1');
  });

  it('are never offered twice, even where the others are out of order', () => {
    const marks = marksOf(book([cue('a', '5', 2, 0), cue('b', '6', 10, 0), cue('c', '5.5', 12, 0)]), script);
    expect(nextNumber(marks, 'light', { line: 4, word: 0 })).toBe('7');
  });

  it('are pointed out when missing, taken or out of order, and when the standby comes late', () => {
    const marks = marksOf(book([
      cue('a', '3', 2, 0), cue('b', '2', 4, 0), cue('c', '', 6, 0), cue('d', '4', 10, 0), cue('e', '4', 12, 0),
      cue('s', '2', 4, 0, 'sound', { standby: placeAt(script, 10, 0) }),
    ]), script);
    expect(Object.fromEntries(cueProblems(marks))).toEqual({ b: 'order', c: 'noNumber', d: 'duplicate', e: 'duplicate', s: 'lateStandby' });
  });

  it('are given again from 1 in script order, one department at a time', () => {
    const next = renumbered(book([cue('b', '9', 10, 0), cue('a', '4', 2, 0), cue('s', '7', 4, 0, 'sound')]), script, 'light');
    expect(next.cues.map((c) => c.number)).toEqual(['2', '1', '7']);
  });
});

describe('the prompt book as saved', () => {
  it('reads back what was written, keeps what it does not know, and is null when empty', () => {
    const saved = { ...book([{ ...cue('a', '1', 4, 2, 'sound', { standby: placeAt(script, 2, 0) }), later: 1 } as Cue], { prefixes: { sound: 'SND' } }), moves: [{ id: 'm', text: 'X DSL', at: placeAt(script, 4, 0) }] };
    expect(normalizePromptBook(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    expect(normalizePromptBook(JSON.stringify(saved))).toEqual(saved);
    for (const nothing of [null, 'x', {}, EMPTY_BOOK, { cues: [{ department: 'smell', at: {} }, 4], prefixes: { light: 'LX' } }]) expect(normalizePromptBook(nothing)).toBeNull();
  });

  it('keeps a cue on a renamed character’s name', () => {
    const next = renameInPromptBook(book([cue('a', '1', 3, 0)]), 'ANNA', 'ROSE')!;
    const renamed = promptScript(doc(PLAY.map((n) => (n.type === 'character' && n.content![0].text === 'ANNA' ? block('character', 'ROSE') : n))));
    expect(findPlace(next.cues[0].at, renamed)).toEqual({ line: 3, word: 0, check: false });
    const same = book([cue('a', '1', 4, 0)]);
    expect(renameInPromptBook(same, 'ANNA', 'ROSE')).toBe(same);
  });
});

describe('the cue sheet', () => {
  const pages = PLAY.map((_, i) => (i < 7 ? '1' : '2'));
  const cues = book([
    cue('b', '2', 10, 3, 'light', { text: 'Blackout', standby: placeAt(script, 6, 0) }),
    cue('s', '1', 4, 9, 'sound', { text: 'Door slam' }),
  ], { prefixes: { sound: 'SND' }, moves: [{ id: 'm', text: 'X to window', at: placeAt(script, 4, 0) }] });
  const input = { doc: doc(), promptBook: cues, pages, characterProfiles: [], tags: [], tagCategories: [], timing: {} as never };

  it('lists the cues as they are called, with page, scene, words and standby', () => {
    expect(cueLabel(cues, cues.cues[1])).toBe('SND 1');
    expect(cueSheetReport(input).rows).toEqual([
      ['SND 1', '1', 'I-1', '', 'ANNA: …would never come back to this house.', 'Door slam'],
      ['LX 2', '2', 'II-1', '1 · TOM: Yes.', 'ANNA: Turn off the lamp.', 'Blackout'],
    ]);
  });

  it('can be one department’s', () => {
    expect(cueSheetParts(input).map((p) => p.id)).toEqual(['light', 'sound']);
    expect(cueSheetReport({ ...input, part: 'sound' }).rows).toHaveLength(1);
  });

  it('says which places to check', () => {
    const cut = { ...input, doc: doc(PLAY.map((n, i) => (i === 4 ? block('dialogue', 'He left.') : n))) };
    expect(cueSheetReport(cut).rows[0][4]).toBe('ANNA: He left. (check)');
  });

  it('has the moves in a report of their own', () => {
    expect(blockingReport(input).rows).toEqual([['1', 'I-1', 'ANNA: He…', 'X to window']]);
  });

  it('is offered in formats for the stage only', () => {
    const ids = (template: Parameters<typeof reportsFor>[1]) => reportsFor(doc(), template).map((r) => r.id);
    expect(ids(STAGE_PLAY_TEMPLATE)).toEqual(expect.arrayContaining(['cue-sheet', 'blocking']));
    expect(ids(INDUSTRY_STANDARD_TEMPLATE)).not.toContain('cue-sheet');
  });
});
