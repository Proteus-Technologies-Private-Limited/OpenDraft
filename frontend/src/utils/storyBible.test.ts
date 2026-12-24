import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import {
  nameMatcher, newBibleEntry, putEntry, readStoryBible, relatedEntries, removeEntry, renameBibleCharacter, scenesNaming, setLinked,
  storyBibleValue,
  type BibleEntry,
} from './storyBible';

const entry = (id: string, name: string, links: string[] = []): BibleEntry => ({ id, name, kind: 'item', description: '', links, characters: [] });

describe('reading the Story Bible', () => {
  it('keeps well-formed entries and drops the rest', () => {
    const list = readStoryBible({ entries: [
      { id: 'a', name: 'The\nAmulet', kind: 'item', description: 'Old', links: ['b', 'a', 'gone'], characters: ['maya (o.s.)', 3] },
      { id: 'b', name: 'Harbour', kind: 'spaceship' },
      { id: 'a', name: 'Duplicate' },
      { name: 'No id' },
      'junk',
    ] });
    expect(list).toEqual([
      { id: 'a', name: 'The Amulet', kind: 'item', description: 'Old', links: ['b', 'gone'], characters: ['MAYA'] },
      { id: 'b', name: 'Harbour', kind: 'other', description: '', links: [], characters: [] },
    ]);
    expect(readStoryBible(undefined)).toEqual([]);
    expect(readStoryBible({ entries: 'x' })).toEqual([]);
  });

  it('stores nothing for an empty bible', () => {
    expect(storyBibleValue([])).toBeUndefined();
    expect(storyBibleValue([entry('a', 'A')])).toEqual({ entries: [entry('a', 'A')] });
  });
});

describe('editing entries', () => {
  const list = [entry('a', 'Amulet'), entry('b', 'Harbour'), entry('c', 'Guild')];

  it('adds and replaces by id', () => {
    const fresh = newBibleEntry('  Map ', 'place');
    expect(fresh).toMatchObject({ name: 'Map', kind: 'place', links: [] });
    expect(putEntry(list, fresh)).toHaveLength(4);
    expect(putEntry(list, { ...list[1], name: 'Port' })[1].name).toBe('Port');
  });

  it('links read both ways, are kept once, and unlink from either side', () => {
    const linked = setLinked(list, 'a', 'b', true);
    expect(relatedEntries(linked, 'b').map((e) => e.id)).toEqual(['a']);
    expect(setLinked(linked, 'b', 'a', true)).toEqual(linked);
    expect(relatedEntries(setLinked(linked, 'b', 'a', false), 'a')).toEqual([]);
    expect(setLinked(list, 'a', 'a', true)).toEqual(list);
  });

  it('removing an entry removes the links to it', () => {
    const linked = setLinked(setLinked(list, 'a', 'b', true), 'c', 'b', true);
    expect(removeEntry(linked, 'b')).toEqual([entry('a', 'Amulet'), entry('c', 'Guild')]);
  });
});

describe('where an entry is named', () => {
  it('matches the whole name in any case, not inside a word', () => {
    const named = nameMatcher('Blue  Amulet');
    expect(named('She lifts the BLUE amulet.')).toBe(true);
    expect(named('The blue amulets glow.')).toBe(false);
    expect(nameMatcher('  ')('anything')).toBe(false);
    expect(nameMatcher('Ölberg')('am ölberg')).toBe(true);
  });

  it('lists the scenes whose heading or lines name it', () => {
    const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });
    const doc: JSONContent = { type: 'doc', content: [
      T('action', 'The harbour, before.'),
      T('sceneHeading', 'EXT. HARBOUR - DAY'),
      T('sceneHeading', 'INT. LAB - DAY', { sceneNumber: '7A' }),
      T('character', 'MAYA'), T('dialogue', 'Meet me at the harbour.'),
      T('sceneHeading', 'INT. CAFE - DAY'),
      T('action', 'Nothing.'),
    ] };
    expect(scenesNaming(doc, 'Harbour')).toEqual([
      { nodeIndex: 1, number: '1', heading: 'EXT. HARBOUR - DAY' },
      { nodeIndex: 2, number: '7A', heading: 'INT. LAB - DAY' },
    ]);
  });
});

describe('renaming a character', () => {
  it('moves every link to the new name, once, and leaves the list alone when none links to it', () => {
    const entries = readStoryBible({ entries: [
      { id: 'a', name: 'Ring', kind: 'item', characters: ['SAM', 'MAYA'] },
      { id: 'b', name: 'Quay', kind: 'place', characters: ['ROSA', 'SAMUEL'] },
      { id: 'c', name: 'Lore', kind: 'lore', characters: ['ROSA'] },
    ] });
    const renamed = renameBibleCharacter(entries, 'Sam', 'samuel (V.O.)');
    expect(renamed.map((e) => e.characters)).toEqual([['SAMUEL', 'MAYA'], ['ROSA', 'SAMUEL'], ['ROSA']]);
    expect(renamed[2]).toBe(entries[2]);
    expect(renameBibleCharacter(entries, 'NOBODY', 'X')).toBe(entries);
  });

  it('moves what they know with them, and keeps the record of someone already listed', () => {
    const [a, b] = readStoryBible({ entries: [
      { id: 'a', name: 'Ring', knownBy: [{ character: 'Sam', scriptId: 's1' }, { character: 'MAYA' }, { character: 'sam' }, 7] },
      { id: 'b', name: 'Quay', knownBy: [{ character: 'SAM', scriptId: 's1' }, { character: 'SAMUEL', scriptId: 's2' }] },
    ] });
    expect(a.knownBy).toEqual([{ character: 'SAM', scriptId: 's1' }, { character: 'MAYA' }]);
    const renamed = renameBibleCharacter([a, b], 'SAM', 'SAMUEL');
    expect(renamed[0].knownBy).toEqual([{ character: 'SAMUEL', scriptId: 's1' }, { character: 'MAYA' }]);
    expect(renamed[1].knownBy).toEqual([{ character: 'SAMUEL', scriptId: 's2' }]);
  });
});
