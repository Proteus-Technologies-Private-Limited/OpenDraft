/**
 * A call sheet for one shoot day of the Shooting Schedule: the day's scenes
 * in shooting order, the cast called with their numbers, the locations with
 * the address and contact from Location Profiles, the crew and the cast's
 * actors from Cast & Crew (utils/productionContacts), and the day's notes.
 *
 * Cast numbers are the Day Out of Days order, so a number means the same
 * person on every call sheet and on that report.
 */
import type { ReportTable } from '../plugins/registry';
import type { LocationEntry } from '../services/api';
import { t } from '../i18n';
import { formatDate, formatTime } from '../i18n/format';
import { dayOutOfDays } from './dayOutOfDays';
import { locationNamed } from './locationData';
import { formatEighths, shootDayTitle } from './scriptReports';
import { castFor, crewFor, type ProductionContact } from './productionContacts';
import { calendarDays, sceneLabel, scheduleUnits, unitKey, type ScheduledDay } from './shootingSchedule';

/** A YYYY-MM-DD shoot date as the reader's language writes it, on that calendar day wherever they are. */
export function shootDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return date ? formatDate(new Date(y, m - 1, d), { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) : '';
}

/** An HH:MM crew call as the reader's language writes a time. */
export function callTime(time: string): string {
  const [h, m] = time.split(':').map(Number);
  return formatTime(new Date(2000, 0, 1, h, m), { hour: 'numeric', minute: '2-digit' });
}

/** The characters in cast-number order: the Day Out of Days order across the schedule. */
export function castOrder(days: readonly ScheduledDay[]): string[] {
  return dayOutOfDays(calendarDays(days).map((group) => new Set(group.flatMap((d) => d.scenes.flatMap((s) => s.cast))))).map((p) => p.name);
}

export function callSheet(
  days: ScheduledDay[], index: number, locations: readonly LocationEntry[], contacts: readonly ProductionContact[] = [],
): ReportTable[] {
  const day = days[index];
  const numbers = new Map(castOrder(days).map((name, i) => [name, i + 1]));
  const name = shootDayTitle(day);
  const unitDays = days.filter((d) => unitKey(d.day.unit) === unitKey(day.day.unit)).length;
  const castNumbers = (cast: string[]) => cast.map((c) => numbers.get(c)).filter((n) => n !== undefined)
    .sort((a, b) => a - b).join(', ');

  const tables: ReportTable[] = [{
    title: t('messages:reports.callSheet.title', { day: name }),
    summary: [
      t('messages:reports.callSheet.dayOf', { number: day.number, total: unitDays }),
      shootDate(day.day.date),
      day.day.callTime ? t('messages:reports.callSheet.crewCall', { time: callTime(day.day.callTime) }) : '',
      t('messages:reports.callSheet.pages', { pages: formatEighths(day.eighths) }),
    ].filter(Boolean).join(' · '),
    columns: [
      t('messages:reports.schedule.columns.scene'), t('messages:reports.schedule.columns.set'),
      t('messages:reports.schedule.columns.time'), t('messages:reports.schedule.columns.pages'),
      t('messages:reports.callSheet.castNumbers'),
    ],
    rows: day.strips.map((strip) => (strip.kind === 'banner'
      ? [t('messages:reports.schedule.banner'), strip.text, '', '', '']
      : [
        sceneLabel(strip.scene), [strip.scene.prefix, strip.scene.location].filter(Boolean).join(' '),
        strip.scene.timeOfDay, formatEighths(strip.scene.eighths), castNumbers(strip.scene.cast),
      ])),
  }];

  const cast = [...new Set(day.scenes.flatMap((s) => s.cast))].sort((a, b) => (numbers.get(a) ?? 0) - (numbers.get(b) ?? 0));
  const scenesOf = (c: string) => day.scenes.filter((s) => s.cast.includes(c)).map(sceneLabel).join(', ');
  // The actor and phone columns appear once an actor is named for someone
  // called that day, so a sheet without them stays as narrow as before.
  const actors = cast.some((c) => {
    const actor = castFor(contacts, c);
    return !!actor && !!(actor.name.trim() || actor.phone.trim());
  });
  tables.push({
    title: t('messages:reports.callSheet.cast'),
    columns: actors
      ? ['#', t('messages:reports.schedule.columns.cast'), t('messages:reports.callSheet.actor'), t('messages:reports.callSheet.phone'), t('messages:reports.callSheet.scenes')]
      : ['#', t('messages:reports.schedule.columns.cast'), t('messages:reports.callSheet.scenes')],
    rows: cast.map((c) => {
      if (!actors) return [numbers.get(c) ?? '', c, scenesOf(c)];
      const actor = castFor(contacts, c);
      return [numbers.get(c) ?? '', c, actor?.name ?? '', actor?.phone ?? '', scenesOf(c)];
    }),
  });

  const places = new Map<string, string[]>();
  for (const s of day.scenes) {
    if (s.location) places.set(s.location, [...(places.get(s.location) ?? []), sceneLabel(s)]);
  }
  tables.push({
    title: t('messages:reports.callSheet.locations'),
    columns: [
      t('messages:reports.callSheet.location'), t('messages:reports.callSheet.address'),
      t('messages:reports.callSheet.contact'), t('messages:reports.callSheet.scenes'),
    ],
    rows: [...places].map(([place, scenes]) => {
      const record = locationNamed(locations, place);
      return [record?.fullName || place, record?.address ?? '', record?.contact ?? '', scenes.join(', ')];
    }),
  });

  const crew = crewFor(contacts, day.day.unit, scheduleUnits(days.map((d) => d.day))).filter((c) => (c.role.trim() || c.name.trim()));
  if (crew.length) {
    tables.push({
      title: t('messages:reports.callSheet.crew'),
      columns: [
        t('messages:reports.callSheet.role'), t('messages:reports.callSheet.name'),
        t('messages:reports.callSheet.phone'), t('messages:reports.callSheet.email'),
      ],
      rows: crew.map((c) => [c.role, c.name, c.phone, c.email]),
    });
  }

  const notes = (day.day.notes ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (notes.length) {
    tables.push({ title: t('messages:reports.callSheet.notes'), columns: [t('messages:reports.callSheet.notes')], rows: notes.map((l) => [l]) });
  }
  return tables;
}
