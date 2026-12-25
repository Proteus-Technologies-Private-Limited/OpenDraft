import { describe, expect, it } from 'vitest';
import { newContact, normalizeContacts, type AvailabilityPeriod, type ProductionContact } from './productionContacts';
import { awayOn, charactersAway, conflictPerson, scheduleConflicts, scheduleConflictsReport } from './scheduleConflicts';
import { layOutSchedule, type ScheduleScene, type ShootDay } from './shootingSchedule';

const period = (kind: AvailabilityPeriod['kind'], from: string, to = '', note = ''): AvailabilityPeriod => ({ id: `${kind}${from}`, kind, from, to, note });
const person = (department: 'cast' | 'crew', role: string, name: string, ...availability: AvailabilityPeriod[]): ProductionContact =>
  ({ ...newContact(department, role), name, availability });
const scene = (number: string, ...cast: string[]): ScheduleScene =>
  ({ uid: number, number, heading: '', location: '', timeOfDay: '', prefix: '', eighths: 8, cast });
const day = (id: string, date: string, ...sceneIds: string[]): ShootDay => ({ id, label: '', date, sceneIds });
const scenes = [scene('1', 'MAYA', 'TOM'), scene('2', 'MAYA'), scene('3', 'NURSE'), scene('4', 'TOM')];
const laid = (...days: ShootDay[]) => layOutSchedule(days, scenes).days;

describe('availability', () => {
  it('counts both ends of the dates, and one date alone as that day', () => {
    const away = [period('unavailable', '2027-03-02', '2027-03-04', ' Theatre run ')];
    expect(['2027-03-01', '2027-03-02', '2027-03-04', '2027-03-05'].map((d) => awayOn(away, d).away)).toEqual([false, true, true, false]);
    expect(awayOn(away, '2027-03-03').note).toBe('Theatre run');
    expect(awayOn([period('unavailable', '2027-03-02')], '2027-03-02').away).toBe(true);
    expect(awayOn([period('unavailable', '2027-03-02')], '2027-03-03').away).toBe(false);
    // Entered the wrong way round, or still empty.
    expect(awayOn([period('unavailable', '2027-03-04', '2027-03-02')], '2027-03-03').away).toBe(true);
    expect(awayOn([period('unavailable', ''), period('available', '')], '2027-03-03').away).toBe(false);
  });

  it('keeps someone to their available dates, less any marked not available', () => {
    const dates = [period('available', '2027-03-01', '2027-03-05'), period('available', '2027-03-10'), period('unavailable', '2027-03-03')];
    expect(['2027-02-28', '2027-03-01', '2027-03-03', '2027-03-06', '2027-03-10'].map((d) => awayOn(dates, d).away))
      .toEqual([true, false, true, true, false]);
  });

  it('is kept with the contact, without malformed dates', () => {
    const [ana, lee] = normalizeContacts([
      { ...newContact('cast', 'Maya'), availability: [{ id: 'a', kind: 'unavailable', from: '2027-03-02', to: 'soon', note: 4 }, { kind: 'maybe' }, null] },
      { ...newContact('crew', 'Director'), availability: 'never' },
    ]);
    expect(ana.availability).toEqual([{ id: 'a', kind: 'unavailable', from: '2027-03-02', to: '', note: '' }]);
    expect(lee).not.toHaveProperty('availability');
  });
});

describe('schedule conflicts', () => {
  it('warns on the day someone called cannot work, and only then', () => {
    const contacts = [person('cast', 'Maya', 'Ana Ruiz', period('unavailable', '2027-03-02', '', 'Wedding'))];
    const found = scheduleConflicts(laid(day('a', '2027-03-01', '1'), day('b', '2027-03-02', '2', '3'), day('c', '2027-03-02', '4')), contacts);
    expect(found.map((d) => d.conflicts)).toEqual([[], [
      { kind: 'unavailable', person: 'Ana Ruiz', roles: ['MAYA'], scenes: ['2'], note: 'Wedding', otherDays: [] },
    ], []]);
    expect(conflictPerson(found[1].conflicts[0])).toBe('Ana Ruiz (MAYA)');
  });

  it('takes an actor playing two characters as one person', () => {
    const contacts = [person('cast', 'Maya', 'Ana Ruiz', period('unavailable', '2027-03-01')), person('cast', 'Nurse', 'ana ruiz ')];
    const [first] = scheduleConflicts(laid(day('a', '2027-03-01', '2', '3')), contacts);
    expect(first.conflicts).toMatchObject([{ person: 'Ana Ruiz', roles: ['MAYA', 'NURSE'], scenes: ['2', '3'] }]);
    expect([...charactersAway('2027-03-01', contacts)]).toEqual([['MAYA', 'Ana Ruiz'], ['NURSE', 'Ana Ruiz']]);
    // The two parts on two days with one date are a double booking.
    const twice = scheduleConflicts(laid(day('a', '2027-04-01', '2'), day('b', '2027-04-01', '3')), contacts);
    expect(twice.map((d) => d.conflicts.map((c) => [c.kind, c.otherDays]))).toEqual([[['double-booked', [1]]], [['double-booked', [0]]]]);
  });

  it('finds a character on two days with one date before anyone is cast', () => {
    const found = scheduleConflicts(laid(day('a', '2027-03-01', '1'), day('b', '2027-03-01', '4'), day('c', '', '2')), []);
    expect(found[0].conflicts).toMatchObject([{ kind: 'double-booked', person: 'TOM', scenes: ['1'], otherDays: [1] }]);
    expect(conflictPerson(found[0].conflicts[0])).toBe('TOM');
    expect(found[2]).toEqual({ conflicts: [], unchecked: false });
  });

  it('checks crew on every day with scenes, but never as double-booked', () => {
    const contacts = [person('crew', 'Director', 'Lee', period('unavailable', '2027-03-01')), person('crew', 'Gaffer', 'Sam')];
    const found = scheduleConflicts(laid(day('a', '2027-03-01', '2'), day('b', '2027-03-01', '3'), day('c', '2027-03-01')), contacts);
    expect(found.map((d) => d.conflicts.map((c) => [c.kind, c.person, c.roles]))).toEqual([
      [['unavailable', 'Lee', ['Director']]], [['unavailable', 'Lee', ['Director']]], [],
    ]);
  });

  it('takes a crew member\'s available dates as the days they are booked, not days they are missing', () => {
    const contacts = [person('crew', 'Steadicam', 'Kim', period('available', '2027-03-01'))];
    const found = scheduleConflicts(laid(day('a', '2027-03-01', '2'), day('b', '2027-03-02', '3'), day('c', '', '4')), contacts);
    expect(found).toEqual([{ conflicts: [], unchecked: false }, { conflicts: [], unchecked: false }, { conflicts: [], unchecked: false }]);
  });

  it('takes parts whose actor is still TBC as different people', () => {
    const contacts = [person('cast', 'Maya', 'TBC'), person('cast', 'Tom', 'tbc'), person('cast', 'Nurse', '?')];
    const found = scheduleConflicts(laid(day('a', '2027-03-01', '2'), day('b', '2027-03-01', '4'), day('c', '2027-03-01', '3')), contacts);
    expect(found.flatMap((d) => d.conflicts)).toEqual([]);
  });

  it('says when a day has no date to check, only if someone working it has dates', () => {
    const contacts = [person('cast', 'Maya', 'Ana Ruiz', period('unavailable', '2027-03-02'))];
    const found = scheduleConflicts(laid(day('a', '', '2'), day('b', '', '3')), contacts);
    expect(found.map((d) => d.unchecked)).toEqual([true, false]);
  });

  it('lists them as a report', () => {
    const contacts = [person('cast', 'Maya', 'Ana Ruiz', period('unavailable', '2027-03-02', '', 'Wedding'))];
    const table = scheduleConflictsReport(laid(day('a', '2027-03-02', '1'), day('b', '2027-03-02', '4'), day('c', '', '2')), contacts);
    expect(table.rows).toEqual([
      ['Day 1', '2027-03-02', 'Not available', 'Ana Ruiz', 'MAYA', '1', 'Wedding'],
      ['Day 1', '2027-03-02', 'Two days with the same date', 'TOM', 'TOM', '1', 'Day 2'],
      ['Day 2', '2027-03-02', 'Two days with the same date', 'TOM', 'TOM', '4', 'Day 1'],
      ['Day 3', '', 'No date to check', '', '', '', ''],
    ]);
    expect(table.rows.every((row) => row.length === table.columns.length)).toBe(true);
    expect(table.summary).toBe('Conflicts: 3 · Days without a date to check: 1');
  });
});
