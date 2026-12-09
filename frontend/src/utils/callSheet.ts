/**
 * A call sheet for one shoot day of the Shooting Schedule: the day's scenes
 * in shooting order, the cast called with their numbers, the locations with
 * the address and contact from Location Profiles, and the day's notes.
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
import { formatEighths } from './scriptReports';
import type { ScheduledDay } from './shootingSchedule';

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

export function callSheet(days: ScheduledDay[], index: number, locations: readonly LocationEntry[]): ReportTable[] {
  const day = days[index];
  const numbers = new Map(dayOutOfDays(days.map((d) => new Set(d.scenes.flatMap((s) => s.cast))))
    .map((p, i) => [p.name, i + 1]));
  const name = day.day.label || t('messages:reports.schedule.dayN', { number: day.number });
  const castNumbers = (cast: string[]) => cast.map((c) => numbers.get(c)).filter((n) => n !== undefined)
    .sort((a, b) => a - b).join(', ');

  const tables: ReportTable[] = [{
    title: t('messages:reports.callSheet.title', { day: name }),
    summary: [
      t('messages:reports.callSheet.dayOf', { number: day.number, total: days.length }),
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
        strip.scene.number, [strip.scene.prefix, strip.scene.location].filter(Boolean).join(' '),
        strip.scene.timeOfDay, formatEighths(strip.scene.eighths), castNumbers(strip.scene.cast),
      ])),
  }];

  const cast = [...new Set(day.scenes.flatMap((s) => s.cast))].sort((a, b) => (numbers.get(a) ?? 0) - (numbers.get(b) ?? 0));
  tables.push({
    title: t('messages:reports.callSheet.cast'),
    columns: ['#', t('messages:reports.schedule.columns.cast'), t('messages:reports.callSheet.scenes')],
    rows: cast.map((c) => [numbers.get(c) ?? '', c, day.scenes.filter((s) => s.cast.includes(c)).map((s) => s.number).join(', ')]),
  });

  const places = new Map<string, string[]>();
  for (const s of day.scenes) {
    if (s.location) places.set(s.location, [...(places.get(s.location) ?? []), s.number]);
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

  const notes = (day.day.notes ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (notes.length) {
    tables.push({ title: t('messages:reports.callSheet.notes'), columns: [t('messages:reports.callSheet.notes')], rows: notes.map((l) => [l]) });
  }
  return tables;
}
