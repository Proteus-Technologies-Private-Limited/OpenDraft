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
  /** Scene ids in shooting order. */
  sceneIds: string[];
}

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
    days.push({
      id,
      label: typeof d.label === 'string' ? d.label : '',
      date: typeof d.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d.date : '',
      sceneIds,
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

export interface ScheduledDay {
  day: ShootDay;
  /** Its place in the schedule, from 1. */
  number: number;
  scenes: ScheduleScene[];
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
    const missing: string[] = [];
    for (const id of day.sceneIds) {
      const scene = byUid.get(id);
      if (scene) { found.push(scene); placed.add(id); } else missing.push(id);
    }
    return { day, number: i + 1, scenes: found, missing, eighths: found.reduce((n, s) => n + s.eighths, 0) };
  });
  return { days: laidOut, unscheduled: scenes.filter((s) => !s.uid || !placed.has(s.uid)) };
}
