import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { SERIES_REPORTS, type Episode } from './seriesReports';
import { seriesSetupsReport } from './seriesSetupsReport';
import type { StoryLinkNote } from './setupPayoff';

/** One scene per marked note, in order; `loose` notes have no text in the script. */
const episode = (id: string, title: string, notes: StoryLinkNote[], loose: StoryLinkNote[] = []): Episode => ({
  id, title, timing: DEFAULT_TIMING_OPTIONS,
  doc: {
    type: 'doc',
    content: notes.flatMap((n): JSONContent[] => [
      { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. ROOM - DAY' }] },
      { type: 'action', content: [{ type: 'text', text: n.content, marks: [{ type: 'scriptNote', attrs: { noteId: n.id } }] }] },
    ]),
    _notes: [...loose, ...notes],
  } as JSONContent,
});
const setup = (id: string, content: string): StoryLinkNote => ({ id, content, storyRole: 'setup' });
const payoff = (id: string, content: string, setupId?: string, setupScriptId?: string): StoryLinkNote =>
  ({ id, content, storyRole: 'payoff', setupId, setupScriptId });

describe('setups and payoffs across a series', () => {
  it('lists each setup with every payoff, then payoffs with no setup', () => {
    const table = seriesSetupsReport([
      episode('1', 'Pilot', [setup('gun', 'A gun'), setup('key', 'A key'), payoff('open', 'Unlocks it', 'key')]),
      episode('2', 'Two', [payoff('stray', 'Huh'), payoff('shot', 'Bang', 'gun', '1'), setup('scar', 'A scar')], [payoff('lost', 'Cut line', 'gun', '1')]),
      episode('3', 'Three', [payoff('again', 'Bang again', 'gun', '1'), payoff('gone', 'What?', 'deleted', '1')]),
    ]);
    expect(table.rows).toEqual([
      ['A gun', 'Pilot', '1', 'Bang', 'Two', '2', ''],
      ['A gun', 'Pilot', '1', 'Cut line', 'Two', '', ''],
      ['A gun', 'Pilot', '1', 'Bang again', 'Three', '1', ''],
      ['A key', 'Pilot', '2', 'Unlocks it', 'Pilot', '3', ''],
      ['A scar', 'Two', '3', '', '', '', 'No payoff'],
      ['', '', '', 'Huh', 'Two', '1', 'No setup'],
      ['', '', '', 'What?', 'Three', '2', 'No setup'],
    ]);
    expect(table.columns).toHaveLength(7);
    expect(table.summary).toBe('Setups: 3 · No payoff: 1 · Paid off in another episode: 3');
  });

  it('says when a payoff comes before its setup, in one script or across two', () => {
    const table = seriesSetupsReport([
      episode('1', 'Pilot', [payoff('shot', 'Bang', 'gun', '2'), payoff('open', 'Unlocks it', 'key'), setup('key', 'A key')]),
      episode('2', 'Two', [setup('gun', 'A gun')]),
    ]);
    expect(table.rows.map((r) => r[6])).toEqual(['Payoff comes before the setup', 'Payoff comes before the setup']);
  });

  it('says a link is not known when the episode it may end in could not be read', () => {
    const shot = { ...payoff('shot', 'Bang', 'gun', '1'), setupScript: 'Pilot' };
    const episodes = [episode('2', 'Two', [shot, payoff('stray', 'Huh'), setup('scar', 'A scar')])];
    const unread = [{ id: '1', title: 'Pilot' }];
    const table = SERIES_REPORTS.find((r) => r.id === 'setups-payoffs')!.build(episodes, undefined, undefined, unread);
    expect(table.rows.map((r) => [r[0] || r[3], r[6]])).toEqual([
      ['A scar', 'Payoff not known'], ['Bang', 'Setup not known (Pilot)'], ['Huh', 'No setup'],
    ]);
    expect(table.summary).toContain('No payoff: 0');
    expect(seriesSetupsReport(episodes).rows.map((r) => r[6])).toEqual(['No payoff', 'No setup', 'No setup']);
  });

  it('is one of the Series Reports', () => {
    expect(SERIES_REPORTS.find((r) => r.id === 'setups-payoffs')?.build([]).rows).toEqual([]);
  });
});
