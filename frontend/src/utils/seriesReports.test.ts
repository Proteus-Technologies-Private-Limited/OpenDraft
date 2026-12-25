/**
 * Series reports: a project's scripts read as episodes — who is in which,
 * where they happen, and how long each runs.
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import type { ScriptMeta } from '../services/api';
import { DEFAULT_TIMING_OPTIONS, computeSceneTiming, formatSceneDuration, savedTimingOptions } from './scriptTiming';
import { episodeScripts, seriesCharacterReport, seriesEpisodeReport, seriesKnowledgeReport, seriesLocationReport, type Episode } from './seriesReports';

const text = (type: string, value: string, attrs?: Record<string, unknown>): JSONContent => ({
  type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text: value }],
});
const scene = (heading: string, ...lines: Array<[string, string]>): JSONContent[] => [
  text('sceneHeading', heading),
  text('action', 'Something happens.'),
  ...lines.flatMap(([who, says]) => [text('character', who), text('dialogue', says)]),
];
const episode = (title: string, ...scenes: JSONContent[][]): Episode => ({
  title, timing: DEFAULT_TIMING_OPTIONS, doc: { type: 'doc', content: scenes.flat() },
});

const PILOT = episode('Pilot',
  scene('INT. HARBOUR OFFICE - DAY', ['MAYA', 'Where is he?'], ['SAM', 'Gone.']),
  scene('EXT. LIGHTHOUSE - NIGHT', ['MAYA (V.O.)', 'Still burning.']),
  scene('INT. HARBOUR OFFICE - NIGHT', ['SAM', 'She knows.']),
);
const EP2 = episode('Episode 2',
  scene('EXT. LIGHTHOUSE - DAY', ['MAYA', 'Again.'], ['ELLEN', 'Go home.']),
  scene('INT. FERRY - DAY', ['ELLEN', 'Tickets.']),
);

describe('characters across episodes', () => {
  it('lists who is in each episode and in how many of its scenes, the regulars first', () => {
    const table = seriesCharacterReport([PILOT, EP2]);
    expect(table.columns.slice(-2)).toEqual(['Pilot', 'Episode 2']);
    expect(table.rows).toEqual([
      ['MAYA', 2, 3, 3, 2, 1],
      ['ELLEN', 1, 2, 2, '', 2],
      ['SAM', 1, 2, 2, 2, ''],
    ]);
    expect(table.summary).toBe('Characters: 3 · Episodes: 2');
  });

  it('counts someone the scene lists as there, though they say nothing', () => {
    const silent = episode('Silent', [
      text('sceneHeading', 'INT. FERRY - NIGHT', { sceneDetails: { present: ['Ellen'] } }),
      text('action', 'Ellen watches the water.'),
    ]);
    expect(seriesCharacterReport([silent]).rows).toEqual([['ELLEN', 1, 1, 0, 1]]);
  });
});

describe('locations across episodes', () => {
  it('totals each location’s scenes and length over the series', () => {
    const table = seriesLocationReport([PILOT, EP2]);
    // Two scenes each: the one in more episodes first.
    expect(table.rows).toEqual([
      ['LIGHTHOUSE', 'EXT.', 2, 2, '2/8', 1, 1],
      ['HARBOUR OFFICE', 'INT.', 1, 2, '2/8', 2, ''],
      ['FERRY', 'INT.', 1, 1, '1/8', '', 1],
    ]);
  });
});

describe('episodes', () => {
  it('gives each episode’s length and size, and the series’ totals', () => {
    const table = seriesEpisodeReport([PILOT, EP2]);
    expect(table.rows.map((r) => r.slice(0, 5))).toEqual([
      ['Pilot', '3/8', 3, 2, 2],
      ['Episode 2', '2/8', 2, 2, 2],
      ['Total', '5/8', 5, 3, 3],
    ]);
    expect(table.summary).toBe('Episodes: 2 · Pages: 5/8');
  });

  it('measures each episode by its own pages, a longer one longer', () => {
    const long = episode('Long', [text('sceneHeading', 'INT. HALL - DAY'), ...Array.from({ length: 80 }, () => text('action', 'A line of action that fills the page.'))]);
    const [row] = seriesEpisodeReport([long]).rows;
    expect(row[1]).toMatch(/^1( \d\/8)?$|^[2-9]/);
  });

  it('counts a cold open before the first scene heading in the episode’s length and time', () => {
    const coldOpen = Array.from({ length: 40 }, () => text('action', 'The fog rolls over the harbour.'));
    const withColdOpen = episode('Cold Open', coldOpen, ...[scene('INT. HARBOUR OFFICE - DAY', ['MAYA', 'Where is he?'])]);
    const [row] = seriesEpisodeReport([withColdOpen]).rows;
    const [bare] = seriesEpisodeReport([episode('Bare', scene('INT. HARBOUR OFFICE - DAY', ['MAYA', 'Where is he?']))]).rows;
    // The same screen time the script's own Reports give it.
    expect(row[5]).toBe(formatSceneDuration(computeSceneTiming(withColdOpen.doc, DEFAULT_TIMING_OPTIONS).totalSeconds));
    expect(row[5]).not.toBe(bare[5]);
    expect(row[1]).not.toBe(bare[1]);
  });

  it('tells apart two episodes with the same title', () => {
    expect(seriesEpisodeReport([PILOT, { ...EP2, title: 'Pilot' }]).rows.map((r) => r[0])).toEqual(['Pilot', 'Pilot (2)', 'Total']);
  });
});

describe('timing a saved script', () => {
  it('measures it by its own page size and pacing, not the open script’s', () => {
    const letter = savedTimingOptions({ _pageLayout: { pageHeight: 11 } });
    const legal = savedTimingOptions({ _pageLayout: JSON.stringify({ pageHeight: 14 }) });
    expect(legal.linesPerPage).toBeGreaterThan(letter.linesPerPage);
    expect(savedTimingOptions({}).pacingMultiplier).toBe(1);
    expect(savedTimingOptions({ _scriptProfile: { pacing: 'brisk' } }).pacingMultiplier).toBeLessThan(1);
  });

  it('keeps the script’s own space above scene headings', () => {
    const standard = savedTimingOptions({ _sceneHeadingSpaceBefore: null }).spaceBefore.sceneHeading;
    expect(savedTimingOptions({ _sceneHeadingSpaceBefore: 12 }).spaceBefore.sceneHeading).toBe(1);
    expect(savedTimingOptions({ _sceneHeadingSpaceBefore: 36 }).spaceBefore.sceneHeading).toBe(3);
    expect(standard).toBe(DEFAULT_TIMING_OPTIONS.spaceBefore.sceneHeading);
  });
});

describe('who knows what', () => {
  it('reads the shared entries against every episode, and each script’s own against itself', () => {
    const own = { ...PILOT, id: 's1', doc: { ...PILOT.doc, _pluginData: { 'opendraft.storyBible': { entries: [
      { id: 'o', name: 'Ferry', kind: 'place', knownBy: [{ character: 'SAM' }] },
    ] } } } as JSONContent };
    const shared = [{ id: 'x', name: 'burning', kind: 'secret' as const, description: '', links: [], characters: [],
      knownBy: [{ character: 'MAYA', scriptId: 's2', script: 'Episode 2' }] }];
    const { rows } = seriesKnowledgeReport([own, { ...EP2, id: 's2' }], shared);
    expect(rows).toEqual([
      ['burning', 'Secrets', 'MAYA', 'Episode 2', 'Pilot · 2 EXT. LIGHTHOUSE - NIGHT', 'Speaks of it before learning it'],
      ['Ferry', 'Places', 'SAM', 'Pilot · From the start', '', ''],
    ]);
  });
});

describe('which scripts are episodes', () => {
  const meta = (id: string, sort_order: number, extra: Partial<ScriptMeta> = {}) => ({ id, sort_order, format: 'screenplay', pinned: false, ...extra }) as ScriptMeta;

  it('takes the project’s own order, whatever the list is pinned or sorted by, and leaves out treatments', () => {
    const listed = [meta('c', 2, { pinned: true }), meta('t', 1, { format: 'treatment' }), meta('b', 3), meta('a', 0)];
    expect(episodeScripts(listed).map((s) => s.id)).toEqual(['a', 'c', 'b']);
    expect(listed.map((s) => s.id)).toEqual(['c', 't', 'b', 'a']);
  });

  it('reads scripts nobody has arranged oldest first', () => {
    const listed = [meta('two', 0, { created_at: '2026-12-02T10:00:00Z' }), meta('one', 0, { created_at: '2026-12-01T10:00:00+00:00' })];
    expect(episodeScripts(listed).map((s) => s.id)).toEqual(['one', 'two']);
  });
});
