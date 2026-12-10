import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { Schema } from '@tiptap/pm/model';
import {
  baseForms, loadThesaurus, lookUp, matchCase, parseThesaurus, topSynonyms, wordAround, wordAtSelection,
} from './thesaurus';

const SAMPLE = [
  'a|felicitous|happy#1|~fortunate',
  'a|happy|~blissful|^cheerful|!unhappy',
  'v|walk|~stroll',
  'n|City#1|metropolis|urban center',
  'n|walk#1|walkway|paseo',
].join('\n');

describe('lookUp', () => {
  const th = parseThesaurus(SAMPLE);

  it('lists a word\'s meanings most common first, without the word itself', () => {
    const found = lookUp(th, 'Happy')!;
    expect(found.word).toBe('happy');
    expect(found.meanings).toEqual([
      { pos: 'adjective', synonyms: ['blissful'], related: ['cheerful'], opposites: ['unhappy'] },
      { pos: 'adjective', synonyms: ['felicitous', 'fortunate'], related: [], opposites: [] },
    ]);
  });

  it('finds an inflected word through its base form', () => {
    expect(lookUp(th, 'walked')!.word).toBe('walk');
    expect(lookUp(th, 'cities')!.meanings[0].synonyms).toEqual(['metropolis', 'urban center']);
    expect(lookUp(th, 'walking')!.meanings.map((m) => m.pos)).toEqual(['verb', 'noun']);
  });

  it('returns null for an unknown or empty word', () => {
    expect(lookUp(th, 'zzz')).toBeNull();
    expect(lookUp(th, '  ')).toBeNull();
  });

  it('takes synonyms from the most common meanings first', () => {
    expect(topSynonyms(lookUp(th, 'happy')!, 2)).toEqual(['blissful', 'felicitous']);
    expect(topSynonyms(lookUp(th, 'happy')!, 9)).toEqual(['blissful', 'felicitous', 'fortunate']);
  });
});

describe('a short list of synonyms', () => {
  const th = parseThesaurus([
    'n|walk#1|walkway|paseo|footpath|path',
    'n|walk#2|base on balls|BB',
    'v|walk#1|~stroll|~amble|~saunter|~wander',
  ].join('\n'));

  it('favours the first meanings and leaves out abbreviations and the word itself', () => {
    expect(topSynonyms(lookUp(th, 'walk')!, 7)).toEqual(['walkway', 'paseo', 'footpath', 'stroll', 'amble', 'saunter', 'base on balls']);
    expect(topSynonyms(lookUp(th, 'walk')!, 20)).not.toContain('BB');
  });
});

describe('baseForms', () => {
  it('reads -ier and -iest as -y', () => {
    expect(baseForms('happier')).toContain('happy');
    expect(baseForms('happiest')).toContain('happy');
  });

  it('undoes doubled consonants', () => {
    expect(baseForms('running')).toContain('run');
    expect(baseForms('bigger')).toContain('big');
  });
});

describe('matchCase', () => {
  it('follows the replaced word', () => {
    expect(matchCase('stroll', 'WALK')).toBe('STROLL');
    expect(matchCase('stroll', 'Walk')).toBe('Stroll');
    expect(matchCase('stroll', 'walk')).toBe('stroll');
    expect(matchCase('stroll', 'I')).toBe('Stroll');
  });
});

describe('wordAround', () => {
  it('finds the word at an offset, leaving quotes and punctuation out', () => {
    const text = "She said 'walk-on' isn't it.";
    expect(wordAround(text, 11)).toEqual([10, 17]);
    expect(wordAround(text, 21)).toEqual([19, 24]);
    expect(wordAround(text, 8)).toEqual([4, 8]);
    expect(wordAround(text, 27)).toEqual([25, 27]);
    expect(wordAround('a -- b', 3)).toBeNull();
  });
});

describe('wordAtSelection', () => {
  const schema = new Schema({ nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*' }, text: {} } });
  const doc = schema.node('doc', null, [schema.node('paragraph', null, [schema.text('He walks home.')])]);
  const at = (from: number, to = from) => EditorState.create({ doc, selection: TextSelection.create(doc, from, to) });

  it('takes the word at the cursor', () => {
    expect(wordAtSelection(at(6))).toEqual({ word: 'walks', from: 4, to: 9 });
  });

  it('takes a short selection, trimmed', () => {
    expect(wordAtSelection(at(3, 10))).toEqual({ word: 'walks', from: 4, to: 9 });
  });

  it('is null between words', () => {
    expect(wordAtSelection(at(15))).toBeNull();
  });

  it('counts a line break in a selection, so the word lands where it is', () => {
    const withBreak = new Schema({
      nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'inline*' }, text: { group: 'inline' }, hardBreak: { group: 'inline', inline: true } },
    });
    // "Go" ⏎ " walks": the selection starts on the break.
    const d = withBreak.node('doc', null, [withBreak.node('paragraph', null, [withBreak.text('Go'), withBreak.node('hardBreak'), withBreak.text(' walks')])]);
    const state = EditorState.create({ doc: d, selection: TextSelection.create(d, 3, 10) });
    expect(wordAtSelection(state)).toEqual({ word: 'walks', from: 5, to: 10 });
  });
});

describe('the bundled thesaurus', () => {
  it('carries the WordNet licence in the data the app ships, and skips it when reading', async () => {
    const { readFileSync } = await import('node:fs');
    const raw = readFileSync(new URL('../data/thesaurus/thesaurus-en.txt', import.meta.url), 'utf8');
    expect(raw.startsWith('# WordNet Release 2.1\n')).toBe(true);
    expect(raw).toContain('# Princeton University and LICENSEE agrees to preserve same.');
    expect(parseThesaurus('# a|notice|line\nv|walk|~stroll').lines).toEqual(['v|walk|~stroll']);
  });

  it('loads and knows common words', async () => {
    const th = await loadThesaurus();
    const walk = lookUp(th, 'walk')!;
    expect(walk.meanings[0].pos).toBe('noun');
    expect(walk.meanings.some((m) => m.synonyms.includes('walkway'))).toBe(true);
    // "walk" is in MyThes's list for "ambulatory", not as an adjective of its own.
    expect(walk.meanings.some((m) => m.pos === 'adjective')).toBe(false);
    expect(lookUp(th, 'strolled')!.meanings[0].synonyms).toContain('saunter');
    const quickly = lookUp(th, 'quickly')!;
    expect(quickly.meanings[0].synonyms).toEqual(['apace', 'chop-chop', 'rapidly', 'speedily']);
    expect(quickly.meanings[0].opposites).toEqual(['slowly']);
  });
});
