/** The manuscript reports: chapter lengths, runs of same-length sentences, and dialogue tags. */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { barShare, reportsFor, type ReportInput } from './scriptReports';
import { chapterLengthsReport, dialogueTagsReport, sameLengthRuns, sentenceRunsReport } from './manuscriptReports';
import { speechSpans, tagAfter, tagBefore, usesSingleQuotes } from './dialogueTags';
import { splitWords } from './textSegmentation';
import { MANUSCRIPT_TEMPLATE, SHORT_STORY_TEMPLATE } from '../stores/templates/manuscriptTemplate';

const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, attrs, content: [{ type: 'text', text }] });
const chapter = (title: string, attrs?: Record<string, unknown>) => T('sceneHeading', title, attrs);
const p = (text: string) => T('action', text);
const sceneBreak = T('customElement', '#', { customTypeId: 'sceneBreak' });
const input = (content: JSONContent[], more: Partial<ReportInput> = {}): ReportInput => ({
  doc: { type: 'doc', content }, characterProfiles: [], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS, ...more,
});
const IDS = ['chapter-lengths', 'sentence-runs', 'dialogue-tags'];

describe('where the manuscript reports are offered', () => {
  const ids = (template: Parameters<typeof reportsFor>[1]) => reportsFor({ type: 'doc', content: [] }, template).map((r) => r.id);

  it('lists them for prose formats only', () => {
    expect(ids(MANUSCRIPT_TEMPLATE)).toEqual(expect.arrayContaining(IDS));
    expect(ids(SHORT_STORY_TEMPLATE)).toEqual(expect.arrayContaining(IDS));
    expect(ids('industry-standard').filter((id) => IDS.includes(id))).toEqual([]);
  });
});

describe('Chapter Lengths', () => {
  const book = [
    T('action', 'For my mother.'),
    T('newAct', 'Part One'),
    chapter('One'), p('“Go home,” she said.'), sceneBreak, sceneBreak, p('He went.'), sceneBreak,
    chapter('Cut', { omitted: true }), p('Not counted at all.'),
    chapter('Two'), p('One two three four five six seven eight nine ten.'),
  ];
  const table = chapterLengthsReport(input(book));

  it('sets the chapters side by side, without headings, breaks or omitted chapters', () => {
    expect(table.columns).toEqual(['#', 'Part', 'Chapter', 'Words', 'Compared to Average', 'Dialogue', 'Scenes']);
    expect(table.rows).toEqual([
      ['', '', 'No chapter heading', 3, '', '0%', 1],
      [1, 'Part One', 'One', 6, '75%', '33%', 2],
      [2, 'Part One', 'Two', 10, '125%', '0%', 1],
    ]);
    expect(table.summary).toBe('Chapters: 2 · Words: 19 · Average: 8');
  });

  it('draws the longest chapter the longest bar', () => {
    const at = table.barColumn!;
    expect(table.columns[at]).toBe('Words');
    expect(table.rows.map((row) => barShare(table, row[at], at))).toEqual([0.3, 0.6, 1]);
    expect(barShare(table, 1, 0)).toBeNull();
  });

  it('gives the page a chapter starts on when the pages are known', () => {
    const paged = chapterLengthsReport(input([chapter('One'), p('Text.'), chapter('Two')], { pages: ['1', '1', '7'] }));
    expect(paged.rows.map((r) => r[2])).toEqual(['1', '7']);
    expect(paged.columns[paged.barColumn!]).toBe('Words');
  });

  it('counts a story without chapters as one', () => {
    expect(chapterLengthsReport(input([p('A short story.')])).rows).toEqual([[1, 'No chapter heading', 3, '100%', '0%', 1]]);
    expect(chapterLengthsReport(input([])).rows).toEqual([]);
  });
});

describe('Same-Length Sentences', () => {
  const four = 'The rain came down. The street was empty. A dog barked twice. He lit a match.';

  it('finds a run across paragraphs, with the length of each sentence', () => {
    const table = sentenceRunsReport(input([chapter('One'), p('The rain came down. The street was empty.'), p('A dog barked twice. He lit a match.')]));
    expect(table.rows).toEqual([['One', 4, '4, 4, 4, 4', four]]);
  });

  it('ends a run at dialogue, a scene break and a chapter', () => {
    const half = ['The rain came down. The street was empty.', 'A dog barked twice. He lit a match.'];
    const rows = (...between: JSONContent[]) => sentenceRunsReport(input([chapter('One'), p(half[0]), ...between, p(half[1])])).rows;
    expect(rows(p('“Who is there?” he called.'))).toEqual([]);
    expect(rows(sceneBreak)).toEqual([]);
    expect(rows(chapter('Two'))).toEqual([]);
  });

  it('reads on after a speech that ends its own sentence', () => {
    expect(sentenceRunsReport(input([p(`“Stop.” ${four}`)])).rows).toHaveLength(1);
  });

  it('allows a small difference, and shares no sentence between two runs', () => {
    const of = (...words: number[]) => sameLengthRuns(words.map((n) => ({ words: n }))).map((run) => run.map((s) => s.words));
    expect(of(10, 12, 13, 11)).toEqual([[10, 12, 13, 11]]);
    expect(of(10, 12, 14, 11)).toEqual([]);
    expect(of(30, 5, 5, 6, 5, 20, 20, 21, 22, 3)).toEqual([[5, 5, 6, 5], [20, 20, 21, 22]]);
  });
});

describe('writing without spaces between words', () => {
  const short = '雨が降った。';
  const long = '彼は古い灯台の階段をゆっくりと上りながら、二十年前の嵐の夜のことを思い出していた。';

  it('tells its sentences apart by their words, not its spaces', () => {
    expect(sentenceRunsReport(input([p(short + long + short + long + short + long)])).rows).toEqual([]);
    expect(sentenceRunsReport(input([p(short.repeat(4))])).rows).toHaveLength(1);
    const chinese = sentenceRunsReport(input([p('下雨了。他沿着旧灯塔的楼梯慢慢往上走，想起了二十年前那个暴风雨的夜晚。他停下。灯塔的灯已经二十年没有熄灭过，所以村里的人都相信它永远不会熄灭。')]));
    expect(chinese.rows).toEqual([]);
  });

  it('counts Thai, and English words among Japanese', () => {
    expect(splitWords('เขาเดินขึ้นบันไดประภาคารช้าๆ').length).toBeGreaterThan(3);
    expect(splitWords('彼はNew Yorkへ行った。')).toEqual(expect.arrayContaining(['New', 'York']));
    expect(splitWords('“Don’t go,” she said — twice.')).toHaveLength(5);
  });

  it('measures chapters by words too', () => {
    const words = chapterLengthsReport(input([chapter('一'), p(short), chapter('二'), p(long)])).rows.map((row) => row[2] as number);
    expect(words[0]).toBeGreaterThan(1);
    expect(words[1]).toBeGreaterThan(words[0] * 3);
  });
});

describe('speech', () => {
  const spoken = (text: string, single = false) => speechSpans(text, single).map((s) => text.slice(s.from, s.to));

  it('is what quotation marks hold, in any language’s', () => {
    expect(spoken('“Go,” she said. “Now.”')).toEqual(['“Go,”', '“Now.”']);
    expect(spoken('"Go," she said.')).toEqual(['"Go,"']);
    expect(spoken('„Geh“, sagte sie.')).toEqual(['„Geh“']);
    expect(spoken('« Pars », dit-elle.')).toEqual(['« Pars »']);
    expect(spoken('»Geh«, sagte sie.')).toEqual(['»Geh«']);
    expect(spoken('“A speech that goes on in the next paragraph.')).toHaveLength(1);
  });

  it('or a dash that opens the paragraph', () => {
    expect(spoken('—No sé —dijo Mara—. Vete.')).toEqual(['—No sé ', '—. Vete.']);
    expect(spoken('The house — his house — was gone.')).toEqual([]);
  });

  it('reads single quotes in a book that uses them, apostrophes aside', () => {
    expect(spoken('‘I don’t know,’ said Tom. ‘It’s the boys’ dog.’', true)).toEqual(['‘I don’t know,’', '‘It’s the boys’ dog.’']);
    expect(usesSingleQuotes(['‘Go,’ he said.', 'It was Tom’s.'])).toBe(true);
    expect(usesSingleQuotes(['“It’s ‘fine,’” he said.', 'It was Tom’s.'])).toBe(false);
  });
});

describe('Dialogue Tags', () => {
  const after = (text: string, comma = true) => { const tag = tagAfter(text, comma); return tag && [tag.verb, tag.adverb].filter(Boolean).join(' '); };

  it('finds the verb beside who speaks, either way round, with its adverb', () => {
    expect(after(' she said.')).toBe('said');
    expect(after(' said the old man softly.')).toBe('said softly');
    expect(after(' Mr. Hale quietly asked.')).toBe('asked quietly');
    expect(after(' Mara’s mother whispered, and left quickly.')).toBe('whispered');
    expect(after(' I say.')).toBe('say');
    expect(tagBefore('Mara turned and said slowly, ')).toMatchObject({ verb: 'said', adverb: 'slowly' });
  });

  it('does not take an action beside the speech for a tag', () => {
    expect(after(' Mara opened the door.', false)).toBeNull();
    expect(after(' Mara said nothing.', false)).toBeNull();
    expect(after(' He knew what she said.', false)).toBeNull();
    expect(tagBefore('He had said it. ')).toBeNull();
    const table = dialogueTagsReport(input([p('“Go.” Mara asked for the bill.')]));
    expect(table.rows).toEqual([]);
  });

  it('marks a verb nobody can speak with', () => {
    const table = dialogueTagsReport(input([chapter('One'), p('“Fine,” she shrugged.'), p('“Fine.” She shrugged.')]));
    expect(table.rows.map((r) => r.slice(0, 3))).toEqual([['shrugged', 'Not usually a speaking verb', 1]]);
  });

  it('counts them, the most used first, once for a speech the tag interrupts', () => {
    const table = dialogueTagsReport(input([
      chapter('One'), p('“I,” she said quietly, “am leaving.”'), p('“Why?” he hissed.'), p('“Because.”'),
      chapter('Two'), p('Tom said, “Stay.”'), p('He did not trust the word “trust” at all.'),
    ]));
    expect(table.rows).toEqual([
      ['said', 'Said or asked', 2, '66.7%', 'quietly', 'One', '“I,” she said quietly…'],
      ['hissed', 'Other speaking verb', 1, '33.3%', '', 'One', '“Why?” he hissed.'],
    ]);
    expect(table.summary).toBe('Paragraphs with dialogue: 4 · With a tag: 75% · Said or asked: 67% of tags · With an adverb: 1');
  });

  it('says so when the manuscript is not in English', () => {
    const table = dialogueTagsReport(input([p('« Pars », dit-elle.')], { language: 'fr' }));
    expect(table.rows).toEqual([]);
    expect(table.summary).toMatch(/English/);
  });
});
