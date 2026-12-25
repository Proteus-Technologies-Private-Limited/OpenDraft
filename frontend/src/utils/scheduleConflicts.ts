/**
 * What stands in the way of the Shooting Schedule: a shoot day on a date
 * someone cannot work, and a person working two shoot days with one date, as
 * two units shooting at once can ask of them. The dates come from Cast & Crew
 * (utils/productionContacts).
 *
 * People are matched by name, so an actor playing two characters is one
 * person: dates given beside either character count for both. A character with
 * no actor yet is a person of their own, and so is each part whose actor is
 * written as TBC or the like. The crew are taken to work every shoot day of
 * their unit, but only dates they are not available are checked: a day
 * player's "only available" dates are the days they are booked.
 */
import type { ReportTable } from '../plugins/registry';
import { t } from '../i18n';
import { characterKey } from './nodeText';
import { crewFor, type AvailabilityPeriod, type ProductionContact } from './productionContacts';
import { shootDayTitle } from './scriptReports';
import { sceneLabel, scheduleUnits, type ScheduledDay } from './shootingSchedule';

interface Person {
  name: string;
  periods: AvailabilityPeriod[];
}

export interface ScheduleConflict {
  kind: 'unavailable' | 'double-booked';
  /** The actor or crew member, or the character when no actor is named. */
  person: string;
  /** The characters played that day, or the crew member's jobs. */
  roles: string[];
  /** The numbers of the scenes they are in that day, another episode's with its title; none for crew. */
  scenes: string[];
  /** Why they are not available, when a reason was given. */
  note: string;
  /** Indexes of the other days with the same date, for a double booking. */
  otherDays: number[];
}

export interface DayConflicts {
  conflicts: ScheduleConflict[];
  /** The day has no date, and someone who works it has dates to check. */
  unchecked: boolean;
}

/** A period's first and last date in order, a lone date standing for one day; null while it has neither. */
function span(period: AvailabilityPeriod): [string, string] | null {
  const from = period.from || period.to;
  const to = period.to || period.from;
  if (!from) return null;
  return from <= to ? [from, to] : [to, from];
}

/**
 * Whether the periods rule out `date`, and the reason given. Someone with
 * "only available" dates can work on those alone; dates marked not available
 * always count, inside them or not.
 */
export function awayOn(periods: readonly AvailabilityPeriod[], date: string): { away: boolean; note: string } {
  const dated = periods.flatMap((period) => {
    const range = span(period);
    return range ? [{ period, covers: range[0] <= date && date <= range[1] }] : [];
  });
  const off = dated.find((d) => d.period.kind === 'unavailable' && d.covers);
  if (off) return { away: true, note: off.period.note.trim() };
  const windows = dated.filter((d) => d.period.kind === 'available');
  return { away: windows.length > 0 && !windows.some((d) => d.covers), note: '' };
}

/** A name written while the part is still open: TBC, TBD, TBA, ?, a dash. */
const PLACEHOLDER = /^(?:tb[acd]\.?|n\/?a|to be (?:cast|confirmed|decided|announced)|[?\-–—.]+)$/i;

/** The people behind the contacts: who plays each character, and who each crew contact is. */
function collectPeople(contacts: readonly ProductionContact[]) {
  const named = new Map<string, Person>();
  const personFor = (c: ProductionContact): Person => {
    const name = c.name.trim();
    const key = name.toLocaleUpperCase();
    // "TBC" written for three roles is three people still to be found, not one.
    const real = name && !PLACEHOLDER.test(name);
    const person = (real && named.get(key)) || { name: name || c.role.trim(), periods: [] };
    if (real) named.set(key, person);
    person.periods.push(...(c.availability ?? []));
    return person;
  };
  const cast = new Map<string, Person>();
  const crew = new Map<ProductionContact, Person>();
  for (const c of contacts) {
    if (c.department === 'crew') {
      crew.set(c, personFor(c));
      continue;
    }
    // The first contact listed for a character plays them, as on a call sheet (castFor).
    const character = characterKey(c.role);
    if (character && !cast.has(character)) cast.set(character, personFor(c));
  }
  return { cast, crew };
}

/** Each day's conflicts, in the order of `days`. */
export function scheduleConflicts(days: readonly ScheduledDay[], contacts: readonly ProductionContact[]): DayConflicts[] {
  const { cast, crew } = collectPeople(contacts);
  const units = scheduleUnits(days.map((d) => d.day));
  const uncast = new Map<string, Person>();
  const playing = (character: string): Person => {
    const key = characterKey(character);
    const person = cast.get(key) ?? uncast.get(key) ?? { name: character, periods: [] };
    if (!cast.has(key)) uncast.set(key, person);
    return person;
  };

  const working = days.map((d) => {
    const people = new Map<Person, { roles: Set<string>; scenes: string[] }>();
    for (const scene of d.scenes) {
      for (const character of scene.cast) {
        const person = playing(character);
        const work = people.get(person) ?? { roles: new Set<string>(), scenes: [] };
        work.roles.add(character);
        if (!work.scenes.includes(sceneLabel(scene))) work.scenes.push(sceneLabel(scene));
        people.set(person, work);
      }
    }
    return people;
  });

  return days.map(({ day, scenes }, index) => {
    const called = [...working[index]].map(([person, work]) => ({ person, roles: [...work.roles], scenes: work.scenes, crew: false }));
    if (scenes.length > 0) {
      const jobs = new Map<Person, string[]>();
      for (const c of crewFor(contacts, day.unit, units)) {
        const person = crew.get(c)!;
        jobs.set(person, [...(jobs.get(person) ?? []), c.role.trim()].filter(Boolean));
      }
      for (const [person, roles] of jobs) {
        if (!working[index].has(person)) called.push({ person, roles, scenes: [], crew: true });
      }
    }
    // The schedule does not say which days a crew member works, so their "only available" dates
    // say which days they are booked for, not days they are missing: only dates off count.
    const checked = (c: (typeof called)[number]) => (c.crew ? c.person.periods.filter((p) => p.kind === 'unavailable') : c.person.periods);
    if (!day.date) return { conflicts: [], unchecked: called.some((c) => checked(c).some((p) => span(p) !== null)) };

    const conflicts = called.flatMap((c): ScheduleConflict[] => {
      const { person, roles, scenes: numbers } = c;
      const found: ScheduleConflict[] = [];
      const { away, note } = awayOn(checked(c), day.date);
      const base = { person: person.name, roles, scenes: numbers };
      if (away) found.push({ ...base, kind: 'unavailable', note, otherDays: [] });
      const otherDays = days.flatMap((other, i) => (
        i !== index && other.day.date === day.date && working[index].has(person) && working[i].has(person) ? [i] : []));
      if (otherDays.length) found.push({ ...base, kind: 'double-booked', note: '', otherDays });
      return found;
    });
    return { conflicts, unchecked: false };
  });
}

/** The characters whose actor cannot work on `date`, by characterKey, each with the person's name. */
export function charactersAway(date: string, contacts: readonly ProductionContact[]): Map<string, string> {
  if (!date) return new Map();
  return new Map([...collectPeople(contacts).cast]
    .filter(([, person]) => awayOn(person.periods, date).away)
    .map(([character, person]) => [character, person.name]));
}

/** Who a conflict is about: "Ana Ruiz (MAYA)", or the character alone when no actor is named. */
export function conflictPerson({ person, roles }: Pick<ScheduleConflict, 'person' | 'roles'>): string {
  const others = roles.filter((role) => characterKey(role) !== characterKey(person));
  return others.length ? `${person} (${others.join(', ')})` : person;
}

/** Tools → Analytics → Reports → Schedule Conflicts. */
export function scheduleConflictsReport(days: readonly ScheduledDay[], contacts: readonly ProductionContact[]): ReportTable {
  const found = scheduleConflicts(days, contacts);
  const rows = days.flatMap((d, i) => {
    const start = [shootDayTitle(d), d.day.date];
    if (found[i].unchecked) return [[...start, t('messages:reports.conflicts.undated'), '', '', '', '']];
    return found[i].conflicts.map((c) => [
      ...start,
      c.kind === 'unavailable' ? t('messages:reports.conflicts.unavailable') : t('messages:reports.conflicts.doubleBooked'),
      c.person, c.roles.join(', '), c.scenes.join(', '),
      c.kind === 'unavailable' ? c.note : c.otherDays.map((o) => shootDayTitle(days[o])).join(', '),
    ]);
  });
  return {
    title: t('messages:reports.conflicts.label'),
    summary: t('messages:reports.conflicts.summary', {
      number: found.reduce((n, d) => n + d.conflicts.length, 0), undated: found.filter((d) => d.unchecked).length,
    }),
    columns: [
      t('messages:reports.schedule.columns.day'), t('messages:reports.schedule.columns.date'),
      t('messages:reports.conflicts.columns.problem'), t('messages:reports.conflicts.columns.person'),
      t('messages:reports.conflicts.columns.role'), t('messages:reports.callSheet.scenes'),
      t('messages:reports.conflicts.columns.details'),
    ],
    rows,
  };
}
