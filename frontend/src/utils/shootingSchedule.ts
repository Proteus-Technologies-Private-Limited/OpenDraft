/**
 * The shooting schedule: the script's scenes grouped into shoot days, in the
 * order they will be shot, with each scene's length in eighths of a page.
 *
 * A day lists its scenes by the scene heading's stable id (`sceneUid`, as Beat
 * Board links use — utils/beatScenes), so renumbering, moving or editing a
 * scene keeps it on its day. A scene that is deleted leaves its id behind and
 * reads as missing until the writer removes it; undoing the deletion brings it
 * back. Saved with the script as `_shootingSchedule` (utils/saveContent).
 *
 * A day can also hold banners — a line of text between its strips, such as
 * "Company move" or "Lunch". A banner sits in `sceneIds` as `banner:<id>`, so
 * it keeps its place as scenes move around it, and its text is in `banners`.
 *
 * It is not written to .fdx or .fountain: `sceneUid` does not survive either
 * format, so a schedule carried through one would point at no scene. An
 * import starts with none (resetStoresForImport).
 */
import { uuid } from './uuid';

export interface ShootDay {
  id: string;
  /** What the day is called on the schedule; empty reads as "Day N". */
  label: string;
  /** The shoot date, YYYY-MM-DD, when one is set. */
  date: string;
  /** Scene ids in shooting order, with the day's banner ids among them. */
  sceneIds: string[];
  /** Each banner's text, by its id in `sceneIds`. */
  banners?: Record<string, string>;
  /** The general crew call, HH:MM, for the call sheet. */
  callTime?: string;
  /** Free text for the call sheet: crew calls, weather, the nearest hospital. */
  notes?: string;
}

const BANNER = 'banner:';
export const isBanner = (id: string): boolean => id.startsWith(BANNER);
export const newBannerId = (): string => `${BANNER}${uuid()}`;

const KNOWN_FIELDS = new Set(['id', 'label', 'date', 'sceneIds', 'banners', 'callTime', 'notes']);

/** A schedule as a file or a collaborator sent it, made safe to use. */
export function normalizeSchedule(raw: unknown): ShootDay[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const days: ShootDay[] = [];
  for (const day of raw) {
    if (!day || typeof day !== 'object') continue;
    const d = day as Record<string, unknown>;
    const id = typeof d.id === 'string' && d.id ? d.id : uuid();
    // A scene is shot on one day: a second listing of it is dropped.
    const sceneIds = (Array.isArray(d.sceneIds) ? d.sceneIds : [])
      .filter((s): s is string => typeof s === 'string' && !!s && !seen.has(s));
    sceneIds.forEach((s) => seen.add(s));
    const texts = d.banners && typeof d.banners === 'object' ? d.banners as Record<string, unknown> : {};
    const banners: Record<string, string> = {};
    for (const b of sceneIds.filter(isBanner)) banners[b] = typeof texts[b] === 'string' ? texts[b] as string : '';
    // Fields this version does not know are kept, so an older app saving a newer file loses nothing.
    const unknown = Object.fromEntries(Object.entries(d).filter(([key]) => !KNOWN_FIELDS.has(key)));
    days.push({
      ...unknown,
      id,
      label: typeof d.label === 'string' ? d.label : '',
      date: typeof d.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d.date : '',
      sceneIds,
      ...(Object.keys(banners).length ? { banners } : {}),
      ...(typeof d.callTime === 'string' && /^\d{2}:\d{2}$/.test(d.callTime) ? { callTime: d.callTime } : {}),
      ...(typeof d.notes === 'string' && d.notes ? { notes: d.notes } : {}),
    });
  }
  return days;
}

export const newShootDay = (): ShootDay => ({ id: uuid(), label: '', date: '', sceneIds: [] });

/** The schedule with the scene on `dayId`, at the end, and off any other day. */
export function assignScene(days: ShootDay[], sceneId: string, dayId: string | null): ShootDay[] {
  return days.map((day) => {
    const without = day.sceneIds.filter((s) => s !== sceneId);
    return { ...day, sceneIds: day.id === dayId ? [...without, sceneId] : without };
  });
}

/**
 * The schedule with the strip (a scene or a banner) put on `dayId` just before
 * `beforeId`, or at the end of the day when that is null or not on it. A null
 * day takes a scene off the schedule; a banner taken off a day is gone.
 */
export function placeStrip(days: ShootDay[], stripId: string, dayId: string | null, beforeId: string | null): ShootDay[] {
  const from = days.find((d) => d.sceneIds.includes(stripId));
  // Dropped on itself, or just before the strip it already precedes: nothing moves.
  if (from && from.id === dayId && beforeId !== null) {
    const at = from.sceneIds.indexOf(stripId);
    if (beforeId === stripId || from.sceneIds[at + 1] === beforeId) return days;
  }
  if (from && from.id === dayId && beforeId === null && from.sceneIds[from.sceneIds.length - 1] === stripId) return days;
  if (!from && dayId === null) return days;
  const text = isBanner(stripId) ? from?.banners?.[stripId] ?? '' : null;
  return days.map((day) => {
    const ids = day.sceneIds.filter((s) => s !== stripId);
    let banners = day.banners;
    if (text !== null && banners && stripId in banners && day.id !== dayId) {
      banners = { ...banners };
      delete banners[stripId];
    }
    if (day.id === dayId) {
      const at = beforeId && beforeId !== stripId ? ids.indexOf(beforeId) : -1;
      ids.splice(at < 0 ? ids.length : at, 0, stripId);
      if (text !== null) banners = { ...banners, [stripId]: text };
    }
    const next: ShootDay = { ...day, sceneIds: ids };
    if (banners && Object.keys(banners).length) next.banners = banners;
    else delete next.banners;
    return next;
  });
}

/** Move one item of a list by `delta` places, staying inside it. */
export function moveItem<T>(list: readonly T[], index: number, delta: number): T[] {
  const to = Math.max(0, Math.min(list.length - 1, index + delta));
  if (to === index || index < 0 || index >= list.length) return [...list];
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(to, 0, item);
  return next;
}

/** A scene as the schedule shows it. */
export interface ScheduleScene {
  uid: string | null;
  number: string;
  heading: string;
  location: string;
  timeOfDay: string;
  /** INT., EXT. … */
  prefix: string;
  eighths: number;
  /** Who is in the scene, speaking or not. */
  cast: string[];
}

/** A row of a day as the stripboard shows it: a scene's strip, or a banner. */
export type DayStrip = { kind: 'scene'; scene: ScheduleScene } | { kind: 'banner'; id: string; text: string };

export interface ScheduledDay {
  day: ShootDay;
  /** Its place in the schedule, from 1. */
  number: number;
  scenes: ScheduleScene[];
  /** The scenes and banners in shooting order. */
  strips: DayStrip[];
  /** Ids the day lists whose scene is no longer in the script. */
  missing: string[];
  eighths: number;
}

/** The schedule laid out against the script: each day's scenes, and those on no day. */
export function layOutSchedule(days: ShootDay[], scenes: ScheduleScene[]): { days: ScheduledDay[]; unscheduled: ScheduleScene[] } {
  const byUid = new Map(scenes.filter((s) => s.uid).map((s) => [s.uid as string, s]));
  const placed = new Set<string>();
  const laidOut = days.map((day, i) => {
    const found: ScheduleScene[] = [];
    const strips: DayStrip[] = [];
    const missing: string[] = [];
    for (const id of day.sceneIds) {
      if (isBanner(id)) { strips.push({ kind: 'banner', id, text: day.banners?.[id] ?? '' }); continue; }
      const scene = byUid.get(id);
      if (scene) { found.push(scene); strips.push({ kind: 'scene', scene }); placed.add(id); } else missing.push(id);
    }
    return { day, number: i + 1, scenes: found, strips, missing, eighths: found.reduce((n, s) => n + s.eighths, 0) };
  });
  return { days: laidOut, unscheduled: scenes.filter((s) => !s.uid || !placed.has(s.uid)) };
}

/** The stripboard's colour for a scene: interior or exterior, by day or by night. */
export type StripColor = 'int-day' | 'ext-day' | 'int-night' | 'ext-night';

const NIGHT = /\b(NIGHT|EVENING|MIDNIGHT)\b/i;

export function stripColor(scene: Pick<ScheduleScene, 'prefix' | 'timeOfDay'>): StripColor {
  // INT./EXT. and I/E scenes need the exterior's daylight or darkness, so they are scheduled as exteriors.
  const exterior = /EXT|I\/E|E\/I/i.test(scene.prefix);
  const night = NIGHT.test(scene.timeOfDay);
  return `${exterior ? 'ext' : 'int'}-${night ? 'night' : 'day'}`;
}
