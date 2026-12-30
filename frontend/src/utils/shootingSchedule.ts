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
 * Days belong to a unit: the main unit, or one named on the day ("2nd Unit").
 * Days of two units can share a date, and each unit counts its own days.
 *
 * A day can hold scenes of the project's other episodes, so a series shot in
 * blocks has one schedule. Such a scene sits in `sceneIds` as `episode:<id>`,
 * with a copy of what a strip shows in `episodeScenes`: the schedule reads and
 * exports without opening the other script. The copies are brought up to date
 * when the schedule is opened in the project (utils/scheduleEpisodes).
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
  /** The unit that shoots the day; absent for the main unit. */
  unit?: string;
  /** The other episodes' scenes on the day, by their id in `sceneIds`. */
  episodeScenes?: Record<string, EpisodeScene>;
}

/** What the schedule keeps of a scene from another of the project's scripts. */
export interface EpisodeScene {
  scriptId: string;
  /** The script's title. */
  episode: string;
  /** The heading's stable id in that script, when it has one. */
  uid: string | null;
  number: string;
  heading: string;
  prefix: string;
  location: string;
  timeOfDay: string;
  eighths: number;
  cast: string[];
  /** Other scenes of the script had its heading too, so the heading alone does not say which scene it is. */
  repeated?: true;
  /** The script changed and the scene could be one of several there: this is what was last known of it. */
  check?: true;
  /** The scene was not in the script when it was last read. */
  gone?: true;
  /** The scene is omitted in its script. */
  omitted?: true;
}

const BANNER = 'banner:';
export const isBanner = (id: string): boolean => id.startsWith(BANNER);
export const newBannerId = (): string => `${BANNER}${uuid()}`;

const EPISODE = 'episode:';
export const isEpisodeScene = (id: string): boolean => id.startsWith(EPISODE);

/** What a day calls its unit: "" for the main unit, however that was typed. */
export function cleanUnit(raw: unknown): string {
  const unit = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  return /^main( unit)?$/i.test(unit) ? '' : unit;
}
/** Two spellings of a unit that differ only in case are one unit. */
export const unitKey = (unit: string | undefined): string => (unit ?? '').toLowerCase();

/** The units with a day on the schedule, the main unit ("") first, then in schedule order. */
export function scheduleUnits(days: readonly ShootDay[]): string[] {
  const units = new Map<string, string>([['', '']]);
  for (const day of days) if (!units.has(unitKey(day.unit))) units.set(unitKey(day.unit), day.unit ?? '');
  return [...units.values()];
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function readEpisodeScene(raw: unknown): EpisodeScene | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  if (!str(s.scriptId) || !str(s.heading)) return null;
  return {
    scriptId: str(s.scriptId), episode: str(s.episode), uid: str(s.uid) || null, number: str(s.number), heading: str(s.heading),
    prefix: str(s.prefix), location: str(s.location), timeOfDay: str(s.timeOfDay),
    eighths: typeof s.eighths === 'number' && s.eighths > 0 ? Math.round(s.eighths) : 1,
    cast: Array.isArray(s.cast) ? s.cast.filter((c): c is string => typeof c === 'string' && !!c) : [],
    ...(s.repeated === true ? { repeated: true as const } : {}),
    ...(s.check === true ? { check: true as const } : {}),
    ...(s.gone === true ? { gone: true as const } : {}),
    ...(s.omitted === true ? { omitted: true as const } : {}),
  };
}

const KNOWN_FIELDS = new Set(['id', 'label', 'date', 'sceneIds', 'banners', 'callTime', 'notes', 'unit', 'episodeScenes']);

/** A schedule as a file or a collaborator sent it, made safe to use. */
export function normalizeSchedule(raw: unknown): ShootDay[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const days: ShootDay[] = [];
  // Read from every day first: a version without episode scenes moves the id to another day and leaves the scene behind.
  const episodes = new Map<string, EpisodeScene>();
  for (const day of raw) {
    const held = (day as Partial<ShootDay> | null)?.episodeScenes;
    for (const [id, value] of Object.entries(held && typeof held === 'object' ? held : {})) {
      const scene = isEpisodeScene(id) ? readEpisodeScene(value) : null;
      if (scene) episodes.set(id, scene);
    }
  }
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
    const episodeScenes = Object.fromEntries(sceneIds.flatMap((s) => (episodes.has(s) ? [[s, episodes.get(s)!]] : [])));
    const unit = cleanUnit(d.unit);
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
      ...(unit ? { unit } : {}),
      ...(Object.keys(episodeScenes).length ? { episodeScenes } : {}),
    });
  }
  return days;
}

export const newShootDay = (unit = ''): ShootDay => ({ id: uuid(), label: '', date: '', sceneIds: [], ...(unit ? { unit } : {}) });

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
 * day takes a scene off the schedule; a banner taken off a day is gone. A
 * banner's text and an episode scene's copy go with it from day to day;
 * `episode` is the copy of an episode's scene not on the schedule yet.
 */
export function placeStrip(days: ShootDay[], stripId: string, dayId: string | null, beforeId: string | null, episode?: EpisodeScene): ShootDay[] {
  const from = days.find((d) => d.sceneIds.includes(stripId));
  // Dropped on itself, or just before the strip it already precedes: nothing moves.
  if (from && from.id === dayId && beforeId !== null) {
    const at = from.sceneIds.indexOf(stripId);
    if (beforeId === stripId || from.sceneIds[at + 1] === beforeId) return days;
  }
  if (from && from.id === dayId && beforeId === null && from.sceneIds[from.sceneIds.length - 1] === stripId) return days;
  if (!from && dayId === null) return days;
  const text = isBanner(stripId) ? from?.banners?.[stripId] ?? '' : null;
  const copy = episode ?? from?.episodeScenes?.[stripId];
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
    if (copy) {
      const episodeScenes = { ...day.episodeScenes };
      if (day.id === dayId) episodeScenes[stripId] = copy;
      else delete episodeScenes[stripId];
      if (Object.keys(episodeScenes).length) next.episodeScenes = episodeScenes;
      else delete next.episodeScenes;
    }
    return next;
  });
}

/** The schedule with a scene of another episode, not on it yet, put on `dayId` before `beforeId` or at its end. */
export function placeEpisodeScene(days: ShootDay[], scene: EpisodeScene, dayId: string, beforeId: string | null): ShootDay[] {
  return placeStrip(days, `${EPISODE}${uuid()}`, dayId, beforeId, scene);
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
  /** Estimated screen time; absent for another episode's scene. */
  seconds?: number;
  /** The title of the episode it is from, when that is not the script the schedule is in. */
  episode?: string;
  /** That episode's script. */
  scriptId?: string;
  /** Another episode's scene that may no longer read so there, for someone to check (EpisodeScene.check). */
  check?: true;
  /** Omitted: it keeps its number, but there is nothing in it to shoot. */
  omitted?: true;
}

/** A scene's number, with its episode when it is from another script. */
export const sceneLabel = (scene: Pick<ScheduleScene, 'number' | 'episode'>): string =>
  (scene.episode ? `${scene.episode} · ${scene.number}` : scene.number);

/** A row of a day as the stripboard shows it: a scene's strip, or a banner. */
export type DayStrip = { kind: 'scene'; id: string; scene: ScheduleScene } | { kind: 'banner'; id: string; text: string };

export interface ScheduledDay {
  day: ShootDay;
  /** Its place among its unit's days, from 1. */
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
  const counted = new Map<string, number>();
  const laidOut = days.map((day) => {
    const number = (counted.get(unitKey(day.unit)) ?? 0) + 1;
    counted.set(unitKey(day.unit), number);
    const found: ScheduleScene[] = [];
    const strips: DayStrip[] = [];
    const missing: string[] = [];
    for (const id of day.sceneIds) {
      if (isBanner(id)) { strips.push({ kind: 'banner', id, text: day.banners?.[id] ?? '' }); continue; }
      const copy = day.episodeScenes?.[id];
      const scene = copy && !copy.gone ? episodeStrip(copy) : byUid.get(id);
      if (scene) { found.push(scene); strips.push({ kind: 'scene', id, scene }); placed.add(id); } else missing.push(id);
    }
    return { day, number, scenes: found, strips, missing, eighths: found.reduce((n, s) => n + s.eighths, 0) };
  });
  return { days: laidOut, unscheduled: scenes.filter((s) => !s.uid || !placed.has(s.uid)) };
}

const episodeStrip = (s: EpisodeScene): ScheduleScene => ({
  uid: null, number: s.number, heading: s.heading, location: s.location, timeOfDay: s.timeOfDay,
  prefix: s.prefix, eighths: s.eighths, cast: s.cast, episode: s.episode, scriptId: s.scriptId,
  ...(s.check ? { check: true as const } : {}),
  ...(s.omitted ? { omitted: true as const } : {}),
});

/**
 * The schedule as days on the calendar, for what counts people's days: two
 * units shooting on one date are one day. A schedule with one unit keeps its
 * days as they are listed. With more, days go by date; one without a date
 * stays beside its own unit's days.
 */
export function calendarDays(days: readonly ScheduledDay[]): ScheduledDay[][] {
  if (!days.some((d) => d.day.unit)) return days.map((d) => [d]);
  const groups: Array<{ date: string; days: ScheduledDay[] }> = [];
  const byDate = new Map<string, ScheduledDay[]>();
  days.forEach((d, i) => {
    const same = d.day.date ? byDate.get(d.day.date) : undefined;
    if (same) { same.push(d); return; }
    const mates = (list: readonly ScheduledDay[]) => list.filter((x) => x.day.date && unitKey(x.day.unit) === unitKey(d.day.unit));
    const near = d.day.date || mates(days.slice(0, i)).pop()?.day.date || mates(days.slice(i + 1))[0]?.day.date;
    const group = [d];
    if (d.day.date) byDate.set(d.day.date, group);
    // Dates are written YYYY-MM-DD, so they sort as text; "~" comes after them all.
    groups.push({ date: near || '~', days: group });
  });
  return groups.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).map((g) => g.days);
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
