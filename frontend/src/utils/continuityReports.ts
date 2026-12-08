/**
 * Two reports from what Scene Details records, for Tools → Analytics →
 * Reports:
 *
 * - Story Days: the scenes day by day of the story, with who is in them and
 *   what they wear — and where a character's costume changes between two
 *   scenes of the same day, which is either a change the script meant or a
 *   continuity slip.
 * - Shot List: every Shot in the script, scene by scene, with the
 *   characters it shows and what they wear, and what is tagged in it.
 */
import type { ReportTable } from '../plugins/registry';
import { collectReportScenes, collectTagIds, plural, type ReportInput, type ReportScene } from './scriptReports';
import {
  costumesIn, readSceneDetails, readShotCostumes, SCENE_DETAILS_ATTR, SHOT_COSTUMES_ATTR, shotCostumeFor, shotShowsCharacter,
  type SceneDetails,
} from './sceneDetails';
import { characterKey, jsonBlockText, singleLine } from './nodeText';
import { t } from '../i18n';

interface DetailedScene {
  scene: ReportScene;
  details: SceneDetails;
  /** Speakers in order, then those there without a line, by character key ("MAYA (ON TV)" is MAYA). */
  cast: string[];
}

function detailedScenes(input: ReportInput): DetailedScene[] {
  return collectReportScenes(input.doc, input.timing).map((scene) => {
    const details = readSceneDetails(input.doc.content?.[scene.nodeIndex]?.attrs?.[SCENE_DETAILS_ATTR]);
    const cast = [...scene.speakers, ...scene.present].map(characterKey).filter(Boolean);
    return { scene, details, cast: [...new Set(cast)] };
  });
}

/** A costume's name from the character's profile; empty for one deleted since. */
function costumeNamer(input: ReportInput): (character: string, costumeId: string) => string {
  const profiles = new Map(input.characterProfiles.map((p) => [characterKey(p.name), p]));
  return (character, costumeId) => profiles.get(character)?.costumes?.find((c) => c.id === costumeId)?.name ?? '';
}

/**
 * Story day by story day, in the order the script reaches each, every
 * character in it: their scenes, the costumes they wear there, and any
 * change of costume between two scenes of the day.
 */
export function storyDaysReport(input: ReportInput): ReportTable {
  const scenes = detailedScenes(input);
  const nameOf = costumeNamer(input);
  const days = new Map<string, DetailedScene[]>();
  for (const s of scenes) {
    const day = s.details.storyDay ?? '';
    days.set(day, [...(days.get(day) ?? []), s]);
  }
  // Scenes with no story day last, under a label of their own.
  const order = [...days.keys()].filter(Boolean);
  if (days.has('')) order.push('');

  const rows: Array<Array<string | number>> = [];
  let checks = 0;
  for (const day of order) {
    const dayScenes = days.get(day)!;
    const characters = [...new Set(dayScenes.flatMap((s) => s.cast))];
    for (const character of characters) {
      const inScenes = dayScenes.filter((s) => s.cast.includes(character));
      const worn: string[] = [];
      const notes: string[] = [];
      let last: { id: string; name: string; scene: string } | null = null;
      for (const s of inScenes) {
        // A costume deleted from the profile is skipped, as the panel skips it.
        const wornHere = costumesIn(s.details, character)
          .map((ref) => ({ id: ref.costumeId, name: nameOf(character, ref.costumeId) }))
          .filter((c) => c.name);
        if (!wornHere.length) continue;
        worn.push(`${wornHere.map((c) => c.name).join(' → ')} (${s.scene.number})`);
        // A day with no story day of its own is no day to check against.
        if (day && last && last.id !== wornHere[0].id) {
          notes.push(t('messages:reports.storyDays.changed', { from: last.name, before: last.scene, to: wornHere[0].name, scene: s.scene.number }));
        }
        const end = wornHere[wornHere.length - 1];
        last = { id: end.id, name: end.name, scene: s.scene.number };
      }
      checks += notes.length;
      rows.push([
        day || t('messages:reports.storyDays.noDay'),
        character,
        inScenes.map((s) => s.scene.number).join(', '),
        worn.join('; '),
        notes.join(' '),
      ]);
    }
    if (characters.length === 0) {
      rows.push([day || t('messages:reports.storyDays.noDay'), '', dayScenes.map((s) => s.scene.number).join(', '), '', '']);
    }
  }
  return {
    title: t('messages:reports.storyDays.label'),
    summary: t('messages:reports.storyDays.summary', {
      days: plural(order.filter(Boolean).length, 'storyDay'),
      without: plural(days.get('')?.length ?? 0, 'sceneWithoutDay'),
      checks: plural(checks, 'changeToCheck'),
    }),
    columns: [
      t('messages:reports.storyDays.columns.day'), t('messages:reports.characters.columns.character'),
      t('messages:reports.breakdown.columns.sceneNumbers'), t('messages:reports.storyDays.columns.costumes'),
      t('messages:reports.storyDays.columns.check'),
    ],
    rows,
  };
}

/**
 * Every Shot element, scene by scene and numbered within its scene, with the
 * characters it names and the costume each wears in it (as Scene Details
 * shows them), and the elements tagged in the shot.
 */
export function shotListReport(input: ReportInput): ReportTable {
  const scenes = detailedScenes(input);
  const byNode = new Map(scenes.map((s) => [s.scene.nodeIndex, s]));
  const nameOf = costumeNamer(input);
  const tags = new Map(input.tags.map((tag) => [tag.id, (tag.name || tag.text).trim()]));

  const rows: Array<Array<string | number>> = [];
  const withShots = new Set<string>();
  let current: DetailedScene | null = null;
  let shotIndex = 0;
  (input.doc.content ?? []).forEach((node, i) => {
    // A heading with no text is no scene in Reports; its shots belong to none rather than the scene before.
    if (node.type === 'sceneHeading') {
      current = byNode.get(i) ?? null;
      shotIndex = 0;
      return;
    }
    if (node.type !== 'shot') return;
    const text = singleLine(jsonBlockText(node)).trim();
    const scene = current as DetailedScene | null;
    const chosen = readShotCostumes(node.attrs?.[SHOT_COSTUMES_ATTR]);
    const characters = scene
      ? scene.cast.filter((name) => shotShowsCharacter(text, name)).map((name) => {
        const costume = shotCostumeFor(costumesIn(scene.details, name), chosen[name], shotIndex);
        const costumeName = costume ? nameOf(name, costume) : '';
        return costumeName ? `${name} (${costumeName})` : name;
      })
      : [];
    const tagIds = new Set<string>();
    collectTagIds(node, tagIds);
    const tagged = [...new Set([...tagIds].map((id) => tags.get(id) ?? '').filter(Boolean))];
    if (scene) withShots.add(scene.scene.number);
    rows.push([scene?.scene.number ?? '', shotIndex + 1, text, characters.join(', '), tagged.join(', ')]);
    shotIndex++;
  });
  return {
    title: t('messages:reports.shotList.label'),
    summary: t('messages:reports.shotList.summary', { shots: plural(rows.length, 'shot'), scenes: plural(withShots.size, 'scene') }),
    columns: [
      t('messages:reports.shotList.columns.scene'), t('messages:reports.shotList.columns.shot'),
      t('messages:reports.shotList.columns.description'), t('messages:reports.shotList.columns.characters'),
      t('messages:reports.shotList.columns.tagged'),
    ],
    rows,
  };
}
