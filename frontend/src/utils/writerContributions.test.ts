import { afterEach, describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { contributionReport, traceScript, type ContributionView } from './writerContributions';
import { loadWriterDrafts, saveWriterDrafts } from './writerDrafts';

const el = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, attrs, content: [{ type: 'text', text }] });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

const kitchen = el('sceneHeading', 'INT. KITCHEN - NIGHT');
const knife = el('action', 'Maya grips the knife and waits.');
const maya = el('character', 'MAYA');
const back = el('dialogue', 'You came back for it.');
const yard = el('sceneHeading', 'EXT. YARD - DAY');
const dog = el('action', 'A dog barks twice behind the fence.');

const originsOf = async (drafts: JSONContent[], current: JSONContent) =>
  (await traceScript(drafts, current)).lines.map((l) => l.origins.join(''));

describe('where the words come from', () => {
  it('leaves what was kept to the first draft and gives new lines to the one that added them', async () => {
    expect(await originsOf([doc(kitchen, knife)], doc(kitchen, knife, yard, dog))).toEqual(['0000', '000000', '1111', '1111111']);
  });

  it('splits an edited line word by word, and ignores capitals and punctuation', async () => {
    const edited = el('action', 'maya grips the rusty knife, and waits');
    expect(await originsOf([doc(kitchen, knife)], doc(kitchen, edited))).toEqual(['0000', '0001000']);
  });

  it('counts a line rewritten until little is left as new', async () => {
    const rewritten = el('action', 'She drops the plate on purpose.');
    expect(await originsOf([doc(kitchen, knife, dog)], doc(kitchen, rewritten, dog))).toEqual(['0000', '111111', '0000000']);
  });

  it('keeps a trimmed line with the writer who wrote the longer one', async () => {
    expect(await originsOf([doc(kitchen, knife)], doc(kitchen, el('action', 'Maya waits.')))).toEqual(['0000', '00']);
  });

  it('follows a line that moved to another scene', async () => {
    expect(await originsOf([doc(kitchen, knife, yard, dog)], doc(kitchen, dog, yard, knife)))
      .toEqual(['0000', '0000000', '0000', '000000']);
  });

  it('does not take a new scene in an old place for the old scene', async () => {
    const fresh = el('action', 'Rain hammers at the window glass.');
    const { lines } = await traceScript([doc(kitchen, knife)], doc(kitchen, knife, yard, dog, kitchen, fresh));
    expect(lines.map((l) => l.firstIn)).toEqual([0, 0, 1, 1, 1, 1]);
  });

  it('gives a line cut by one writer and put back by the next to its first writer', async () => {
    expect(await originsOf([doc(kitchen, knife, dog), doc(kitchen, dog)], doc(kitchen, knife, dog))).toEqual(['0000', '000000', '0000000']);
  });

  it('gives a line changed and changed back to its first writer', async () => {
    const changed = el('action', 'Maya grips the knife and runs.');
    expect(await originsOf([doc(kitchen, knife), doc(kitchen, changed)], doc(kitchen, knife))).toEqual(['0000', '000000']);
  });

  it('reads dual dialogue line by line and leaves out the title page, notes and suggestions', async () => {
    const dual: JSONContent = { type: 'dualDialogue', content: [
      { type: 'dualDialogueColumn', content: [maya, back] },
      { type: 'dualDialogueColumn', content: [el('character', 'TOM'), el('dialogue', 'No.')] },
    ] };
    const suggested: JSONContent = { type: 'text', text: ' Slowly.', marks: [{ type: 'suggestionInsert' }] };
    const current = doc(el('titlePage', 'My Script'), el('note', 'fix this'), kitchen, { ...knife, content: [...knife.content!, suggested] }, dual);
    const { lines } = await traceScript([doc(kitchen, knife, maya, back)], current);
    expect(lines.map((l) => l.text)).toEqual(['INT. KITCHEN - NIGHT', 'Maya grips the knife and waits.', 'MAYA', 'You came back for it.', 'TOM', 'No.']);
    expect(lines.map((l) => l.firstIn)).toEqual([0, 0, 0, 0, 1, 1]);
  });
});

describe('a paragraph split or joined', () => {
  const sentences = [
    'Maya crosses the empty kitchen and lifts the kettle from the cold stove.',
    'Rain runs down the window behind her while the radio mutters about floods.',
    'She counts nine cups on the shelf although there should be ten of them.',
    'Upstairs a floorboard gives and somebody very carefully does not breathe out again.',
  ];
  const action = (...parts: string[]) => el('action', parts.join(' '));
  const outside = [kitchen, dog];
  /** How many words count for each draft, headings and the dog left out. */
  const counted = async (drafts: JSONContent[], current: JSONContent) => {
    const counts = Array<number>(drafts.length + 1).fill(0);
    for (const line of (await traceScript(drafts, current)).lines) {
      if (line.type !== 'sceneHeading' && line.text !== 'A dog barks twice behind the fence.') line.origins.forEach((o) => { counts[o]++; });
    }
    return counts;
  };
  const words = sentences.join(' ').split(' ').length;
  const [a, b, c, d] = sentences;
  const splits: Array<[number, JSONContent[]]> = [
    [2, [action(a, b), action(c, d)]],
    [3, [action(a), action(b, c), action(d)]],
    [4, [action(a), action(b), action(c), action(d)]],
  ];
  const whole = action(...sentences);

  it.each(splits)('stays the first writer’s when split into %i', async (_, parts) => {
    expect(await counted([doc(...outside, whole)], doc(...outside, ...parts))).toEqual([words, 0]);
    expect(await counted([doc(kitchen, whole, dog)], doc(kitchen, ...parts, dog))).toEqual([words, 0]);
  });

  it.each(splits)('stays the first writer’s when joined from %i', async (_, parts) => {
    expect(await counted([doc(...outside, ...parts)], doc(...outside, whole))).toEqual([words, 0]);
    expect(await counted([doc(kitchen, ...parts, dog)], doc(kitchen, whole, dog))).toEqual([words, 0]);
  });

  it('is followed through several drafts, split, moved and joined again', async () => {
    const drafts = [doc(kitchen, whole, yard, dog), doc(kitchen, ...splits[2][1], yard, dog)];
    expect(await counted(drafts, doc(kitchen, yard, dog, ...splits[0][1]))).toEqual([words, 0, 0]);
    expect(await counted(drafts, doc(kitchen, whole, yard, dog))).toEqual([words, 0, 0]);
  });

  it('gives only the words added while splitting or joining to the second writer', async () => {
    const parts = [action(a, b), action('Silence.', c, d)];
    expect(await counted([doc(kitchen, whole, dog)], doc(kitchen, ...parts, dog))).toEqual([words, 1]);
    expect(await counted([doc(kitchen, action(a), action(b), dog)], doc(kitchen, action(a, 'Silence.', b), dog)))
      .toEqual([a.split(' ').length + b.split(' ').length, 1]);
  });

  it('follows a speech broken by a new action line, down to its short end', async () => {
    const speech = 'I never asked you to come all the way out here. Go home.';
    const broken = [maya, el('dialogue', 'I never asked you to come all the way out here.'), el('action', 'Tom laughs.'), maya, el('dialogue', 'Go home.')];
    expect(await counted([doc(kitchen, maya, el('dialogue', speech), dog)], doc(kitchen, ...broken, dog)))
      .toEqual([1 + speech.split(' ').length, 2 + 1]);
  });

  it('follows a sentence that went from one paragraph into the next', async () => {
    expect(await counted([doc(kitchen, action(a, b), action(c, d), dog)], doc(kitchen, action(a), action(b, c, d), dog))).toEqual([words, 0]);
  });

  it('does not take a new line for part of an old one over a few shared words', async () => {
    const fresh = action('She counts nine cups and throws every last one at Tom.');
    expect(await counted([doc(kitchen, whole, dog)], doc(kitchen, fresh, dog))).toEqual([0, 11]);
  });

  it('counts a paragraph pasted a second time for whoever pasted it', async () => {
    expect(await counted([doc(kitchen, whole, dog)], doc(kitchen, whole, dog, whole))).toEqual([words, words]);
  });
});

describe('who started a scene', () => {
  const heading = async (drafts: JSONContent[], current: JSONContent) => (await traceScript(drafts, current)).lines[0];
  const fresh = el('action', 'Rain hammers at the window glass.');

  it('is the writer of the new scene when one of the same shape replaced it', async () => {
    const { firstIn, origins } = await heading([doc(kitchen, knife, yard, dog)], doc(kitchen, fresh, yard, dog));
    expect([firstIn, origins.join('')]).toEqual([1, '1111']);
  });

  it('is still the first writer while a line of theirs is left', async () => {
    expect((await heading([doc(kitchen, knife, dog)], doc(kitchen, knife, fresh))).firstIn).toBe(0);
  });

  it('is the writer who put the heading down, when nothing was under it yet', async () => {
    expect((await heading([doc(kitchen)], doc(kitchen, fresh))).firstIn).toBe(0);
  });
});

describe('the report', () => {
  const first = doc(kitchen, knife, maya, back);
  const second = doc(kitchen, knife, maya, back, yard, dog);
  const now = doc(kitchen, knife, maya, back, yard, dog, el('character', 'TOM'), el('dialogue', 'Nobody asked you.'));
  const report = async (view: ContributionView, writers: string[]) =>
    contributionReport(await traceScript([first, second], now), ['Blue', 'Pink', 'Now'].map((name, i) => ({ name, writer: writers[i] })), view);

  it('adds up each writer, most words first', async () => {
    const { rows } = await report('writers', ['Ana', 'Ben', 'Cy']);
    expect(rows).toEqual([
      ['Ana', 'Blue', 15, '51.7%', 5, '62.5%', 10, 1, 1],
      ['Ben', 'Pink', 11, '37.9%', 0, '0%', 11, 1, 0],
      ['Cy', 'Now', 3, '10.3%', 3, '37.5%', 0, 0, 1],
    ]);
  });

  it('counts two drafts by one writer together, however the name is written', async () => {
    const { rows } = await report('writers', ['Ana', 'Ben', ' ana ']);
    expect(rows.map((row) => row.slice(0, 3))).toEqual([['Ana', 'Blue, Now', 18], ['Ben', 'Pink', 11]]);
  });

  it('keeps unnamed drafts apart', async () => {
    const { rows } = await report('writers', ['', '', '']);
    expect(rows.map((row) => row[0])).toEqual(['Writer of Blue', 'Writer of Pink', 'Writer of Now']);
  });

  it('lists the scenes with who started each', async () => {
    const { rows } = await report('scenes', ['Ana', 'Ben', 'Cy']);
    expect(rows).toEqual([
      ['1', 'INT. KITCHEN - NIGHT', 'Ana', 15, '100%', '0%', '0%'],
      ['2', 'EXT. YARD - DAY', 'Ben', 14, '0%', '78.6%', '21.4%'],
    ]);
  });

  it('lists the characters by their dialogue with who introduced each', async () => {
    const { rows } = await report('characters', ['Ana', 'Ben', 'Cy']);
    expect(rows).toEqual([['MAYA', 'Ana', 5, '100%', '0%', '0%'], ['TOM', 'Cy', 3, '0%', '0%', '100%']]);
  });

  it.each(['writers', 'scenes', 'characters'] as const)('says under the %s what was compared and what it cannot tell', async (view) => {
    const { notes } = await report(view, ['Ana', '', 'Cy']);
    expect(notes).toHaveLength(5);
    expect(notes?.slice(1, 4)).toEqual(['1. Blue — Ana', '2. Pink — Writer of Pink', '3. Now — Cy']);
    expect(notes?.[4]).toMatch(/typed in and have not been checked/);
  });

  it('is all the script’s own when nothing is compared', async () => {
    const script = await traceScript([], now);
    expect(contributionReport(script, [{ name: 'Now', writer: 'Cy' }], 'writers').rows[0].slice(0, 4)).toEqual(['Cy', 'Now', 29, '100%']);
    expect(contributionReport(await traceScript([], doc()), [{ name: 'Now', writer: 'Cy' }], 'scenes').rows).toEqual([]);
  });
});

describe('the drafts remembered', () => {
  afterEach(() => localStorage.clear());

  it('come back for the same script, and only that one', () => {
    const value = { writer: 'Cy', drafts: [{ kind: 'version' as const, id: 'abc', name: 'Blue', writer: 'Ana' }] };
    saveWriterDrafts('one', value);
    expect(loadWriterDrafts('one')).toEqual(value);
    expect(loadWriterDrafts('two')).toEqual({ writer: '', drafts: [] });
    expect(loadWriterDrafts(null)).toEqual({ writer: '', drafts: [] });
  });

  it('are left out where the stored value is damaged', () => {
    localStorage.setItem('opendraft:writerDrafts', JSON.stringify({ one: { drafts: [null, { kind: 'x', id: '1' }, { kind: 'draft', id: 'd' }] } }));
    expect(loadWriterDrafts('one')).toEqual({ writer: '', drafts: [{ kind: 'draft', id: 'd', name: '', writer: '' }] });
    localStorage.setItem('opendraft:writerDrafts', '{oops');
    expect(loadWriterDrafts('one').drafts).toEqual([]);
  });
});
