/**
 * Day Out of Days: the cast against the shoot days, from the Shooting
 * Schedule — start, work, hold and finish, as a production marks them.
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { BUILT_IN_REPORTS, dayOutOfDays, type ReportInput } from './scriptReports';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';

describe('the codes', () => {
  it('marks start, work, hold and finish between a person’s first and last day, and one day alone', () => {
    const days = [new Set(['MAYA', 'SAM']), new Set(['SAM']), new Set(['MAYA']), new Set(['ELLEN']), new Set(['MAYA'])];
    expect(dayOutOfDays(days)).toEqual([
      { name: 'MAYA', codes: ['SW', 'H', 'W', 'H', 'WF'], work: 3, hold: 2, first: 0, last: 4 },
      { name: 'SAM', codes: ['SW', 'WF', '', '', ''], work: 2, hold: 0, first: 0, last: 1 },
      { name: 'ELLEN', codes: ['', '', '', 'SWF', ''], work: 1, hold: 0, first: 3, last: 3 },
    ]);
  });
});

describe('the report', () => {
  const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });
  const input: ReportInput = {
    doc: {
      type: 'doc',
      content: [
        T('sceneHeading', 'INT. HARBOUR - DAY', { sceneUid: 's1' }), T('character', 'MAYA'), T('dialogue', 'Hi.'),
        T('sceneHeading', 'EXT. QUAY - DAY', { sceneUid: 's2' }), T('character', 'SAM'), T('dialogue', 'Hey.'),
        T('sceneHeading', 'INT. FERRY - NIGHT', { sceneUid: 's3' }), T('character', 'MAYA'), T('dialogue', 'Bye.'),
      ],
    },
    characterProfiles: [], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS,
    shootingSchedule: [
      { id: 'd1', label: 'Mon', date: '', sceneIds: ['s1'] },
      { id: 'd2', label: '', date: '', sceneIds: ['s2'] },
      { id: 'd3', label: 'Wed', date: '', sceneIds: ['s3'] },
    ],
  };

  it('lists each cast member across the shoot days, with their totals and first and last days', () => {
    const table = BUILT_IN_REPORTS.find((r) => r.id === 'day-out-of-days')!.build(input);
    expect(table.columns).toEqual(['Cast', 'Mon', 'Day 2', 'Wed', 'Work', 'Hold', 'Total', 'Start', 'Finish']);
    expect(table.rows).toEqual([
      ['MAYA', 'SW', 'H', 'WF', 2, 1, 3, 'Mon', 'Wed'],
      ['SAM', '', 'SWF', '', 1, 0, 1, 'Day 2', 'Day 2'],
    ]);
    expect(table.summary).toMatch(/^Cast: 2 · Shoot days: 3 · SW start/);
  });
});
