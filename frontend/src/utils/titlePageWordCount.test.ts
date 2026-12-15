import { describe, it, expect } from 'vitest';
import { EditorState } from '@tiptap/pm/state';
import { testSchema } from '../test/screenplaySchema';
import { bodyWordCount, formatWordCount, roundWordCount, withWordCount } from './titlePageWordCount';
import { titlePageWordCountJSON, wordCountUpdate } from '../editor/extensions/TitlePage';

const s = testSchema;
const tp = (field: string, text = '', attrs: Record<string, unknown> = {}) =>
  s.nodes.titlePage.create({ field, ...attrs }, text ? s.text(text) : null);
const action = (text: string) => s.nodes.action.create(null, s.text(text));
const words = (n: number) => Array.from({ length: n }, () => 'word').join(' ');

describe('the title page word count', () => {
  it('counts the printed body only: not the title page, not notes', () => {
    const doc = s.nodes.doc.create(null, [
      tp('title', 'A Long Title Of Many Words', { tpTitle: 'A Long Title Of Many Words' }),
      tp('wordCount', 'about 0 words'),
      action('One two three.'),
      s.nodes.note.create(null, s.text('not counted at all')),
      action('Four five.'),
    ]);
    expect(bodyWordCount(doc)).toBe(5);
  });

  it('rounds short fiction to the hundred and a novel to the thousand', () => {
    expect(roundWordCount(0)).toBe(0);
    expect(roundWordCount(30)).toBe(100);
    expect(roundWordCount(4_349)).toBe(4_300);
    expect(roundWordCount(85_499)).toBe(85_000);
    expect(roundWordCount(85_500)).toBe(86_000);
  });

  it('changes only the number, grouped as the line already groups it', () => {
    expect(withWordCount('about 85,000 words', 86_000)).toBe('about 86,000 words');
    expect(withWordCount('environ 85 000 mots', 1_200)).toBe('environ 1 200 mots');
    // Indian grouping, as Hindi, Bengali and Tamil interfaces write it.
    expect(withWordCount('लगभग 1,50,000 शब्द', 151_000)).toBe('लगभग 1,51,000 शब्द');
    expect(withWordCount('लगभग 1,50,000 शब्द', 12_50_000)).toBe('लगभग 12,50,000 शब्द');
    expect(withWordCount(withWordCount('about 1,50,000 words', 151_000), 152_000)).toBe('about 1,52,000 words');
    expect(withWordCount('ca. 900 Wörter', 1_000)).toBe('ca. 1,000 Wörter');
    expect(withWordCount('word count to follow', 1_000)).toBe('word count to follow');
  });

  it('writes the count in Western digits so it can be found again', () => {
    expect(formatWordCount(85_000, 'en')).toBe('85,000');
    expect(withWordCount(`about ${formatWordCount(85_000, 'ar')} words`, 1_000)).toMatch(/1.000/);
  });

  it('brings the line and the title node copy up to date, and leaves a current page alone', () => {
    const doc = s.nodes.doc.create(null, [
      tp('title', 'Beacon', { tpTitle: 'Beacon', tpWordCount: 'about 100 words' }),
      tp('wordCount', 'about 100 words'),
      action(words(450)),
    ]);
    const tr = wordCountUpdate(EditorState.create({ schema: s, doc }));
    expect(tr).not.toBeNull();
    const next = tr!.doc;
    expect(next.child(1).textContent).toBe('about 500 words');
    expect(next.child(0).attrs.tpWordCount).toBe('about 500 words');
    expect(wordCountUpdate(EditorState.create({ schema: s, doc: next }))).toBeNull();
  });

  it('does nothing on a page without a word count', () => {
    const doc = s.nodes.doc.create(null, [tp('title', 'Beacon', { tpTitle: 'Beacon' }), action(words(10))]);
    expect(wordCountUpdate(EditorState.create({ schema: s, doc }))).toBeNull();
  });
});

describe('titlePageWordCountJSON', () => {
  it('exports the count as it stands, without changing the editor', () => {
    const doc = s.nodes.doc.create(null, [tp('wordCount', 'about 0 words'), action(words(250))]);
    const state = EditorState.create({ schema: s, doc });
    const json = titlePageWordCountJSON(state) as { content: Array<{ content?: Array<{ text: string }> }> };
    expect(json.content[0].content?.[0].text).toBe('about 300 words');
    expect(state.doc.firstChild?.textContent).toBe('about 0 words');
  });
});
