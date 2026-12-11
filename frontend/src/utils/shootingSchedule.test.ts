import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { assignScene, layOutSchedule, moveItem, normalizeSchedule, placeStrip, stripColor, type ShootDay } from './shootingSchedule';
import { callSheet, callTime } from './callSheet';
import { parseHeading } from './scriptStatistics';
import type { LocationEntry } from '../services/api';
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

  it('keeps banners, a call time and notes, and drops malformed ones', () => {
    expect(normalizeSchedule([{
      id: 'a', label: '', date: '', sceneIds: ['k', 'banner:1', 'banner:2'],
      banners: { 'banner:1': 'Company move', 'banner:9': 'stale', 'banner:2': 3 }, callTime: '07:30', notes: 'Rain cover',
    }, { id: 'b', sceneIds: [], callTime: 'early', notes: 4 }])).toEqual([
      { ...day('a', ['k', 'banner:1', 'banner:2']), banners: { 'banner:1': 'Company move', 'banner:2': '' }, callTime: '07:30', notes: 'Rain cover' },
      day('b', []),
    ]);
  });

  it('drops a strip before another, at the end of a day, or off the schedule', () => {
    const days = [day('a', ['k', 'banner:1']), day('b', ['r'])];
    days[0].banners = { 'banner:1': 'Lunch' };
    expect(placeStrip(days, 'k', 'b', 'r')).toEqual([{ ...day('a', ['banner:1']), banners: { 'banner:1': 'Lunch' } }, day('b', ['k', 'r'])]);
    expect(placeStrip(days, 'r', 'a', 'banner:1')).toEqual([{ ...days[0], sceneIds: ['k', 'r', 'banner:1'] }, day('b', [])]);
    // A banner carries its text to another day, and is gone when taken off.
    expect(placeStrip(days, 'banner:1', 'b', null)).toEqual([day('a', ['k']), { ...day('b', ['r', 'banner:1']), banners: { 'banner:1': 'Lunch' } }]);
    expect(placeStrip(days, 'banner:1', null, null)).toEqual([day('a', ['k']), day('b', ['r'])]);
    expect(placeStrip(days, 'k', null, null)).toEqual([{ ...days[0], sceneIds: ['banner:1'] }, day('b', ['r'])]);
  });

  it('shows banners in order and does not count them as missing scenes', () => {
    const d = { ...day('a', ['banner:1', 'k']), banners: { 'banner:1': 'Lunch' } };
    const [laid] = layOutSchedule([d], scheduleScenes(input)).days;
    expect(laid.missing).toEqual([]);
    expect(laid.strips.map((s) => (s.kind === 'banner' ? s.text : s.scene.number))).toEqual(['Lunch', '1']);
  });

  it('colours strips by interior or exterior, day or night', () => {
    expect(stripColor({ prefix: 'INT.', timeOfDay: 'DAY' })).toBe('int-day');
    expect(stripColor({ prefix: 'EXT.', timeOfDay: 'DAY' })).toBe('ext-day');
    expect(stripColor({ prefix: 'INT.', timeOfDay: 'NIGHT' })).toBe('int-night');
    expect(stripColor({ prefix: 'INT./EXT.', timeOfDay: 'LATE NIGHT' })).toBe('ext-night');
    expect(stripColor({ prefix: '', timeOfDay: '' })).toBe('int-day');
  });

  it('builds a call sheet from a day, its banners, cast, locations and notes', () => {
    const days = [
      { ...day('a', ['r']), callTime: '06:00' },
      { ...day('b', ['banner:1', 'k'], 'Kitchen', '2027-03-02'), banners: { 'banner:1': 'Company move' }, notes: 'Hospital: St Mary\'s\n\nRain cover: scene 3' },
    ];
    const laid = layOutSchedule(days, scheduleScenes(input)).days;
    const kitchen = { name: 'KITCHEN', fullName: 'Maya’s kitchen', address: '4 Mill Lane', contact: 'Sam 555-0100', aliases: [] } as unknown as LocationEntry;
    const [scenes, cast, places, notes] = callSheet(laid, 1, [kitchen]);
    expect(scenes.title).toBe('Call Sheet: Kitchen');
    expect(scenes.summary).toContain('Day 2 of 2');
    expect(scenes.rows).toEqual([['Banner', 'Company move', '', '', ''], ['1', 'INT. KITCHEN', 'NIGHT', expect.any(String), '1']]);
    expect(cast.rows).toEqual([[1, 'MAYA', '1']]);
    expect(places.rows).toEqual([['Maya’s kitchen', '4 Mill Lane', 'Sam 555-0100', '1']]);
    expect(notes.rows).toEqual([['Hospital: St Mary\'s'], ['Rain cover: scene 3']]);
    expect(callSheet(laid, 0, [])[0].summary).toContain('Crew call 6:00 AM');
  });

  it('lists the actor and phone for each character, and the crew, once there are contacts', () => {
    const laid = layOutSchedule([day('b', ['k'])], scheduleScenes(input)).days;
    const contacts = [
      { id: '1', department: 'cast' as const, role: 'Maya', name: 'Ana Ruiz', phone: '555-0101', email: '' },
      { id: '2', department: 'crew' as const, role: 'Director', name: 'Lee', phone: '555-0102', email: 'lee@example.com' },
      { id: '3', department: 'crew' as const, role: '', name: '', phone: '', email: '' },
    ];
    const tables = callSheet(laid, 0, [], contacts);
    expect(tables[1].rows).toEqual([[1, 'MAYA', 'Ana Ruiz', '555-0101', '1']]);
    expect(tables.find((t) => t.title === 'Crew')?.rows).toEqual([['Director', 'Lee', '555-0102', 'lee@example.com']]);
    expect(callSheet(laid, 0, []).some((t) => t.title === 'Crew')).toBe(false);
  });

  it('keeps the cast table narrow while the characters are added but no actor is named', () => {
    const laid = layOutSchedule([day('b', ['k'])], scheduleScenes(input)).days;
    const uncast = [{ id: '1', department: 'cast' as const, role: 'Maya', name: ' ', phone: '', email: '' }];
    expect(callSheet(laid, 0, [], uncast)[1].rows).toEqual([[1, 'MAYA', '1']]);
  });

  it('adds the actor columns only for a day whose cast has an actor named', () => {
    const laid = layOutSchedule([day('b', ['k'])], scheduleScenes(input)).days;
    const elsewhere = [{ id: '1', department: 'cast' as const, role: 'Somebody Else', name: 'Ana Ruiz', phone: '555', email: '' }];
    expect(callSheet(laid, 0, [], elsewhere)[1].rows).toEqual([[1, 'MAYA', '1']]);
  });
});

describe('shooting schedule review fixes', () => {
  const day = (id: string, sceneIds: string[]): ShootDay => ({ id, label: '', date: '', sceneIds });

  it('leaves the schedule untouched when a strip is dropped where it already is', () => {
    const days = [day('d1', ['a', 'b', 'c'])];
    expect(placeStrip(days, 'b', 'd1', 'b')).toBe(days);
    expect(placeStrip(days, 'b', 'd1', 'c')).toBe(days);
    expect(placeStrip(days, 'c', 'd1', null)).toBe(days);
    expect(placeStrip(days, 'a', 'd1', 'c')[0].sceneIds).toEqual(['b', 'a', 'c']);
  });

  it('keeps day fields it does not know', () => {
    const [d] = normalizeSchedule([{ id: 'd1', label: '', date: '', sceneIds: [], unit: 'Second unit' }]);
    expect(d).toMatchObject({ id: 'd1', unit: 'Second unit' });
  });

  it('reads MIDNIGHT and E/I headings', () => {
    expect(parseHeading('EXT. PIER - MIDNIGHT')).toEqual({ prefix: 'EXT.', location: 'PIER', timeOfDay: 'MIDNIGHT' });
    expect(parseHeading('E/I CAR - DAY')).toEqual({ prefix: 'INT./EXT.', location: 'CAR', timeOfDay: 'DAY' });
  });

  it('writes a crew call as a time, not as HH:MM text', () => {
    expect(callTime('07:30')).toMatch(/7:30/);
    expect(callTime('19:05')).toMatch(/7:05|19:05/);
  });
});

