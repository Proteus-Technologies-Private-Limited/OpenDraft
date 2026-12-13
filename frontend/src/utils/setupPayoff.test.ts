import { describe, expect, it } from 'vitest';
import { storyLinkLabel, storyLinks, storyLinkUpdate, storyLinkValue, type StoryLinkNote } from './setupPayoff';

describe('setup and payoff links', () => {
  it('groups payoffs under their setups and keeps the rest as orphans', () => {
    const notes: StoryLinkNote[] = [
      { id: 'a', content: '', storyRole: 'setup' },
      { id: 'b', content: '', storyRole: 'payoff', setupId: 'a' },
      { id: 'c', content: '', storyRole: 'payoff', setupId: 'a' },
      { id: 'd', content: '', storyRole: 'payoff', setupId: 'e' },
      { id: 'e', content: '' },
      { id: 'f', content: '', storyRole: 'payoff' },
    ];
    const links = storyLinks(notes);
    expect(links.setups.map(n => n.id)).toEqual(['a']);
    expect(links.payoffsOf.get('a')!.map(n => n.id)).toEqual(['b', 'c']);
    expect(links.orphanPayoffs.map(n => n.id)).toEqual(['d', 'f']);
  });
  it('round-trips the Notes panel menu values', () => {
    for (const value of ['', 'setup', 'payoff', 'payoff:a']) expect(storyLinkValue({ id: 'x', content: '', ...storyLinkUpdate(value) })).toBe(value);
    expect(storyLinkUpdate('')).toEqual({ storyRole: undefined, setupId: undefined });
  });
  it('labels a note by its marked text, else its words', () => {
    expect(storyLinkLabel({ id: 'x', content: 'Note', anchorText: ' the  gun ' })).toBe('the gun');
    expect(storyLinkLabel({ id: 'x', content: ' Plant\nit ', anchorText: '' })).toBe('Plant it');
  });
});
