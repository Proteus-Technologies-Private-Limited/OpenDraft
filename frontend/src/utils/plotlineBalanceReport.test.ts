/**
 * The Plotline Balance report: how much of a script each plotline carries,
 * where it starts and ends, and the longest stretch it is away for.
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_TIMING_OPTIONS, formatSceneDuration } from './scriptTiming';
import { collectReportScript, formatEighths, reportsFor, type ReportInput } from './scriptReports';
import { plotlineBalanceReport } from './plotlineBalanceReport';

const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, attrs, content: [{ type: 'text', text }] });
/** A scene of about `paragraphs` short paragraphs, in these plotlines. */
const scene = (paragraphs: number, plotlines: string[] | null = null, attrs: Record<string, unknown> = {}) => [
  T('sceneHeading', 'INT. KITCHEN - DAY', { plotlines, ...attrs }),
  ...Array.from({ length: paragraphs }, () => T('action', 'Maya waits by the door.')),
];
const input = (content: JSONContent[], more: Partial<ReportInput> = {}): ReportInput => ({
  doc: { type: 'doc', content },
  characterProfiles: [],
  tags: [],
  tagCategories: [],
  timing: DEFAULT_TIMING_OPTIONS,
  plotlines: [{ id: 'a', name: 'A Story', color: '#f00' }, { id: 'b', name: 'B Story', color: '#0f0' }],
  ...more,
});
const [NAME, SCENES, LENGTH, SHARE, TIME, STARTS, ENDS, GAP, BETWEEN, NUMBERS] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

describe('the Plotline Balance report', () => {
  const content = [
    T('action', 'FADE IN:'),
    ...scene(6, ['a']), ...scene(10, ['b']), ...scene(4, ['a', 'b']), ...scene(12), ...scene(8, ['b']), ...scene(5, ['a']),
  ];
  const { scenes, preamble } = collectReportScript({ type: 'doc', content }, DEFAULT_TIMING_OPTIONS);
  const table = plotlineBalanceReport(input(content));
  const [a, b, none] = table.rows;
  const eighths = (...which: number[]) => which.reduce((n, i) => n + scenes[i - 1].eighths, 0);

  it('adds up the scenes, pages, share and time of each plotline', () => {
    expect(table.rows.map((row) => row[NAME])).toEqual(['A Story', 'B Story', 'No plotline']);
    expect([a[SCENES], a[LENGTH], a[NUMBERS]]).toEqual([3, formatEighths(eighths(1, 3, 6)), '1, 3, 6']);
    expect([b[SCENES], b[LENGTH], b[NUMBERS]]).toEqual([3, formatEighths(eighths(2, 3, 5)), '2, 3, 5']);
    expect(a[SHARE]).toBe(`${((eighths(1, 3, 6) / eighths(1, 2, 3, 4, 5, 6)) * 100).toFixed(1)}%`);
    expect(a[TIME]).toBe(formatSceneDuration(scenes[0].seconds + scenes[2].seconds + scenes[5].seconds));
  });

  it('says where each starts and ends, counting what plays before the first scene', () => {
    const until = (n: number) => preamble.seconds + scenes.slice(0, n).reduce((sum, s) => sum + s.seconds, 0);
    expect(preamble.seconds).toBeGreaterThan(0);
    expect([a[STARTS], a[ENDS]]).toEqual([`Scene 1 (${formatSceneDuration(until(0))})`, `Scene 6 (${formatSceneDuration(until(6))})`]);
    expect([b[STARTS], b[ENDS]]).toEqual([`Scene 2 (${formatSceneDuration(until(1))})`, `Scene 5 (${formatSceneDuration(until(5))})`]);
  });

  it('finds the longest gap by pages, and the scenes on either side of it', () => {
    expect([a[GAP], a[BETWEEN]]).toEqual([formatEighths(eighths(4, 5)), '3 – 6']);
    expect([b[GAP], b[BETWEEN]]).toEqual([formatEighths(eighths(4)), '3 – 5']);
  });

  it('lists the scenes in no plotline, without a place or a gap', () => {
    expect(none).toEqual(['No plotline', 1, formatEighths(eighths(4)), expect.any(String), formatSceneDuration(scenes[3].seconds), '', '', '', '', '4']);
    expect(table.summary).toBe('Plotlines: 2 · Scenes: 6 · Scenes in no plotline: 1');
  });

  it('has no gap for a plotline in neighbouring scenes or one scene, and keeps one in none', () => {
    const { rows } = plotlineBalanceReport(input([...scene(3, ['a']), ...scene(3, ['a'])]));
    expect(rows).toHaveLength(2);
    expect([rows[0][GAP], rows[0][BETWEEN]]).toEqual(['', '']);
    expect(rows[1]).toEqual(['B Story', 0, '0/8', '0.0%', '0:00', '', '', '', '', '']);
  });

  it('leaves out omitted scenes, and counts a scene of a deleted plotline as in none', () => {
    const { rows } = plotlineBalanceReport(input([
      ...scene(3, ['a']), T('sceneHeading', 'OMITTED', { plotlines: ['a'], omitted: true }), ...scene(3, ['gone']), ...scene(3, ['a']),
    ]));
    expect(rows[0][NUMBERS]).toBe('1, 4');
    expect(rows[2].slice(0, 2)).toEqual(['No plotline', 1]);
    expect(rows[2][NUMBERS]).toBe('3');
  });

  it('says how to add plotlines when there are none', () => {
    const empty = plotlineBalanceReport(input(scene(3), { plotlines: undefined }));
    expect(empty.rows).toEqual([]);
    expect(empty.summary).toMatch(/no plotlines yet/);
  });

  it('is in the list of reports', () => {
    expect(reportsFor({ type: 'doc', content: [] }, '').map((r) => r.id)).toContain('plotlines');
  });
});
