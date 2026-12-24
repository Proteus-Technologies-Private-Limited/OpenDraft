/** The Story Bible a project's scripts share: one list made of two, and entries moving between them. */
import { describe, it, expect } from 'vitest';
import { allEntries, moveEntry, setLinkedAcross, withoutStoryBible, type BibleLists } from './seriesBible';
import { readStoryBible, relatedEntries, type BibleEntry } from './storyBible';

const entry = (id: string, links: string[] = [], more: Partial<BibleEntry> = {}): BibleEntry => ({
  id, name: id, kind: 'item', description: '', links, characters: [], ...more,
});
const HERE = { id: 's1', title: 'Pilot' };
const linkedTo = (lists: BibleLists, id: string) => relatedEntries(allEntries(lists), id).map((e) => e.id).sort();

describe('links between the lists', () => {
  it('are kept on the script’s side, whichever way they are made', () => {
    const lists: BibleLists = { script: [entry('own')], series: [entry('shared')] };
    for (const [a, b] of [['own', 'shared'], ['shared', 'own']]) {
      const linked = setLinkedAcross(lists, a, b, true);
      expect(linked.script[0].links).toEqual(['shared']);
      expect(linked.series).toEqual(lists.series);
      expect(setLinkedAcross(linked, b, a, true)).toEqual(linked);
      expect(setLinkedAcross(linked, b, a, false)).toEqual(lists);
    }
  });

  it('survive the script being read on its own', () => {
    const [own] = readStoryBible({ entries: [entry('own', ['shared'])] });
    expect(own.links).toEqual(['shared']);
  });
});

describe('moving an entry', () => {
  const lists: BibleLists = {
    script: [entry('a', ['b', 'shared']), entry('b'), entry('c', ['a'])],
    series: [entry('shared')],
  };

  it('to the project keeps its links, none of them pointing out of the project', () => {
    const moved = moveEntry(lists, 'a', 'series', HERE);
    expect(moved.script.map((e) => e.id)).toEqual(['b', 'c']);
    expect(linkedTo(moved, 'a')).toEqual(['b', 'c', 'shared']);
    const shared = new Set(moved.series.map((e) => e.id));
    expect(moved.series.every((e) => e.links.every((l) => shared.has(l)))).toBe(true);
  });

  it('and back again gives the script what it had', () => {
    const back = moveEntry(moveEntry(lists, 'a', 'series', HERE), 'a', 'script', HERE);
    expect(back.series).toEqual(lists.series);
    expect(linkedTo(back, 'a')).toEqual(['b', 'c', 'shared']);
  });

  it('says which script a scene is in once other scripts can read it', () => {
    const script = [entry('a', [], { knownBy: [{ character: 'MAYA', sceneUid: 'u', heading: 'INT. LAB' }, { character: 'SAM' }] })];
    expect(moveEntry({ script, series: [] }, 'a', 'series', HERE).series[0].knownBy).toEqual([
      { character: 'MAYA', sceneUid: 'u', heading: 'INT. LAB', scriptId: 's1', script: 'Pilot' },
      { character: 'SAM' },
    ]);
  });

  it('shows once while it is in both', () => {
    expect(allEntries({ script: [entry('a')], series: [entry('a')] })).toHaveLength(1);
  });
});

it('other writes of the project’s properties leave the bible out', () => {
  expect(withoutStoryBible({ logline: 'x', story_bible: [] })).toEqual({ logline: 'x' });
});
