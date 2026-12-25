import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import type { CharacterProfile } from '../stores/editorStore';
import type { LocationEntry } from '../services/api';
import { bookFacts, normalizeBookDetails, type BookDetails } from './bookDetails';
import { narratorCredit, type BookMetadata } from './bookMetadata';
import { scriptToBook, type Book } from './bookModel';
import { defaultCredits, narrationDocument, narrationNames, normalizeCredits, recordings } from './narrationScript';
import { jsonBlockText } from './nodeText';

const p = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, attrs, content: text ? [{ type: 'text', text }] : [] });
const novel = (...extra: JSONContent[]): Book => scriptToBook({
  type: 'doc',
  content: [
    p('newAct', 'Part One'),
    p('sceneHeading', 'Chapter One'),
    { type: 'action', content: [{ type: 'text', text: 'Siobhan met ' }, { type: 'text', text: 'Aoife', marks: [{ type: 'italic' }] }, { type: 'text', text: ' at Globex.' }] },
    p('customElement', '#', { customTypeId: 'sceneBreak' }),
    p('action', 'They left Globex for Llanfair.'),
    p('sceneHeading', 'Chapter Two'),
    p('action', 'It rained.'),
    ...extra,
  ],
}, 'The Lamp');
const metadata = (change: Partial<BookDetails> = {}): BookMetadata => {
  const facts = bookFacts(normalizeBookDetails(change));
  return { title: 'The Lamp', author: 'Ada Wren', language: 'en', facts, adviceText: '', narratorText: narratorCredit(facts.narration) };
};
const profile = (name: string, rest: Partial<CharacterProfile> = {}) => ({ name, description: '', gender: '', age: '', role: '', speechPattern: '', ...rest }) as CharacterProfile;
const place = (name: string, pronunciation?: string) => ({ id: name, name, pronunciation }) as LocationEntry;
const texts = (doc: JSONContent) => (doc.content ?? []).map((n) => jsonBlockText(n));

describe('defaultCredits', () => {
  it('names title, author and narrator at both ends, and says when a voice is not a person', () => {
    const { opening, closing } = defaultCredits(metadata({ narration: 'human', narratorName: 'Sam Reed' }), novel());
    expect(opening).toBe('The Lamp.\nWritten by Ada Wren.\nNarrated by Sam Reed.');
    expect(closing).toBe('You have been listening to The Lamp.\nWritten by Ada Wren.\nNarrated by Sam Reed.\nThe end.');
    expect(defaultCredits(metadata({ narration: 'ai', narratorName: 'Amir' }), novel()).opening).toContain('Narrated by Amir, an AI voice.');
    expect(defaultCredits(metadata({ narration: 'ai' }), novel()).opening).toContain('Narrated by an AI voice.');
    expect(defaultCredits(metadata({ narration: 'replica', narratorName: 'Sam Reed' }), novel()).opening).toContain('authorized AI replica of the voice of Sam Reed');
    expect(defaultCredits(metadata({ narration: 'human' }), novel()).opening).not.toContain('Narrated');
  });

  it('puts no full stop after a title that ends in ? or !', () => {
    const { opening, closing } = defaultCredits({ ...metadata(), title: 'Who Goes There?' }, novel());
    expect(opening.split('\n')[0]).toBe('Who Goes There?');
    expect(closing.split('\n')[0]).toBe('You have been listening to Who Goes There?');
    expect(defaultCredits({ ...metadata(), title: 'کون؟' }, novel()).opening.split('\n')[0]).toBe('کون؟');
  });

  it('does not say the end twice when the book closes with it', () => {
    expect(defaultCredits(metadata(), novel(p('endOfAct', 'THE END'))).closing).not.toContain('The end.');
  });
});

describe('recordings', () => {
  const credits = { opening: 'The Lamp.', closing: 'The end.' };

  it('makes one of each chapter between the credits, a part being read before its first chapter', () => {
    const list = recordings(novel(), credits, null);
    expect(list.map((r) => r.heading)).toEqual([[], ['Part One', 'Chapter One'], ['Chapter Two'], []]);
    expect(list[1].words).toBe(4 + 5 + 5);
  });

  it('keeps a part with no chapter after it, and leaves an emptied credit out', () => {
    const list = recordings(novel(p('newAct', 'Part Two')), { opening: ' ', closing: '' }, null);
    expect(list.map((r) => r.heading)).toEqual([['Part One', 'Chapter One'], ['Chapter Two'], ['Part Two']]);
  });

  it('reads the dedication and About the Author only when asked', () => {
    const matter = { dedication: 'For Bo', aboutAuthor: 'Ada lives by the sea.' };
    expect(recordings(novel(), credits, matter).map((r) => r.label || r.heading[0]))
      .toEqual(['Opening credits', 'Dedication', 'Part One', 'Chapter Two', 'About the Author', 'Closing credits']);
  });

  it('marks a recording longer than two hours', () => {
    const list = recordings(novel(p('sceneHeading', 'Long'), p('action', 'word '.repeat(19_000))), credits, null);
    expect(list.filter((r) => r.long).map((r) => r.heading)).toEqual([['Long']]);
  });
});

describe('narrationNames and narrationDocument', () => {
  const list = recordings(novel(), { opening: 'The Lamp.', closing: '' }, null);
  const names = narrationNames(list, {
    characters: [profile('SIOBHAN', { pronunciation: 'shiv-AWN', age: '34', description: '<p>Quick, dry</p>' }), profile('AOIFE'), profile('NOBODY', { age: '9' })],
    locations: [place('LLANFAIR', 'HLAN-vire'), place('ELSEWHERE', 'x')],
  }, 'en');

  it('takes the names the book uses, as it writes them, and lists the ones nobody can say yet', () => {
    expect(names.said).toEqual([{ name: 'Llanfair', say: 'HLAN-vire' }, { name: 'Siobhan', say: 'shiv-AWN' }]);
    expect(names.unsaid).toEqual(['Aoife', 'Globex']);
    expect(names.characters).toEqual([{ name: 'Siobhan', about: '34; Quick, dry' }]);
  });

  it('lists a first name the book uses when only the full name has a profile', () => {
    const later = recordings(novel(p('action', 'Then Siobhan left.')), { opening: '', closing: '' }, null);
    const full = narrationNames(later, { characters: [profile('SIOBHAN MURPHY', { pronunciation: 'shiv-AWN MUR-fee' })], locations: [] }, 'en');
    expect(full.said).toEqual([]);
    expect(full.unsaid).toContain('Siobhan');
  });

  it('starts a page for each recording, keeps emphasis, and brackets what is not read', () => {
    const doc = narrationDocument(metadata({ narration: 'ai', narratorName: 'Amir' }), list, names, { pronunciations: true, unsaid: true, characters: true });
    const lines = texts(doc);
    expect(lines).toContain('Narrator\'s name: Amir (AI voice)');
    expect(lines).toContain('[Opening credits]');
    expect(lines).toContain('Part One\nChapter One');
    expect(lines).toContain('[Recording 2 · Words: 14 · About 1 min]');
    expect(lines).toContain('[Siobhan: shiv-AWN; Llanfair: HLAN-vire]');
    expect(lines).toContain('[Pause]');
    expect(doc.content!.filter((n) => n.attrs?.startsNewPage)).toHaveLength(3);
    expect(JSON.stringify(doc)).toContain('{"type":"text","text":"Aoife","marks":[{"type":"italic"}]}');
  });

  it('leaves out what was not ticked', () => {
    const lines = texts(narrationDocument(metadata(), list, names, { pronunciations: false, unsaid: false, characters: false })).join('\n');
    expect(lines).not.toMatch(/shiv-AWN|Globex,|Quick/);
  });
});

it('reads any saved credits without failing', () => {
  for (const raw of [null, 'x', [], { opening: 4 }]) expect(normalizeCredits(raw)).toEqual({});
  expect(normalizeCredits({ opening: '', closing: 'Bye' })).toEqual({ opening: '', closing: 'Bye' });
});
