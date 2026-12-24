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

export const episodeSceneOf = (episode: ReadEpisode, scene: ScheduleScene): EpisodeScene => ({
  scriptId: episode.scriptId, episode: episode.title, uid: scene.uid, number: scene.number, heading: scene.heading,
  prefix: scene.prefix, location: scene.location, timeOfDay: scene.timeOfDay, eighths: scene.eighths, cast: scene.cast,
});

/**
 * The scene a strip stands for: by its stable id; without one, by its heading
 * and number, or by its heading alone when only one scene has it. Null when
 * the script has no such scene, or several it could be.
 */
export function findEpisodeScene(strip: Pick<EpisodeScene, 'uid' | 'number' | 'heading'>, scenes: readonly ScheduleScene[]): ScheduleScene | null {
  const byId = strip.uid ? scenes.find((s) => s.uid === strip.uid) : undefined;
  if (byId) return byId;
  const same = scenes.filter((s) => s.heading === strip.heading);
  return same.find((s) => s.number === strip.number) ?? (same.length === 1 ? same[0] : null);
}

/** The scripts whose scenes are on the schedule. */
export function scheduledEpisodeIds(days: readonly ShootDay[]): string[] {
  return [...new Set(days.flatMap((d) => Object.values(d.episodeScenes ?? {}).map((s) => s.scriptId)))];
}

/** The schedule with the episode's strips as the script reads now; the same schedule when nothing changed. */
export function refreshEpisode(days: ShootDay[], episode: ReadEpisode): ShootDay[] {
  let changed = false;
  const next = days.map((day) => {
    if (!Object.values(day.episodeScenes ?? {}).some((s) => s.scriptId === episode.scriptId)) return day;
    const episodeScenes = Object.fromEntries(Object.entries(day.episodeScenes ?? {}).map(([id, strip]) => {
      if (strip.scriptId !== episode.scriptId) return [id, strip];
      const scene = findEpisodeScene(strip, episode.scenes);
      const now: EpisodeScene = scene ? episodeSceneOf(episode, scene) : { ...strip, gone: true };
      // Both list their fields in one order, as normalizeSchedule reads them.
      if (JSON.stringify(now) === JSON.stringify(strip)) return [id, strip];
      changed = true;
      return [id, now];
    }));
    return { ...day, episodeScenes };
  });
  return changed ? next : days;
}

/** The episode's scenes that are not on the schedule. */
export function unscheduledIn(episode: ReadEpisode, days: readonly ShootDay[]): ScheduleScene[] {
  const placed = new Set(days.flatMap((d) => Object.values(d.episodeScenes ?? {}))
    .filter((s) => s.scriptId === episode.scriptId)
    .map((s) => findEpisodeScene(s, episode.scenes)));
  return episode.scenes.filter((s) => !placed.has(s));
}
