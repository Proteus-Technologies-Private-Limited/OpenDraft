import { describe, expect, it } from 'vitest';
import {
  isPaidOff, isUnpaid, outsideSetupValue, savedStoryNotes, storyLinkLabel, storyLinks, storyLinkUpdate, storyLinkValue,
  type StoryLinkNote, type StoryScript, type StorySeries,
} from './setupPayoff';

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

describe('links between scripts of a project', () => {
  const setup = (id: string): StoryLinkNote => ({ id, content: id, storyRole: 'setup' });
  const payoff = (id: string, setupId: string, setupScriptId: string, setupScript?: string): StoryLinkNote =>
    ({ id, content: id, storyRole: 'payoff', setupId, setupScriptId, setupScript });
  const script = (id: string, notes: StoryLinkNote[] | null): StoryScript => ({ id, title: `Episode ${id}`, notes });
  const series = (openId: string, scripts: StoryScript[], incomplete = false): StorySeries => ({ openId, scripts, incomplete });

  it('pays off a setup from an earlier script, seen from both sides', () => {
    const shot = payoff('shot', 'gun', '1');
    const later = storyLinks([shot], series('2', [script('1', [setup('gun')]), script('2', [])]));
    expect(later.setupElsewhere.get('shot')).toMatchObject({ scriptId: '1', title: 'Episode 1', early: false });
    expect(later.orphanPayoffs).toEqual([]);

    const earlier = storyLinks([setup('gun'), setup('key')], series('1', [script('1', []), script('2', [shot])]));
    expect(earlier.payoffsElsewhere.get('gun')).toMatchObject([{ scriptId: '2', early: false }]);
    expect([isPaidOff(earlier, 'gun'), isPaidOff(earlier, 'key')]).toEqual([true, false]);
  });

  it('calls a setup unpaid only once every script that could pay it off is read', () => {
    const unpaid = (s?: StorySeries | null) => isUnpaid(storyLinks([setup('gun')], s), 'gun', s);
    expect(unpaid()).toBe(true);
    expect(unpaid(series('1', [script('1', []), script('2', [])]))).toBe(true);
    expect(unpaid(series('1', [script('1', []), script('2', null)], true))).toBe(false);
    expect(unpaid(null)).toBe(false);
  });

  it('notices a payoff in a script before its setup', () => {
    const links = storyLinks([payoff('shot', 'gun', '2')], series('1', [script('1', []), script('2', [setup('gun')])]));
    expect(links.setupElsewhere.get('shot')?.early).toBe(true);
  });

  it('calls a payoff an orphan only when its setup is known to be gone', () => {
    const notes = [payoff('shot', 'gun', '1')];
    const orphans = (s?: StorySeries | null) => storyLinks(notes, s).orphanPayoffs.length;
    expect(orphans(series('2', [script('1', []), script('2', [])]))).toBe(1);
    expect(orphans(series('2', [script('2', [])]))).toBe(1);
    // Not read yet, not readable, or not shared with this writer.
    expect(orphans(null)).toBe(0);
    expect(orphans(undefined)).toBe(0);
    expect(orphans(series('2', [script('1', null), script('2', [])], true))).toBe(0);
    expect(orphans(series('2', [script('2', [])], true))).toBe(0);
  });

  it('finds the setup again when a project copy gave its scripts new ids', () => {
    const copies = [script('x', [setup('gun')]), { ...script('y', [setup('gun')]), title: 'Pilot' }, script('z', [])];
    const links = storyLinks([payoff('shot', 'gun', 'old', 'Pilot')], series('z', copies));
    expect(links.setupElsewhere.get('shot')?.scriptId).toBe('y');
  });

  it('does not count a payoff in a duplicated script for the copy of its setup', () => {
    const scripts = [script('1', [setup('gun')]), script('copy', []), script('2', [payoff('shot', 'gun', '1')])];
    expect(storyLinks([setup('gun')], series('copy', scripts)).payoffsElsewhere.size).toBe(0);
  });

  it('round-trips the menu value and drops the other script when the choice changes', () => {
    const value = outsideSetupValue('a:1', 'gun');
    const fields = storyLinkUpdate(value, [{ id: 'a:1', title: 'Pilot', notes: [] }]);
    expect(fields).toEqual({ storyRole: 'payoff', setupId: 'gun', setupScriptId: 'a:1', setupScript: 'Pilot' });
    const note = { id: 'x', content: '', ...fields };
    expect(storyLinkValue(note)).toBe(value);
    expect({ ...note, ...storyLinkUpdate('payoff:key') }).toMatchObject({ setupId: 'key', setupScriptId: undefined, setupScript: undefined });
  });

  it('reads the setups and payoffs of a saved script, however its notes are kept', () => {
    const notes = [setup('gun'), { id: 'plain', content: 'x' }, null, { storyRole: 'setup' }];
    expect(savedStoryNotes({ _notes: notes }).map((n) => n.id)).toEqual(['gun']);
    expect(savedStoryNotes({ _notes: JSON.stringify(notes) }).map((n) => n.id)).toEqual(['gun']);
    expect(savedStoryNotes({ _notes: '{' })).toEqual([]);
    expect(savedStoryNotes(null)).toEqual([]);
  });
});
