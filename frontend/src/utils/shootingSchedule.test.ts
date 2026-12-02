import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { assignScene, layOutSchedule, moveItem, normalizeSchedule, type ShootDay } from './shootingSchedule';
import { BUILT_IN_REPORTS, scheduleScenes } from './scriptReports';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';

const el = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({
  type, content: [{ type: 'text', text }], ...(attrs ? { attrs } : {}),
});
const doc: JSONContent = {
  type: 'doc',
  content: [
    el('sceneHeading', 'INT. KITCHEN - NIGHT', { sceneNumber: '1', sceneUid: 'k' }),
    el('action', 'DEV washes up.'),
    el('character', 'MAYA'),
    el('dialogue', 'Leave it.'),
    el('sceneHeading', 'EXT. ROOF - DAY', { sceneNumber: '2', sceneUid: 'r' }),
    el('action', 'Wind.'),
    el('sceneHeading', 'INT. HALL - DAY', { sceneNumber: '3' }),
    el('action', 'Footsteps.'),
    // A copy of the roof heading: its id belongs to scene 2.
    el('sceneHeading', 'EXT. ROOF - LATER', { sceneNumber: '4', sceneUid: 'r' }),
  ],
};
const input = { doc, characterProfiles: [], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS };
const day = (id: string, sceneIds: string[], label = '', date = ''): ShootDay => ({ id, label, date, sceneIds });

describe('shooting schedule', () => {
  it('keeps a scene on one day, and only well-formed days and dates', () => {
    expect(normalizeSchedule([
      { id: 'a', label: 'Kitchen', date: '2027-03-01', sceneIds: ['k', 'r', 7] },
      { id: 'b', date: 'next Tuesday', sceneIds: ['r', 'x'] },
      'junk',
    ])).toEqual([day('a', ['k', 'r'], 'Kitchen', '2027-03-01'), day('b', ['x'])]);
    expect(normalizeSchedule(null)).toEqual([]);
  });

  it('moves a scene between days and within a day', () => {
    const days = [day('a', ['k']), day('b', [])];
    expect(assignScene(days, 'k', 'b')).toEqual([day('a', []), day('b', ['k'])]);
    expect(assignScene(days, 'k', null)).toEqual([day('a', []), day('b', [])]);
    expect(moveItem(['x', 'y', 'z'], 2, -1)).toEqual(['x', 'z', 'y']);
    expect(moveItem(['x', 'y'], 0, -1)).toEqual(['x', 'y']);
  });

  it('reads each scene with its id, eighths and everyone in it, speaking or not', () => {
    const scenes = scheduleScenes(input);
    expect(scenes.map((s) => s.uid)).toEqual(['k', 'r', null, null]);
    expect(scenes[0].cast).toEqual(['MAYA']);
    expect(scenes.every((s) => s.eighths >= 1)).toBe(true);
  });

  it('lays days out against the script, with deleted scenes and the unscheduled ones', () => {
    const scenes = scheduleScenes(input);
    const { days, unscheduled } = layOutSchedule([day('a', ['r', 'gone', 'k'])], scenes);
    expect(days[0].scenes.map((s) => s.number)).toEqual(['2', '1']);
    expect(days[0].missing).toEqual(['gone']);
    expect(days[0].eighths).toBe(scenes[0].eighths + scenes[1].eighths);
    expect(unscheduled.map((s) => s.number)).toEqual(['3', '4']);
  });

  it('exports as a report: each day in shooting order with its total, then what is not scheduled', () => {
    const report = BUILT_IN_REPORTS.find((r) => r.id === 'schedule')!;
    const table = report.build({ ...input, shootingSchedule: [day('a', ['r', 'k'], '', '2027-03-01')] });
    expect(table.rows.map((r) => [r[0], r[1], r[2]])).toEqual([
      ['Day 1', '2027-03-01', '2'],
      ['Day 1', '2027-03-01', '1'],
      ['Day 1', '2027-03-01', 'Day total'],
      ['Not scheduled', '', '3'],
      ['Not scheduled', '', '4'],
    ]);
    expect(table.rows[2][3]).toBe(''); // not in the Set column, where a spreadsheet would read it as a place
    expect(table.rows[1][6]).toBe('MAYA');
  });
});
