import { describe, expect, it } from 'vitest';
import story from '../locales/en/story.json';
import fr from '../locales/fr/story.json';
import { INTERVIEW_SETS, addQuestions, missingQuestions } from './characterInterview';

type Texts = Record<string, string>;
const questionsOf = (set: { questions: string[] }, texts: Texts = story.characters.interview.question) =>
  set.questions.map((q) => texts[q]);
const basics = questionsOf(INTERVIEW_SETS[0]);

describe('character interview', () => {
  it('has a name for every set and no question twice', () => {
    const names: Texts = story.characters.interview.set;
    for (const set of INTERVIEW_SETS) expect(names[set.id]).toBeTruthy();
    const all = INTERVIEW_SETS.flatMap((set) => questionsOf(set));
    expect(all.every(Boolean)).toBe(true);
    expect(new Set(all).size).toBe(Object.keys(story.characters.interview.question).length);
  });

  it('starts an interview with each question in bold and a line to answer on', () => {
    const html = addQuestions('', basics);
    expect(html.startsWith(`<div><b>${basics[0]}</b></div><div><br></div>`)).toBe(true);
    expect(html.match(/<b>/g)).toHaveLength(5);
    expect(addQuestions('<div><br></div>', basics)).toBe(html);
  });

  it('adds after what is written, and only the questions that are not there', () => {
    const written = `<div><b>${basics[2]}</b></div><div>Up at five, every day.</div>`;
    const html = addQuestions(written, basics);
    expect(html.startsWith(written)).toBe(true);
    expect(html.match(/<b>/g)).toHaveLength(5);
    expect(missingQuestions(html, basics)).toEqual([]);
    expect(addQuestions(html, basics)).toBe(html);
  });

  it('knows a French question again once the browser has written its no-break space as an entity', () => {
    const questions = questionsOf(INTERVIEW_SETS[0], fr.characters.interview.question);
    expect(questions[0]).toContain('\u00a0?');
    expect(missingQuestions(addQuestions('', questions).replace(/\u00a0/g, '&nbsp;'), questions)).toEqual([]);
  });

  it('writes a question with markup characters as text', () => {
    const html = addQuestions('', ['Love & <war>?']);
    expect(html).toContain('<b>Love &amp; &lt;war&gt;?</b>');
    expect(missingQuestions(html, ['Love & <war>?'])).toEqual([]);
  });
  it('treats an interview that is not text as empty instead of throwing', () => {
    expect(missingQuestions(42, ['Q?'])).toEqual(['Q?']);
    expect(addQuestions({ html: 1 }, ['Q?'])).toContain('<b>Q?</b>');
  });
});
