/** The Shooting Schedule with more than one unit, and with scenes of the project's other episodes. */
import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { calendarDays, layOutSchedule, normalizeSchedule, placeEpisodeScene, placeStrip, scheduleUnits, type EpisodeScene, type ScheduleScene, type ShootDay } from './shootingSchedule';
import { episodeSceneOf, matchEpisodeScenes, refreshEpisode, scheduledEpisodeIds, unscheduledIn, type ReadEpisode } from './scheduleEpisodes';
import { BUILT_IN_REPORTS, scheduleReport } from './scriptReports';
import { callSheet } from './callSheet';
import { crewFor, normalizeContacts } from './productionContacts';
import { scheduleConflicts, scheduleConflictsReport } from './scheduleConflicts';
import { budgetDays } from './budget';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';

const el = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, content: [{ type: 'text', text }], ...(attrs ? { attrs } : {}) });
const scene = (uid: string, number: string, who: string): JSONContent[] => [
  el('sceneHeading', `INT. ROOM ${number} - DAY`, { sceneNumber: number, sceneUid: uid }), el('character', who), el('dialogue', 'Yes.'),
];
const doc: JSONContent = { type: 'doc', content: [...scene('a', '1', 'MAYA'), ...scene('b', '2', 'SAM'), ...scene('c', '3', 'MAYA')] };
const input = { doc, characterProfiles: [], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS, title: 'Pilot' };
const day = (id: string, date: string, sceneIds: string[], unit?: string): ShootDay => ({ id, label: '', date, sceneIds, ...(unit ? { unit } : {}) });
const strip = (change: Partial<EpisodeScene> = {}): EpisodeScene => ({
  scriptId: 's2', episode: 'Two', uid: null, number: '9', heading: 'EXT. PIER - NIGHT', prefix: 'EXT.', location: 'PIER', timeOfDay: 'NIGHT', eighths: 3, cast: ['SAM'], ...change,
});
const live = (change: Partial<ScheduleScene> = {}): ScheduleScene => {
  const { uid, number, heading, prefix, location, timeOfDay, eighths, cast } = strip();
  return { uid, number, heading, prefix, location, timeOfDay, eighths, cast, ...change };
};
const TWO_UNITS = [day('m1', '2027-03-01', ['a']), day('m2', '2027-03-03', ['c']), day('u1', '2027-03-01', ['b'], '2nd Unit')];

describe('units', () => {
  it('reads the main unit as no unit, and lists the units in use once', () => {
    const days = normalizeSchedule([{ id: 'a', unit: ' Main Unit ' }, { id: 'b', unit: '2nd  Unit' }, { id: 'c', unit: '2nd unit' }, { id: 'd', unit: 3 }]);
    expect(days.map((d) => d.unit)).toEqual([undefined, '2nd Unit', '2nd unit', undefined]);
    expect(scheduleUnits(days)).toEqual(['', '2nd Unit']);
  });

  it('numbers each unit\'s days on their own, and puts two units on one date on one calendar day', () => {
    const { days } = layOutSchedule(TWO_UNITS, []);
    expect(days.map((d) => d.number)).toEqual([1, 2, 1]);
    expect(calendarDays(days).map((g) => g.map((d) => d.day.id))).toEqual([['m1', 'u1'], ['m2']]);
  });

  it('leaves the days of a single unit as listed, whatever their dates', () => {
    const { days } = layOutSchedule([day('x', '2027-03-02', []), day('y', '2027-03-01', []), day('z', '2027-03-01', [])], []);
    expect(calendarDays(days).map((g) => g.map((d) => d.day.id))).toEqual([['x'], ['y'], ['z']]);
  });

  it('keeps a day without a date beside its own unit\'s days', () => {
    const { days } = layOutSchedule([
      day('m1', '2027-03-02', []), day('m2', '', []), day('u1', '2027-03-01', [], 'B'), day('u2', '2027-03-04', [], 'B'), day('c1', '', [], 'C'),
    ], []);
    expect(calendarDays(days).map((g) => g[0].day.id)).toEqual(['u1', 'm1', 'm2', 'u2', 'c1']);
  });

  it('counts a person once a date in the Day Out of Days', () => {
    const table = BUILT_IN_REPORTS.find((r) => r.id === 'day-out-of-days')!.build({ ...input, shootingSchedule: TWO_UNITS });
    expect(table.columns.slice(2, 4)).toEqual(['1 + 2nd Unit 1 · 2027-03-01', '2 · 2027-03-03']);
    expect(table.rows.map((r) => r.slice(1, 4))).toEqual([['MAYA', 'SW', 'WF'], ['SAM', 'SWF', '']]);
  });

  it('exports all units with a unit column, or one unit alone', () => {
    const all = scheduleReport({ ...input, shootingSchedule: TWO_UNITS });
    expect(all.columns[2]).toBe('Unit');
    expect(all.rows.at(-1)!.slice(0, 4)).toEqual(['Day 1', '2027-03-01', '2nd Unit', 'Day total']);
    const second = scheduleReport({ ...input, shootingSchedule: TWO_UNITS.slice(1), part: '2nd unit' });
    expect(second.title).toBe('Shooting Schedule · 2nd Unit');
    expect(second.rows.map((r) => r[3])).toEqual(['2', 'Day total']);
  });

  it('puts the unit and its own crew on its call sheet', () => {
    const contacts = normalizeContacts([
      { id: '1', department: 'crew', role: 'Producer', name: 'All' }, { id: '2', department: 'crew', role: 'DP', name: 'First', unit: '' },
      { id: '3', department: 'crew', role: 'DP', name: 'Second', unit: '2nd unit' }, { id: '4', department: 'crew', role: 'Grip', name: 'Stray', unit: 'Renamed' },
    ]);
    const names = (unit?: string) => crewFor(contacts, unit, scheduleUnits(TWO_UNITS)).map((c) => c.name);
    expect(names()).toEqual(['All', 'First', 'Stray']);
    expect(names('2nd Unit')).toEqual(['All', 'Second', 'Stray']);
    const sheet = callSheet(layOutSchedule(TWO_UNITS, []).days, 2, [], contacts);
    expect(sheet[0].title).toBe('Call Sheet: 2nd Unit · Day 1');
    expect(sheet[0].summary).toContain('Day 1 of 1');
  });

  it('checks crew only on their own unit\'s days, and names the unit of a day in a conflict', () => {
    const away = [{ id: 'p', kind: 'unavailable', from: '2027-03-01', to: '', note: '' }];
    const contacts = normalizeContacts([
      { id: '1', department: 'crew', role: 'DP', name: 'First', unit: '', availability: away },
      { id: '2', department: 'crew', role: 'DP', name: 'Second', unit: '2nd unit', availability: away },
      { id: '3', department: 'crew', role: 'Producer', name: 'All', availability: away },
    ]);
    expect(contacts[1]).toMatchObject({ unit: '2nd unit', availability: away });
    // MAYA is in "a" and "c": two units, one date.
    const { days } = layOutSchedule([day('m1', '2027-03-01', ['a']), day('u1', '2027-03-01', ['c'], '2nd Unit')], [
      live({ uid: 'a', number: '1', cast: ['MAYA'] }), live({ uid: 'c', number: '3', cast: ['MAYA'] }),
    ]);
    expect(scheduleConflicts(days, contacts).map((d) => d.conflicts.map((c) => [c.kind, c.person, c.otherDays]))).toEqual([
      [['double-booked', 'MAYA', [1]], ['unavailable', 'First', []], ['unavailable', 'All', []]],
      [['double-booked', 'MAYA', [0]], ['unavailable', 'Second', []], ['unavailable', 'All', []]],
    ]);
    const rows = scheduleConflictsReport(days, []).rows;
    expect(rows.map((r) => [r[0], r.at(-1)])).toEqual([['Day 1', '2nd Unit · Day 1'], ['2nd Unit · Day 1', 'Day 1']]);
    // The budget counts that date once for her, as the Day Out of Days does.
    expect([...budgetDays(days).work.values()]).toEqual([1]);
  });
});

describe('scenes of other episodes', () => {
  const placed = placeEpisodeScene([day('d1', '', ['a']), day('d2', '', [])], strip(), 'd1', 'a');
  const id = placed[0].sceneIds[0];

  it('puts one before a scene of this script, moves it with its copy, and drops the copy when taken off', () => {
    expect(placed[0].sceneIds).toEqual([id, 'a']);
    const moved = placeStrip(placed, id, 'd2', null);
    expect(moved[0]).toEqual(day('d1', '', ['a']));
    expect(moved[1].episodeScenes).toEqual({ [id]: strip() });
    expect(placeStrip(moved, id, null, null)[1]).toEqual(day('d2', '', []));
    expect(normalizeSchedule(JSON.parse(JSON.stringify(moved)))).toEqual(moved);
  });

  it('finds the copy on the day an older version left it on', () => {
    const left = [{ ...placed[0], sceneIds: ['a'] }, { ...placed[1], sceneIds: [id] }];
    const read = normalizeSchedule(left);
    expect(read[0].episodeScenes).toBeUndefined();
    expect(read[1].episodeScenes).toEqual({ [id]: strip() });
  });

  it('counts its pages and cast with the day\'s, and names its episode', () => {
    const { days, unscheduled } = layOutSchedule(placed, []);
    expect(days[0].eighths).toBe(3);
    expect(unscheduled).toEqual([]);
    const table = scheduleReport({ ...input, shootingSchedule: placed });
    expect(table.columns[2]).toBe('Episode');
    expect(table.rows.slice(0, 2).map((r) => r.slice(2, 4))).toEqual([['Two', '9'], ['Pilot', '1']]);
    expect(callSheet(days, 0, [])[0].rows[0][0]).toBe('Two · 9');
    const twice = layOutSchedule([{ ...placed[0], date: '2027-03-01' }, day('d2', '2027-03-01', ['b'])], [live({ uid: 'b', number: '9' })]).days;
    expect(scheduleConflicts(twice, []).map((d) => d.conflicts[0].scenes)).toEqual([['Two · 9'], ['9']]);
  });

  const episode = (scenes: ScheduleScene[]): ReadEpisode => ({ scriptId: 's2', title: 'Two', scenes });
  const strips = (days: ShootDay[]) => days.flatMap((d) => Object.values(d.episodeScenes ?? {}));
  const onDay = (...scenes: EpisodeScene[]) => scenes.reduce((days, s) => placeEpisodeScene(days, s, 'd', null), [day('d', '', [])]);

  it('follows the scene in its own script: by id, else by a heading of its own, and marks one that is gone', () => {
    const byId = onDay(strip({ uid: 'u' }));
    expect(strips(refreshEpisode(byId, episode([live({ uid: 'u', heading: 'EXT. QUAY - DAY' })])))[0].heading).toBe('EXT. QUAY - DAY');
    // Another scene with the heading, by its own id.
    expect(strips(refreshEpisode(byId, episode([live({ uid: 'v' })])))[0].gone).toBe(true);
    expect(strips(refreshEpisode(placed, episode([live({ number: '7' })])))).toEqual([strip({ number: '7' })]);

    expect(refreshEpisode(placed, episode([live()]))).toBe(placed);
    const longer = refreshEpisode(placed, episode([live({ eighths: 8 })]));
    expect(layOutSchedule(longer, []).days[0].eighths).toBe(8);
    const gone = refreshEpisode(placed, episode([]));
    expect(layOutSchedule(gone, []).days[0].missing).toEqual([id, 'a']);
    expect(refreshEpisode(gone, episode([]))).toBe(gone);
    expect(refreshEpisode(gone, episode([live()]))).toEqual(placed);
  });

  it('never takes one scene for another with its heading when scenes before them go', () => {
    const kitchen = (number: string, who: string, eighths: number) => live({ number, heading: 'INT. KITCHEN - DAY', prefix: 'INT.', location: 'KITCHEN', timeOfDay: 'DAY', cast: [who], eighths });
    const [five, seven] = [kitchen('5', 'MAYA', 4), kitchen('7', 'SAM', 9)];
    const before = episode([live({ number: '1' }), live({ number: '2', heading: 'INT. HALL - DAY' }), five, seven]);
    const both = onDay(episodeSceneOf(before, five), episodeSceneOf(before, seven));
    expect(refreshEpisode(both, before)).toBe(both);
    expect(unscheduledIn(before, both)).toHaveLength(2);

    const after = episode([kitchen('3', 'MAYA', 4), kitchen('5', 'SAM', 9)]);
    const next = refreshEpisode(both, after);
    expect(strips(next)).toEqual(strips(both).map((s) => ({ ...s, check: true })));
    // Its last known cast and length still stand, marked, and the scenes it could be are offered.
    const laid = layOutSchedule(next, []).days[0];
    expect(laid.scenes.map((s) => [s.number, s.cast, s.eighths, s.check])).toEqual([['5', ['MAYA'], 4, true], ['7', ['SAM'], 9, true]]);
    expect(unscheduledIn(after, next)).toEqual(after.scenes);
    expect(normalizeSchedule(JSON.parse(JSON.stringify(next)))).toEqual(next);
    expect(refreshEpisode(next, after)).toBe(next);
    // The deletion undone, they are what they were.
    expect(refreshEpisode(next, before)).toEqual(both);

    // Only one is left: it could be either.
    expect(strips(refreshEpisode(both, episode([kitchen('3', 'SAM', 9)]))).map((s) => s.check)).toEqual([true, true]);
    // The heading was its own, and now is not.
    const alone = onDay(episodeSceneOf(episode([five]), five));
    const joined = refreshEpisode(alone, after);
    expect(strips(joined)[0]).toMatchObject({ cast: ['MAYA'], number: '5', check: true });
    // It stays to be checked when the other one goes: that may have been the one it was.
    expect(strips(refreshEpisode(joined, episode([kitchen('4', 'SAM', 9)])))[0]).toMatchObject({ cast: ['MAYA'], check: true });
  });

  it('never gives two strips one scene', () => {
    for (const uid of ['u', null]) {
      const twice = onDay(strip({ uid }), strip({ uid }));
      expect([...matchEpisodeScenes(twice, episode([live({ uid })])).values()].map((m) => m.is)).toEqual(['found', 'check']);
    }
  });

  it('offers only the episode\'s scenes not on the schedule', () => {
    const other = live({ number: '10', heading: 'INT. SHED - DAY' });
    const two = episode([live(), other]);
    expect(scheduledEpisodeIds(placed)).toEqual(['s2']);
    expect(unscheduledIn(two, placed)).toEqual([other]);
    expect(unscheduledIn({ ...two, scriptId: 's3' }, placed)).toHaveLength(2);
    expect(episodeSceneOf(two, live())).toEqual(strip());
  });
});
