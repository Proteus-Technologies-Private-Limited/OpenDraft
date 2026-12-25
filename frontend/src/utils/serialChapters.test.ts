import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import type { JSONContent } from '@tiptap/core';
import { scriptToBook } from './bookModel';
import { serialPack } from './serialPack';
import {
  chapterHtml, chapterText, lengthProblem, normalizeSerialSettings, postedStates, rebaseSerialSettings, releaseDates, serialChapters,
  withPosted, withPostedUpdate, type SerialSchedule,
} from './serialChapters';
import { dayKey } from './writingGoals';

const el = (type: string, text: string, marks: string[] = []): JSONContent =>
  ({ type, content: [{ type: 'text', text, ...(marks.length ? { marks: marks.map((m) => ({ type: m })) } : {}) }] });
const brk: JSONContent = { type: 'customElement', attrs: { customTypeId: 'sceneBreak' }, content: [{ type: 'text', text: '#' }] };
const read = (...content: JSONContent[]) => serialChapters(scriptToBook({ type: 'doc', content }, 'The Lamp'));
const novel = (second = 'Two text.') => read(
  el('action', 'Prologue text.'),
  el('newAct', 'Part One'),
  el('sceneHeading', 'One & Only'), el('action', 'Slanted', ['italic']), brk, el('action', 'Lined', ['underline']),
  el('sceneHeading', 'Not written yet'),
  el('sceneHeading', 'Two'), el('action', second),
  el('sceneHeading', 'Three'), el('action', 'Three text.'),
);
const schedule = (over: Partial<SerialSchedule> = {}): SerialSchedule => ({ next: '2026-12-28', everyDays: 7, posted: [], ...over });
const days = (chapters: ReturnType<typeof novel>, s: SerialSchedule) =>
  releaseDates(postedStates(chapters, s.posted), s).map((d) => d && dayKey(d));

describe('serialChapters', () => {
  it('lists the chapters with text, the part on the one that opens it, and prose before the first under the book title', () => {
    expect(novel().map((c) => [c.number, c.title, c.part, c.words])).toEqual([
      [1, 'The Lamp', '', 2], [2, 'One & Only', 'Part One', 2], [3, 'Two', '', 2], [4, 'Three', '', 2],
    ]);
  });

  it('writes what the site keeps: underline is italic on Substack, which has none', () => {
    const chapter = novel()[1];
    expect(chapterHtml(chapter, 'substack')).toBe(
      '<h2>Part One</h2>\n<p><em>Slanted</em></p>\n<p style="text-align: center">* * *</p>\n<p><em>Lined</em></p>');
    expect(chapterHtml(chapter, 'royalroad')).toContain('<p><u>Lined</u></p>');
  });

  it('puts notes around the chapter, escaped, only when asked', () => {
    const notes = { before: 'Hi <all>', after: 'Next\n\nweek' };
    const html = chapterHtml(novel()[2], 'substack', notes);
    expect(html).toBe('<p><em>Hi &lt;all&gt;</em></p>\n<hr>\n<p>Two text.</p>\n<hr>\n<p><em>Next</em></p>\n<p><em>week</em></p>');
    expect(chapterText(novel()[2], notes)).toBe('Hi <all>\n\n---\n\nTwo text.\n\n---\n\nNext\n\nweek');
  });

  it('marks right-to-left text', () => {
    expect(chapterHtml(read(el('sceneHeading', 'פרק'), el('action', 'שלום'))[0], 'substack')).toBe('<p dir="rtl">שלום</p>');
  });

  it("checks a chapter against Royal Road's lengths only for Royal Road", () => {
    const [short, fine, long] = read(
      el('sceneHeading', 'A'), el('action', 'x'.repeat(499)), el('sceneHeading', 'B'), el('action', 'x'.repeat(500)),
      el('sceneHeading', 'C'), el('action', 'word '.repeat(10_001)),
    );
    expect([short, fine, long].map((c) => lengthProblem(c, 'royalroad'))).toEqual(['short', null, 'long']);
    expect(lengthProblem(short, 'substack')).toBeNull();
  });
});

describe('the schedule', () => {
  it('dates the chapters still to post, across a month and a clock change', () => {
    expect(days(novel(), schedule())).toEqual(['2026-12-28', '2027-01-04', '2027-01-11', '2027-01-18']);
    expect(days(novel(), schedule({ next: '2027-03-27', everyDays: 1 }))).toEqual(['2027-03-27', '2027-03-28', '2027-03-29', '2027-03-30']);
    expect(days(novel(), schedule({ next: '' }))).toEqual([null, null, null, null]);
  });

  it('keeps the later dates when the next chapter is posted, and puts them back when that is undone', () => {
    const start = schedule();
    const posted = withPosted(novel(), start, 0, true);
    expect(days(novel(), posted)).toEqual([null, '2027-01-04', '2027-01-11', '2027-01-18']);
    expect(withPosted(novel(), posted, 0, false)).toEqual(start);
  });

  it('does not move the next release when a later chapter is posted early', () => {
    expect(withPosted(novel(), schedule(), 2, true).next).toBe('2026-12-28');
  });

  it('sees a rewritten chapter as changed until it is updated on the site', () => {
    const posted = withPosted(novel(), schedule(), 2, true);
    const rewritten = novel('Two rewritten.');
    expect(postedStates(rewritten, posted.posted)).toEqual(['no', 'no', 'changed', 'no']);
    expect(postedStates(rewritten, withPostedUpdate(rewritten, posted, 2).posted)[2]).toBe('yes');
  });

  const numbered = (...texts: string[]) => read(...texts.flatMap((text, i) => [el('sceneHeading', `Chapter ${i + 1}`), el('action', text)]));
  const allPosted = (chapters: ReturnType<typeof numbered>) =>
    chapters.reduce((s, _, i) => withPosted(chapters, s, i, true), schedule());

  it('keeps a renamed chapter posted, as changed, with the later dates where they were', () => {
    const before = read(el('sceneHeading', 'One'), el('action', 'a'), el('sceneHeading', 'Two'), el('action', 'b'));
    const after = read(el('sceneHeading', 'The Keeper'), el('action', 'a'), el('sceneHeading', 'Two'), el('action', 'b'));
    const posted = withPosted(before, schedule(), 0, true);
    expect(postedStates(after, posted.posted)).toEqual(['changed', 'no']);
    expect(days(after, posted)).toEqual([null, '2027-01-04']);
  });

  it('gives a new chapter its own place when the ones after it are renumbered', () => {
    const posted = allPosted(numbered('a', 'b', 'c'));
    expect(postedStates(numbered('a', 'new', 'b', 'c'), posted.posted)).toEqual(['yes', 'no', 'changed', 'changed']);
  });

  it('sees a chapter whose part heading changed as changed', () => {
    const part = (name: string) => read(el('newAct', name), el('sceneHeading', 'One'), el('action', 'a'));
    expect(postedStates(part('Part II'), withPosted(part('Part I'), schedule(), 0, true).posted)).toEqual(['changed']);
  });

  it('tells chapters with the same title apart', () => {
    const twins = read(el('sceneHeading', 'Interlude'), el('action', 'a'), el('sceneHeading', 'Interlude'), el('action', 'b'));
    expect(postedStates(twins, withPosted(twins, schedule(), 1, true).posted)).toEqual(['no', 'yes']);
  });
});

describe('normalizeSerialSettings', () => {
  it('replaces anything unusable with the defaults', () => {
    const empty = { next: '', everyDays: 7, posted: [] };
    expect(normalizeSerialSettings('junk')).toEqual({
      site: 'substack', notes: { before: '', after: '' }, schedules: { substack: empty, royalroad: empty },
    });
    expect(normalizeSerialSettings({ site: 'x', schedules: { substack: { next: '2026-02-31', everyDays: -3, posted: [null, { title: 1 }] } } }).schedules.substack)
      .toEqual({ ...empty, posted: [{ title: '', part: '', fingerprint: '' }] });
  });
});

describe('rebaseSerialSettings', () => {
  const at = (before: string, next: string) => normalizeSerialSettings({ notes: { before }, schedules: { substack: { next } } });

  it('changes nothing a collaborator changed when nothing was changed here', () => {
    expect(rebaseSerialSettings(at('Old', ''), at('Old', ''), at('Theirs', '2027-01-01'))).toEqual(at('Theirs', '2027-01-01'));
  });

  it('puts what was changed here over the rest', () => {
    expect(rebaseSerialSettings(at('Old', ''), at('Mine', ''), at('Old', '2027-01-01'))).toEqual(at('Mine', '2027-01-01'));
  });
});

describe('serialPack', () => {
  const labels = {
    columns: { chapter: 'Chapitre', title: 'Titre', words: 'Mots', date: 'Parution', file: 'Fichier' },
    noteBefore: 'Note avant', noteAfter: 'Note après',
  };
  const settings = (site: 'substack' | 'royalroad') => ({
    site, notes: { before: 'Welcome.', after: '' },
    schedules: { substack: withPosted(novel(), schedule(), 0, true), royalroad: schedule() },
  });
  const open = async (site: 'substack' | 'royalroad') => JSZip.loadAsync(await serialPack(novel(), settings(site), 'en', labels));

  it('holds the chapters still to post and their schedule', async () => {
    const zip = await open('substack');
    expect(Object.keys(zip.files)).toEqual(['02 - One & Only.html', '03 - Two.html', '04 - Three.html', 'Schedule.csv']);
    expect(await zip.file('03 - Two.html')!.async('string')).toContain('<p><em>Welcome.</em></p>');
    const rows = (await zip.file('Schedule.csv')!.async('string')).split('\r\n');
    expect(rows[0]).toBe('\uFEFFChapitre,Titre,Mots,Parution,Fichier');
    expect(rows[1]).toBe('2,One & Only,2,2027-01-04,02 - One & Only.html');
  });

  it("gives Royal Road's notes a file of their own", async () => {
    const zip = await open('royalroad');
    expect(await zip.file('03 - Two.html')!.async('string')).not.toContain('Welcome.');
    expect(await zip.file('Note avant.html')!.async('string')).toContain('<p>Welcome.</p>');
    expect(zip.file('Note après.html')).toBeNull();
  });
});
