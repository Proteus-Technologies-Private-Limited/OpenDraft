/**
 * How old each character is in each scene, from the date of birth on their
 * profile and the date the scene happens.
 *
 * A date is written as a year, a year and month, or a full day: "1994",
 * "1994-06", "1994-06-12". Any year from 1 to 9999 will do, so a story with a
 * calendar of its own counts too. Dates that leave the birthday open give both
 * possible ages ("29–30") rather than a guess.
 *
 * Few scenes need a date typed. In order, a scene's date is:
 * 1. its own (Scene Details, `storyDate`);
 * 2. a year its heading gives, for that scene only: `INT. BARN - DAY (1994)`, `EXT. FARM - DAY - 1994`;
 * 3. the date typed for a scene on the same story day;
 * 4. the date typed for the nearest scene before it.
 * A heading's year is not carried on: the scene after a flashback is back in
 * the story's own time.
 */
import { t } from '../i18n';
import type { CharacterProfile } from '../stores/editorStore';
import { characterKey, singleLine } from './nodeText';

const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysIn = (y: number, m: number) => (m === 2 && !isLeap(y) ? 28 : DAYS[m - 1]);

/** Decimal digits of any script as 0–9: "۱۹۹۴" is "1994". */
function latinDigits(value: string): string {
  return value.replace(/\p{Nd}/gu, (digit) => {
    const cp = digit.codePointAt(0)!;
    let start = cp;
    while (/^\p{Nd}$/u.test(String.fromCodePoint(start - 1))) start--;
    return String((cp - start) % 10);
  });
}

/** A date as it is kept ("1994", "1994-06", "1994-06-12"), or '' for anything that is not one. */
export function cleanStoryDate(value: unknown): string {
  if (typeof value !== 'string') return '';
  const m = /^(\d{1,4})(?:\s*[-/.]\s*(\d{1,2})(?:\s*[-/.]\s*(\d{1,2}))?)?$/.exec(latinDigits(singleLine(value)).trim());
  if (!m) return '';
  const [year, month, day] = m.slice(1).map((part) => (part === undefined ? null : Number(part)));
  if (!year || (month !== null && (month < 1 || month > 12))) return '';
  if (day !== null && (day < 1 || day > daysIn(year, month!))) return '';
  return [String(year), month, day].filter((part) => part !== null).map((part) => String(part).padStart(2, '0')).join('-');
}

type Day = [year: number, month: number, day: number];

/** The first and last day a kept date can mean. */
function span(date: string): [Day, Day] {
  const [y, m, d] = date.split('-').map(Number);
  const last = m ?? 12;
  return [[y, m ?? 1, d ?? 1], [y, last, d ?? daysIn(y, last)]];
}

/** Whole years from one day to another; negative when the second comes first. */
function yearsBetween(from: Day, to: Day): number {
  const before = to[1] < from[1] || (to[1] === from[1] && to[2] < from[2]);
  return to[0] - from[0] - (before ? 1 : 0);
}

export interface Age {
  min: number;
  max: number;
}

/** The ages someone born on one date can be on another; 'unborn' before the birth, null when a date is missing. */
export function ageOn(birthDate: string | undefined, storyDate: string | undefined): Age | 'unborn' | null {
  const born = cleanStoryDate(birthDate);
  const now = cleanStoryDate(storyDate);
  if (!born || !now) return null;
  const [bornFirst, bornLast] = span(born);
  const [nowFirst, nowLast] = span(now);
  const max = yearsBetween(bornFirst, nowLast);
  return max < 0 ? 'unborn' : { min: Math.max(0, yearsBetween(bornLast, nowFirst)), max };
}

/** An age as a table shows it: "12", "29–30" or "Not born yet". */
export function ageText(age: Age | 'unborn'): string {
  if (age === 'unborn') return t('messages:reports.characterAges.notBorn');
  return age.min === age.max ? String(age.min) : `${age.min}–${age.max}`;
}

/** An age beside a name: "Age 12". */
export function ageLabel(age: Age | 'unborn'): string {
  return age === 'unborn' ? ageText(age) : t('messages:reports.characterAges.aged', { age: ageText(age) });
}

/** The dates of birth on the profiles, by character key. */
export function birthDates(profiles: readonly CharacterProfile[]): Map<string, string> {
  return new Map(profiles.flatMap((p) => {
    const date = cleanStoryDate(p.birthDate);
    return date ? [[characterKey(p.name), date] as const] : [];
  }));
}

const YEAR = /^(?:FLASHBACK(?: TO)? )?(1[5-9]\d\d|2[01]\d\d)$/i;

/**
 * The year a scene heading gives, or ''. Only a year standing by itself counts:
 * in brackets, after FLASHBACK, or after the last dash. A number between two
 * dashes is more often a room (`INT. HOTEL - 1802 - DAY`), and `INT. ROOM 1802
 * - DAY` is no date either. Nor is a heading with two different years.
 */
export function headingYear(heading: string): string {
  const line = singleLine(heading);
  const bracketed = [...line.matchAll(/[([]([^)\]]*)[)\]]/g)].flatMap((m) => m[1].split(/[,;–—-]/));
  const parts = line.replace(/[([][^)\]]*[)\]]/g, '').split(/\s+[-–—]+\s+/).slice(1);
  const dashed = parts.filter((part, i) => i === parts.length - 1 || /^FLASHBACK\b/i.test(part.trim()));
  const years = new Set([...bracketed, ...dashed].flatMap((part) => YEAR.exec(part.trim())?.[1] ?? []));
  return years.size === 1 ? [...years][0] : '';
}

/** What a scene's date is worked out from. */
export interface DatedScene {
  number: string;
  heading: string;
  storyDate?: string;
  storyDay?: string;
}

export interface SceneDate {
  date: string;
  source: 'own' | 'heading' | 'scene';
  /** The number of the scene the date comes from, for source 'scene'. */
  scene?: string;
}

/** Each scene's date and where it comes from, in the order given; null for one with none. */
export function sceneDates(scenes: readonly DatedScene[]): Array<SceneDate | null> {
  const given = scenes.map((s): SceneDate | null => {
    if (s.storyDate) return { date: s.storyDate, source: 'own' };
    const year = headingYear(s.heading);
    return year ? { date: year, source: 'heading' } : null;
  });
  const byDay = new Map<string, SceneDate>();
  scenes.forEach((s, i) => {
    const date = given[i];
    if (date?.source === 'own' && s.storyDay && !byDay.has(s.storyDay)) byDay.set(s.storyDay, { date: date.date, source: 'scene', scene: s.number });
  });
  let before: SceneDate | null = null;
  return scenes.map((s, i) => {
    const own = given[i];
    if (own) {
      if (own.source === 'own') before = { date: own.date, source: 'scene', scene: s.number };
      return own;
    }
    const sameDay = s.storyDay ? byDay.get(s.storyDay) : undefined;
    if (sameDay) before = sameDay;
    return before;
  });
}

/** The dates of the scenes a panel lists, by their place in the script. */
export function briefDates(briefs: ReadonlyArray<{ index: number; number: string | null; heading: string; details: { storyDate?: string; storyDay?: string } }>): Array<SceneDate | null> {
  return sceneDates(briefs.map((b) => ({
    number: b.number ?? String(b.index + 1), heading: b.heading, storyDate: b.details.storyDate, storyDay: b.details.storyDay,
  })));
}
