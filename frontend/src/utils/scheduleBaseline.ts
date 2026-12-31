/**
 * What the shooting schedule was made from: each scene as it read when it was
 * put on a shoot day, so a later draft can be set against it
 * (utils/scheduleChanges).
 *
 * The first scene put on a day keeps every scene of the script as it is then.
 * A scene put on a day later is kept as it is at that time, since whoever
 * placed it has seen it. Marking the schedule as up to date keeps them all
 * again. Saved with the script as `_scheduleBaseline` (utils/saveContent).
 *
 * Only what a schedule is planned by is kept, not the text: the heading,
 * length, cast and tagged items, and a short hash of each line, enough to
 * tell that a line changed and to know a scene again under a new heading. They
 * are read from a script in utils/sceneSnapshots, apart from this file so that
 * the editor's store, which keeps the baseline, does not need the reports.
 */
import { characterKey } from './nodeText';
import { isBanner, isEpisodeScene, type ShootDay } from './shootingSchedule';

/** Something tagged in a scene, or a costume its details name. */
export interface SnapshotItem {
  categoryId: string;
  /** The category's name when it was kept. */
  category: string;
  item: string;
}

/** A scene as the schedule needs to know it. */
export interface SceneSnapshot {
  /** The heading's stable id, when it has one. */
  uid: string | null;
  number: string;
  /** The number is the scene's own, not only its place in the script. */
  numbered?: true;
  heading: string;
  eighths: number;
  cast: string[];
  items: SnapshotItem[];
  /** A hash of each line but the cues, whose names are in `cast`, in order and parted by spaces. */
  lines: string;
  omitted?: true;
}

export interface ScheduleBaseline {
  /** When the schedule was started, or last marked as up to date (ISO). */
  takenAt: string;
  scenes: SceneSnapshot[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const records = (v: unknown): Record<string, unknown>[] =>
  (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []);

/** A baseline as a file or a collaborator sent it, made safe to use; null when there is none. */
export function normalizeScheduleBaseline(raw: unknown): ScheduleBaseline | null {
  let value = raw;
  if (typeof value === 'string') {
    // Some storage writes a script's data as JSON text.
    try { value = JSON.parse(value); } catch { return null; }
  }
  if (!value || typeof value !== 'object') return null;
  const { takenAt, scenes } = value as Record<string, unknown>;
  if (!Array.isArray(scenes)) return null;
  return {
    takenAt: str(takenAt),
    scenes: records(scenes).filter((s) => str(s.heading)).map((s) => ({
      uid: str(s.uid) || null, number: str(s.number),
      ...(s.numbered === true ? { numbered: true as const } : {}),
      heading: str(s.heading),
      eighths: typeof s.eighths === 'number' && s.eighths > 0 ? Math.round(s.eighths) : 1,
      cast: Array.isArray(s.cast) ? s.cast.filter((c): c is string => typeof c === 'string' && !!c) : [],
      items: records(s.items).filter((i) => str(i.item))
        .map((i) => ({ categoryId: str(i.categoryId), category: str(i.category), item: str(i.item) })),
      lines: str(s.lines),
      ...(s.omitted === true ? { omitted: true as const } : {}),
    })),
  };
}

// ── Knowing a scene again ───────────────────────────────────────────────────

/** A scene in the older script, the newer one, or both. */
export interface ScenePair {
  before?: SceneSnapshot;
  after?: SceneSnapshot;
}

/** Before the hash of a transition or a parenthetical: the same few are in every scene, so they do not tell which it is. */
export const COMMON_LINE = '~';

const headingKey = (s: SceneSnapshot) => s.heading.replace(/\s+/g, ' ').trim().toUpperCase();
/** How much of two scenes' lines are the same, from 0 to 1; 0 when fewer than `atLeast` are. */
function likeness(a: ReadonlySet<string>, b: ReadonlySet<string>, atLeast: number): number {
  let shared = 0;
  for (const line of a) if (b.has(line)) shared++;
  return shared < atLeast ? 0 : shared / Math.max(a.size, b.size);
}

/**
 * Which scene of the newer script is which of the older one, in the newer
 * script's order, each cut scene after the one it followed.
 *
 * A scene is known by its stable id. A draft that came back through another
 * app has none, or ids of its own, so its scenes are known by, in turn: an
 * omitted scene's number, which is all that is left of it; the same heading
 * over the same lines, in script order where several read alike; the most
 * lines in common under one heading, where the scene's own number counts as
 * well; a heading no other scene has; and half their lines under a new
 * heading. A number alone proves nothing, as a draft may be numbered again.
 * Anything less certain is a cut and a new scene, for someone to look at.
 */
export function pairScenes(before: readonly SceneSnapshot[], after: readonly SceneSnapshot[]): ScenePair[] {
  const matched = new Map<SceneSnapshot, SceneSnapshot>();
  const taken = new Set<SceneSnapshot>();
  const take = (b: SceneSnapshot, a: SceneSnapshot) => { matched.set(b, a); taken.add(a); };
  const linesOf = new Map([...before, ...after].map((s) => [s, new Set(s.lines.split(' ').filter((l) => l && !l.startsWith(COMMON_LINE)))]));
  const alike = (b: SceneSnapshot, a: SceneSnapshot, atLeast = 1) => likeness(linesOf.get(b)!, linesOf.get(a)!, atLeast);

  const byUid = new Map(after.filter((s) => s.uid).map((s) => [s.uid, s]));
  for (const b of before) if (b.uid && byUid.has(b.uid)) take(b, byUid.get(b.uid)!);
  // Once one id is in both, two different ids are two different scenes.
  const idsShared = matched.size > 0;
  const open = () => ({ olds: before.filter((s) => !matched.has(s)), news: after.filter((s) => !taken.has(s)) });
  const couldBe = (b: SceneSnapshot, a: SceneSnapshot) => !(idsShared && b.uid && a.uid);
  const sameNumber = (b: SceneSnapshot, a: SceneSnapshot) => !!b.numbered && !!a.numbered && b.number === a.number;
  const sameHeading = (b: SceneSnapshot, a: SceneSnapshot) => headingKey(b) === headingKey(a);

  /** Pair each older scene with the first newer one that fits. */
  const pairInOrder = (fits: (b: SceneSnapshot, a: SceneSnapshot) => boolean) => {
    const { olds, news } = open();
    for (const b of olds) {
      const a = news.find((s) => !taken.has(s) && couldBe(b, s) && fits(b, s));
      if (a) take(b, a);
    }
  };
  /** Pair the best scored first; a score of 0 is no match. */
  const pairBest = (score: (b: SceneSnapshot, a: SceneSnapshot) => number) => {
    const { olds, news } = open();
    olds.flatMap((b) => news.flatMap((a) => {
      const points = couldBe(b, a) ? score(b, a) : 0;
      return points > 0 ? [{ b, a, points }] : [];
    })).sort((x, y) => y.points - x.points)
      .forEach(({ b, a }) => { if (!matched.has(b) && !taken.has(a)) take(b, a); });
  };
  pairInOrder((b, a) => !!b.omitted !== !!a.omitted && sameNumber(b, a));
  const unchanged = (b: SceneSnapshot, a: SceneSnapshot) => sameHeading(b, a) && b.lines === a.lines;
  pairInOrder((b, a) => sameNumber(b, a) && unchanged(b, a));
  pairInOrder(unchanged);
  pairBest((b, a) => (sameHeading(b, a) ? alike(b, a) + (sameNumber(b, a) ? 0.25 : 0) : 0));
  const { olds, news } = open();
  for (const b of olds) {
    const there = news.filter((s) => sameHeading(b, s));
    if (there.length === 1 && olds.filter((s) => sameHeading(b, s)).length === 1 && couldBe(b, there[0])) take(b, there[0]);
  }
  pairBest((b, a) => {
    // One line alone, such as "She waits.", can be in any scene, unless it is the whole of the scene with that number.
    const points = sameNumber(b, a) && alike(b, a) === 1 ? 1 : alike(b, a, 2);
    return points >= 0.5 ? points : 0;
  });

  const older = new Map([...matched].map(([b, a]) => [a, b]));
  const pairs: ScenePair[] = after.map((a) => ({ before: older.get(a), after: a }));
  before.forEach((b, i) => {
    if (matched.has(b)) return;
    const previous = before[i - 1];
    const at = previous ? pairs.findIndex((p) => p.before === previous) : -1;
    pairs.splice(at + 1, 0, { before: b });
  });
  return pairs;
}

// ── Keeping it ──────────────────────────────────────────────────────────────

/** This script's own scenes on the schedule. */
const ownScenes = (days: readonly ShootDay[]): string[] =>
  days.flatMap((d) => d.sceneIds.filter((id) => !isBanner(id) && !isEpisodeScene(id)));

/**
 * The baseline once `next` replaces `days`: started with the first scene put
 * on a day, and brought up to date for each scene put on one after that. A
 * schedule made before baselines were kept goes on without one, as nobody
 * knows what its scenes read then. `now` is read only when it is needed.
 */
export function baselineAfter(
  baseline: ScheduleBaseline | null, days: readonly ShootDay[], next: readonly ShootDay[], now: () => SceneSnapshot[], takenAt = new Date().toISOString(),
): ScheduleBaseline | null {
  const had = new Set(ownScenes(days));
  const placed = new Set(ownScenes(next).filter((id) => !had.has(id)));
  if (!placed.size) return baseline;
  if (!had.size) return { takenAt, scenes: now() };
  if (!baseline) return null;
  // A scene typed again has an id of its own once it is placed: until it is known here, it can still be the one it replaces.
  const known = new Set(baseline.scenes.map((s) => s.uid));
  const placedNow = new Map<SceneSnapshot, SceneSnapshot>();
  const scenes = now().map((s) => {
    if (!s.uid || !placed.has(s.uid)) return s;
    const found = known.has(s.uid) ? s : { ...s, uid: null };
    placedNow.set(found, s);
    return found;
  });
  // Every scene stays as it was kept but the ones just placed; a new one not placed yet is still new.
  return {
    ...baseline,
    scenes: pairScenes(baseline.scenes, scenes).flatMap(({ before, after }) => {
      const kept = (after && placedNow.get(after)) ?? before;
      return kept ? [kept] : [];
    }),
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The baseline after a character is renamed, from the script just `before`
 * and just `after` it. A rename is not a change to the shoot, so what a scene
 * had not changed until then is kept as it reads now; what it had changed
 * stays as it was, under the new name.
 */
export function renameInBaseline(
  baseline: ScheduleBaseline | null, from: string, to: string, before: readonly SceneSnapshot[], after: readonly SceneSnapshot[],
): ScheduleBaseline | null {
  if (!baseline) return null;
  const key = characterKey(from);
  const next = characterKey(to);
  // A rename adds and moves no scenes, so each is in the same place in both.
  const renamed = new Map(pairScenes(baseline.scenes, before).flatMap((p) => (
    p.before && p.after ? [[p.before, { was: p.after, is: after[before.indexOf(p.after)] }] as const] : [])));
  const scenes = baseline.scenes.map((kept): SceneSnapshot => {
    const cast = [...new Set(kept.cast.map((c) => (characterKey(c) === key ? next : c)))];
    const { was, is } = renamed.get(kept) ?? {};
    if (!was || !is) return { ...kept, cast };
    return {
      ...kept,
      heading: kept.heading === was.heading ? is.heading : kept.heading,
      lines: kept.lines === was.lines ? is.lines : kept.lines,
      cast: same(kept.cast, was.cast) ? is.cast : cast,
      items: same(kept.items, was.items) ? is.items : kept.items,
    };
  });
  return same(scenes, baseline.scenes) ? baseline : { ...baseline, scenes };
}
