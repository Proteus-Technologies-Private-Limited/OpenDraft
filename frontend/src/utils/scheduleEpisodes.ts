/**
 * The project's other episodes on a script's Shooting Schedule: finding the
 * scene each strip stands for in the other script as it reads now, and the
 * scenes of an episode that are not on the schedule yet. The other scripts are
 * only read; nothing is written into them.
 */
import type { EpisodeScene, ScheduleScene, ShootDay } from './shootingSchedule';

/** A script of the project, read for the schedule. */
export interface ReadEpisode {
  scriptId: string;
  title: string;
  scenes: ScheduleScene[];
}

/** How many of the scenes have this heading. */
const countOf = (heading: string, scenes: readonly ScheduleScene[]) => scenes.filter((s) => s.heading === heading).length;

export const episodeSceneOf = (episode: ReadEpisode, scene: ScheduleScene): EpisodeScene => ({
  scriptId: episode.scriptId, episode: episode.title, uid: scene.uid, number: scene.number, heading: scene.heading,
  prefix: scene.prefix, location: scene.location, timeOfDay: scene.timeOfDay, eighths: scene.eighths, cast: scene.cast,
  ...(countOf(scene.heading, episode.scenes) > 1 ? { repeated: true as const } : {}),
  ...(scene.omitted ? { omitted: true as const } : {}),
});

/**
 * What became of a strip's scene in its own script:
 * - `found`: this is the scene, as it reads now;
 * - `same`: one of several with its heading, and the strip still reads exactly as this one;
 * - `check`: it cannot be told which scene it is, or another strip has it;
 * - `gone`: no scene has its heading.
 */
export type EpisodeMatch = { is: 'found' | 'same'; scene: ScheduleScene } | { is: 'check' | 'gone' };

/** Whether the strip says what the scene says, so that taking one for the other changes nothing. */
const readsAs = (strip: EpisodeScene, scene: ScheduleScene) =>
  strip.number === scene.number && strip.heading === scene.heading && strip.prefix === scene.prefix && strip.location === scene.location
  && strip.timeOfDay === scene.timeOfDay && strip.eighths === scene.eighths && JSON.stringify(strip.cast) === JSON.stringify(scene.cast);

/**
 * The scene each of the episode's strips stands for, by the strip's id. No two
 * strips are given one scene.
 *
 * A scene is known by its stable id. Most scenes of a script have none, and
 * their number is only their place in it, which moves when a scene before them
 * goes. So without an id a scene is known by its heading, and only while no
 * other scene has it: not now, and not when the strip was last read.
 */
export function matchEpisodeScenes(days: readonly ShootDay[], { scriptId, scenes }: Pick<ReadEpisode, 'scriptId' | 'scenes'>): Map<string, EpisodeMatch> {
  const strips = days.flatMap((d) => Object.entries(d.episodeScenes ?? {})).filter(([, s]) => s.scriptId === scriptId);
  const matches = new Map<string, EpisodeMatch>();
  const taken = new Set<ScheduleScene>();
  const take = (id: string, is: 'found' | 'same', scene: ScheduleScene | undefined) => {
    if (!scene) return;
    taken.add(scene);
    matches.set(id, { is, scene });
  };
  const left = () => strips.filter(([id]) => !matches.has(id));
  /** Not another scene than the strip's, as far as their ids tell. */
  const couldBe = (strip: EpisodeScene, scene: ScheduleScene) => !taken.has(scene) && (!strip.uid || !scene.uid);

  for (const [id, strip] of strips) if (strip.uid) take(id, 'found', scenes.find((s) => s.uid === strip.uid && !taken.has(s)));
  for (const [id, strip] of left()) {
    if (strip.repeated || countOf(strip.heading, scenes) !== 1) continue;
    take(id, 'found', scenes.find((s) => s.heading === strip.heading && couldBe(strip, s)));
  }
  for (const [id, strip] of left()) take(id, 'same', scenes.find((s) => readsAs(strip, s) && couldBe(strip, s)));
  for (const [id, strip] of left()) {
    const candidate = scenes.some((s) => s.heading === strip.heading && (!strip.uid || !s.uid || s.uid === strip.uid));
    matches.set(id, { is: candidate ? 'check' : 'gone' });
  }
  return matches;
}

/** The scripts whose scenes are on the schedule. */
export function scheduledEpisodeIds(days: readonly ShootDay[]): string[] {
  return [...new Set(days.flatMap((d) => Object.values(d.episodeScenes ?? {}).map((s) => s.scriptId)))];
}

/** The strip as its script reads now. One that has to be checked keeps what was last known of it. */
function refreshed(strip: EpisodeScene, match: EpisodeMatch, episode: ReadEpisode): EpisodeScene {
  if (match.is === 'found') return episodeSceneOf(episode, match.scene);
  const known = { ...strip };
  delete known.repeated;
  delete known.check;
  delete known.gone;
  // Once its heading was not its own, a later match by heading could be the other scene.
  const shared = strip.repeated || match.is !== 'gone';
  return {
    ...known, episode: episode.title,
    ...(shared ? { repeated: true as const } : {}),
    ...(match.is === 'check' ? { check: true as const } : {}),
    ...(match.is === 'gone' ? { gone: true as const } : {}),
  };
}

/** The schedule with the episode's strips as the script reads now; the same schedule when nothing changed. */
export function refreshEpisode(days: ShootDay[], episode: ReadEpisode): ShootDay[] {
  const matches = matchEpisodeScenes(days, episode);
  let changed = false;
  const next = days.map((day) => {
    if (!Object.values(day.episodeScenes ?? {}).some((s) => s.scriptId === episode.scriptId)) return day;
    const episodeScenes = Object.fromEntries(Object.entries(day.episodeScenes ?? {}).map(([id, strip]) => {
      const match = matches.get(id);
      if (!match) return [id, strip];
      const now = refreshed(strip, match, episode);
      // Both list their fields in one order, as normalizeSchedule reads them.
      if (JSON.stringify(now) === JSON.stringify(strip)) return [id, strip];
      changed = true;
      return [id, now];
    }));
    return { ...day, episodeScenes };
  });
  return changed ? next : days;
}

/** The episode's scenes that are not on the schedule. One a strip to be checked could stand for is among them. */
export function unscheduledIn(episode: ReadEpisode, days: readonly ShootDay[]): ScheduleScene[] {
  const placed = new Set([...matchEpisodeScenes(days, episode).values()].map((m) => ('scene' in m ? m.scene : null)));
  return episode.scenes.filter((s) => !placed.has(s));
}
