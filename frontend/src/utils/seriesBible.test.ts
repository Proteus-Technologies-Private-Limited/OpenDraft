/** The Story Bible a project's scripts share: one list made of two (services/moveBibleEntry moves between them). */
import { describe, it, expect } from 'vitest';
import { allEntries, setLinkedAcross, setLinkNoteAcross, withoutStoryBible, type BibleLists } from './seriesBible';
import { linkNote, readStoryBible, type BibleEntry } from './storyBible';

const entry = (id: string, links: string[] = [], more: Partial<BibleEntry> = {}): BibleEntry => ({
  id, name: id, kind: 'item', description: '', links, characters: [], ...more,
});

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

describe('notes on links between the lists', () => {
  const linked = setLinkedAcross({ script: [entry('own')], series: [entry('shared')] }, 'shared', 'own', true);

  it('are kept with the link, whichever entry they are written on, and go when it does', () => {
    for (const [a, b] of [['own', 'shared'], ['shared', 'own']]) {
      const noted = setLinkNoteAcross(linked, a, b, 'hides');
      expect(noted.script[0].linkNotes).toEqual({ shared: 'hides' });
      expect(noted.series).toEqual(linked.series);
      expect(linkNote(allEntries(noted), b, a)).toBe('hides');
      expect(setLinkedAcross(noted, b, a, false).script[0]).not.toHaveProperty('linkNotes');
    }
  });

  it('survive the script being read on its own', () => {
    expect(readStoryBible({ entries: setLinkNoteAcross(linked, 'own', 'shared', 'hides').script })[0].linkNotes).toEqual({ shared: 'hides' });
  });
});

it('shows an entry in both lists once, as the shared one', () => {
  expect(allEntries({ script: [entry('a')], series: [entry('a', [], { description: 'shared' })] }).map((e) => e.description)).toEqual(['shared']);
});

it('other writes of the project’s properties leave the bible out', () => {
  expect(withoutStoryBible({ logline: 'x', story_bible: [] })).toEqual({ logline: 'x' });
});
