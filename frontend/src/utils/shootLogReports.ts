/**
 * What the script supervisor hands in, from the shoot log (utils/shootLog):
 * the take log for the cutting room, as a report, and one shoot day's daily
 * report, as tables on one PDF like a call sheet.
 */
import type { ReportTable } from '../plugins/registry';
import { t } from '../i18n';
import { formatEighths, scheduleScenes, shootDayName, shootDayTitle, type ReportInput, type ReportPart } from './scriptReports';
import { formatSceneDuration } from './scriptTiming';
import { callTime, shootDate } from './callSheet';
import { calendarDays, layOutSchedule, sceneLabel, unitKey, type ScheduledDay, type ScheduleScene } from './shootingSchedule';
import { EMPTY_LOG, type DayLog, type Setup, type ShootLog, type Take, type TakeRating } from './shootLog';

/** The part of the take log with setups whose day is no longer on the schedule. */
const NO_DAY = 'none';

export const ratingLabel = (rating: TakeRating): string => ({
  circled: () => t('tools:shootLog.rating.circled'),
  hold: () => t('tools:shootLog.rating.hold'),
  ng: () => t('tools:shootLog.rating.ng'),
  falseStart: () => t('tools:shootLog.rating.falseStart'),
})[rating]();

const takeTime = (take: Take): string => (take.seconds ? formatSceneDuration(take.seconds) : '');

/** The days with a setup on them, then the setups on none. */
export function takeLogParts(input: ReportInput): ReportPart[] {
  const setups = input.shootLog?.setups ?? [];
  const { days } = layOutSchedule(input.shootingSchedule ?? [], []);
  const known = new Set(days.map((d) => d.day.id));
  return [
    ...days.filter((d) => setups.some((s) => s.dayId === d.day.id))
      .map((d) => ({ id: d.day.id, label: [shootDayTitle(d), d.day.date].filter(Boolean).join(' · ') })),
    ...(setups.some((s) => !known.has(s.dayId)) ? [{ id: NO_DAY, label: t('tools:shootLog.noDay') }] : []),
  ];
}

/** Every take in the order shot, one to a row; a setup with none yet has a row of its own. */
export function takeLogReport(input: ReportInput): ReportTable {
  const scenes = new Map(scheduleScenes(input).flatMap((s) => (s.uid ? [[s.uid, s] as const] : [])));
  const parts = takeLogParts(input);
  const asked = input.part === undefined ? parts : parts.filter((p) => p.id === input.part);
  const dayOf = (s: Setup) => (parts.some((p) => p.id === s.dayId) ? s.dayId : NO_DAY);
  const setups = asked.flatMap((part) => (input.shootLog?.setups ?? []).filter((s) => dayOf(s) === part.id).map((setup) => ({ setup, day: part.label })));
  const takes = setups.reduce((n, { setup }) => n + setup.takes.length, 0);
  return {
    title: [t('tools:shootLog.takeLog'), input.part !== undefined ? asked[0]?.label ?? '' : ''].filter(Boolean).join(' · '),
    summary: setups.length
      ? t('tools:shootLog.takeLogSummary', { setups: setups.length, takes, circled: setups.reduce((n, { setup }) => n + circled(setup).length, 0) })
      : t('tools:shootLog.takeLogEmpty'),
    columns: [
      t('messages:reports.schedule.columns.day'), t('messages:reports.schedule.columns.scene'), t('tools:shootLog.slate'), t('tools:shootLog.shot'),
      t('tools:shootLog.take'), t('tools:shootLog.ratingLabel'), t('tools:shootLog.time'), t('tools:shootLog.cameraRoll'), t('tools:shootLog.soundRoll'), t('tools:shootLog.note'),
    ],
    rows: setups.flatMap(({ setup, day }) => {
      const lead = [day, scenes.get(setup.sceneId)?.number ?? setup.scene.number, setup.slate, setup.shot];
      if (setup.takes.length === 0) return [[...lead, '', '', '', '', '', '']];
      return setup.takes.map((take) => [
        ...lead, take.number, take.rating ? ratingLabel(take.rating) : '', takeTime(take),
        take.cameraRoll ?? '', take.soundRoll ?? '', take.note ?? '',
      ]);
    }),
  };
}

const circled = (setup: Setup): Take[] => setup.takes.filter((take) => take.rating === 'circled');

/** What was shot: scenes finished, eighths of a page, the seconds those should run, and setups. */
export interface Progress {
  scenes: number;
  eighths: number;
  seconds: number;
  setups: number;
}

/** A page is a minute, for a scene of another episode, whose own timing is not read here. */
const SECONDS_PER_EIGHTH = 60 / 8;

/** The scenes a shoot has to get through: the script's, and other episodes' that are on the schedule. */
function sceneIndex(days: readonly ScheduledDay[], scenes: readonly ScheduleScene[]): Map<string, ScheduleScene> {
  const all = new Map<string, ScheduleScene>();
  scenes.forEach((scene, i) => all.set(scene.uid ?? `#${i}`, scene));
  for (const strip of days.flatMap((d) => d.strips)) if (strip.kind === 'scene') all.set(strip.id, strip.scene);
  return all;
}

/**
 * What the days got, taken together. A scene adds no more than its own length,
 * however much was logged for it over the days; one cut or omitted since has no
 * length to go by, and adds what was logged.
 */
function progressOf(log: ShootLog, dayIds: readonly string[], scenes: ReadonlyMap<string, ScheduleScene>): Progress {
  const shot = new Map<string, { eighths: number; done: boolean }>();
  for (const id of dayIds) {
    for (const [sceneId, { eighths, done }] of Object.entries(log.days[id]?.scenes ?? {})) {
      const before = shot.get(sceneId);
      shot.set(sceneId, { eighths: (before?.eighths ?? 0) + eighths, done: done || !!before?.done });
    }
  }
  const out: Progress = { scenes: 0, eighths: 0, seconds: 0, setups: log.setups.filter((s) => dayIds.includes(s.dayId)).length };
  for (const [sceneId, { eighths, done }] of shot) {
    const scene = scenes.get(sceneId);
    const length = scene && !scene.omitted ? Math.min(eighths, scene.eighths) : eighths;
    if (done) out.scenes += 1;
    out.eighths += length;
    out.seconds += length * (scene?.seconds !== undefined && scene.eighths ? scene.seconds / scene.eighths : SECONDS_PER_EIGHTH);
  }
  return out;
}

const difference = (a: Progress, b: Progress): Progress => {
  const less = (key: keyof Progress) => Math.max(0, a[key] - b[key]);
  return { scenes: less('scenes'), eighths: less('eighths'), seconds: less('seconds'), setups: less('setups') };
};

/** The script's total, and what was shot before a day, on it, and in all; days go by date, as on the calendar. */
export function shootProgress(
  log: ShootLog | null, days: readonly ScheduledDay[], dayId: string, scenes: readonly ScheduleScene[],
): { total: Progress; before: Progress; today: Progress; toDate: Progress; left: Progress } {
  const logged = log ?? EMPTY_LOG;
  const order = calendarDays(days).flat().map((d) => d.day.id);
  const at = order.indexOf(dayId);
  const known = sceneIndex(days, scenes);
  const wanted = new Map([...known].filter(([, scene]) => !scene.omitted));
  const all = [...wanted.values()];
  const total: Progress = {
    scenes: all.length,
    eighths: all.reduce((n, s) => n + s.eighths, 0),
    seconds: all.reduce((n, s) => n + (s.seconds ?? s.eighths * SECONDS_PER_EIGHTH), 0),
    setups: logged.setups.length,
  };
  const before = progressOf(logged, order.slice(0, at), known);
  const toDate = progressOf(logged, order.slice(0, at + 1), known);
  // A scene shot and then cut or omitted counts as shot, but not towards what the script still needs.
  const useful = progressOf({
    ...logged,
    days: Object.fromEntries(Object.entries(logged.days).map(([id, day]) =>
      [id, { ...day, scenes: Object.fromEntries(Object.entries(day.scenes).filter(([sceneId]) => wanted.has(sceneId))) }])),
  }, order.slice(0, at + 1), known);
  return { total, before, today: difference(toDate, before), toDate, left: { ...difference(total, useful), setups: 0 } };
}

/** What a scene has left to shoot, in eighths, leaving out what one day got of it. */
export function eighthsLeft(log: ShootLog | null, sceneId: string, eighths: number, exceptDay: string): number {
  const shot = Object.entries(log?.days ?? {}).reduce((n, [id, day]) => n + (id === exceptDay ? 0 : day.scenes[sceneId]?.eighths ?? 0), 0);
  return Math.max(0, eighths - shot);
}

/** The scenes a day's log is about: those scheduled on it, in shooting order, then any others something was logged for. */
export function loggedScenes(log: ShootLog | null, day: ScheduledDay, days: readonly ScheduledDay[], scenes: readonly ScheduleScene[]): Array<{ id: string; scene: ScheduleScene }> {
  const known = sceneIndex(days, scenes);
  const setups = (log?.setups ?? []).filter((s) => s.dayId === day.day.id);
  const ids = new Set([
    ...day.strips.filter((s) => s.kind === 'scene').map((s) => s.id),
    ...setups.map((s) => s.sceneId),
    ...Object.keys(log?.days[day.day.id]?.scenes ?? {}),
  ]);
  return [...ids].flatMap((id) => {
    const scene = known.get(id);
    if (scene) return [{ id, scene }];
    // Cut from the script since: what its setups remember of it.
    const last = setups.filter((s) => s.sceneId === id).pop();
    return last ? [{ id, scene: { uid: null, ...last.scene, location: last.scene.heading, timeOfDay: '', prefix: '', eighths: 0, cast: [] } }] : [];
  });
}

/** One shoot day's daily report: its times, the shoot's progress, the scenes, the setups and the notes. */
export function dailyReport(log: ShootLog | null, days: readonly ScheduledDay[], dayId: string, scenes: readonly ScheduleScene[]): ReportTable[] {
  const day = days.find((d) => d.day.id === dayId)!;
  const logged: DayLog = log?.days[dayId] ?? { scenes: {} };
  const setups = (log?.setups ?? []).filter((s) => s.dayId === dayId);
  const time = (value: string | undefined) => (value ? callTime(value) : '');
  const progress = shootProgress(log, days, dayId, scenes);
  const row = (label: string, p: Progress, setupCount: number | '') =>
    [label, p.scenes, formatEighths(p.eighths), formatSceneDuration(p.seconds), setupCount];
  const tables: ReportTable[] = [
    {
      title: t('tools:shootLog.dailyTitle', { day: shootDayTitle(day) }),
      summary: [
        t('messages:reports.callSheet.dayOf', { number: day.number, total: days.filter((d) => unitKey(d.day.unit) === unitKey(day.day.unit)).length }),
        day.day.label ? '' : shootDayName(day), shootDate(day.day.date),
      ].filter((part) => part && part !== shootDayName(day)).join(' · '),
      columns: [
        t('tools:schedule.crewCall'), t('tools:shootLog.firstShot'), t('tools:shootLog.mealFrom'), t('tools:shootLog.mealTo'), t('tools:shootLog.wrap'),
      ],
      rows: [[time(day.day.callTime), time(logged.firstShot), time(logged.mealFrom), time(logged.mealTo), time(logged.wrap)]],
    },
    {
      title: t('tools:shootLog.progress'),
      columns: [
        '', t('tools:shootLog.scenesDone'), t('messages:reports.schedule.columns.pages'), t('messages:reports.scenes.columns.estTime'), t('tools:shootLog.setups'),
      ],
      rows: [
        row(t('tools:shootLog.inScript'), progress.total, ''),
        row(t('tools:shootLog.before'), progress.before, progress.before.setups),
        row(t('tools:shootLog.thisDay'), progress.today, progress.today.setups),
        row(t('tools:shootLog.toDate'), progress.toDate, progress.toDate.setups),
        row(t('tools:shootLog.left'), progress.left, ''),
      ],
    },
    {
      title: t('tools:shootLog.scenes'),
      columns: [
        t('messages:reports.schedule.columns.scene'), t('messages:reports.schedule.columns.set'), t('messages:reports.schedule.columns.time'),
        t('tools:shootLog.state'), t('tools:shootLog.pagesShot'), t('tools:shootLog.setups'),
      ],
      rows: loggedScenes(log, day, days, scenes).map(({ id, scene }) => {
        const shot = logged.scenes[id];
        return [
          sceneLabel(scene), [scene.prefix, scene.location].filter(Boolean).join(' '), scene.timeOfDay,
          shot ? (shot.done ? t('tools:shootLog.done') : t('tools:shootLog.partShot')) : t('tools:shootLog.notShot'),
          shot ? formatEighths(shot.eighths) : '', setups.filter((s) => s.sceneId === id).length,
        ];
      }),
    },
    {
      title: t('tools:shootLog.setups'),
      columns: [t('tools:shootLog.slate'), t('tools:shootLog.shot'), t('tools:shootLog.takes'), t('tools:shootLog.rating.circled'), t('tools:shootLog.time')],
      rows: setups.map((s) => [
        s.slate, s.shot, s.takes.length, circled(s).map((take) => take.number).join(', '),
        formatSceneDuration(s.takes.reduce((n, take) => n + (take.seconds ?? 0), 0)),
      ]),
    },
  ];
  const notes = (logged.notes ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (notes.length) tables.push({ title: t('messages:reports.callSheet.notes'), columns: [t('messages:reports.callSheet.notes')], rows: notes.map((l) => [l]) });
  return tables;
}
