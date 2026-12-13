/**
 * Two reports about who is in the script, for Tools → Analytics → Reports:
 *
 * - Representation: for gender and each of the writer's own character fields
 *   (utils/characterTraits), how much of the dialogue and the screen time
 *   goes to the characters of each value.
 * - First Appearances: the scene each character is first in, and the scene
 *   where they first speak.
 */
import type { ReportTable } from '../plugins/registry';
import type { CharacterProfile } from '../stores/editorStore';
import {
  collectReportScenes, cueName, knownCharacters, plural, silentAppearances, type ReportInput, type ReportScene,
} from './scriptReports';
import { formatSceneDuration } from './scriptTiming';
import { traitNames, traitValue } from './characterTraits';
import { t } from '../i18n';

interface Presence {
  speeches: number;
  words: number;
  /** Scene indexes the character is in, speaking or not. */
  scenes: Set<number>;
  speaking: Set<number>;
}

function presenceByCharacter(input: ReportInput, scenes: ReportScene[]): Map<string, Presence> {
  const names = knownCharacters(input, scenes);
  const silent = silentAppearances(scenes, names, input.tags);
  const out = new Map<string, Presence>();
  for (const name of names) {
    const p: Presence = { speeches: 0, words: 0, scenes: new Set(), speaking: new Set() };
    for (const scene of scenes) {
      const d = scene.dialogue.get(name);
      if (!d) continue;
      p.speeches += d.speeches;
      p.words += d.words;
      p.scenes.add(scene.index);
      p.speaking.add(scene.index);
    }
    for (const scene of silent.get(name) ?? []) p.scenes.add(scene.index);
    if (p.scenes.size) out.set(name, p);
  }
  return out;
}

const share = (part: number, whole: number): string => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '0%');

interface Group {
  value: string;
  characters: string[];
  speeches: number;
  words: number;
  scenes: Set<number>;
}

export function representationReport(input: ReportInput): ReportTable {
  const scenes = collectReportScenes(input.doc, input.timing);
  const presence = presenceByCharacter(input, scenes);
  const profiles = new Map(input.characterProfiles.map((p) => [cueName(p.name), p]));
  const fields: { label: string; value: (p: CharacterProfile | undefined) => string }[] = [
    { label: t('messages:reports.characters.columns.gender'), value: (p) => p?.gender ?? '' },
    ...traitNames(input.characterProfiles).map((name) => ({ label: name, value: (p: CharacterProfile | undefined) => traitValue(p, name) })),
  ];
  const totalWords = [...presence.values()].reduce((n, p) => n + p.words, 0);
  const totalSeconds = scenes.reduce((n, s) => n + s.seconds, 0);
  const notSet = t('messages:reports.representation.notSet');
  const rows: (string | number)[][] = [];
  for (const field of fields) {
    const groups = new Map<string, Group>();
    for (const [name, p] of presence) {
      const raw = field.value(profiles.get(name)).trim();
      const key = raw.toLowerCase();
      const group = groups.get(key) ?? { value: raw || notSet, characters: [], speeches: 0, words: 0, scenes: new Set<number>() };
      group.characters.push(name);
      group.speeches += p.speeches;
      group.words += p.words;
      for (const i of p.scenes) group.scenes.add(i);
      groups.set(key, group);
    }
    const ordered = [...groups.entries()]
      .sort(([a, x], [b, y]) => Number(a === '') - Number(b === '') || y.words - x.words || x.value.localeCompare(y.value));
    for (const [, g] of ordered) {
      const seconds = [...g.scenes].reduce((n, i) => n + scenes[i].seconds, 0);
      rows.push([
        field.label, g.value, g.characters.length, g.speeches, g.words, share(g.words, totalWords),
        g.scenes.size, formatSceneDuration(seconds), share(seconds, totalSeconds), g.characters.sort().join(', '),
      ]);
    }
  }
  return {
    title: t('messages:reports.representation.label'),
    summary: plural(presence.size, 'castMember'),
    columns: [
      t('messages:reports.representation.columns.field'), t('messages:reports.representation.columns.value'),
      t('messages:reports.representation.columns.characters'), t('messages:reports.characters.columns.speeches'),
      t('messages:reports.characters.columns.words'), t('messages:reports.characters.columns.share'),
      t('messages:reports.characters.columns.scenes'), t('messages:reports.representation.columns.screenTime'),
      t('messages:reports.representation.columns.screenTimeShare'), t('messages:reports.representation.columns.names'),
    ],
    rows,
    repeatColumns: 2,
  };
}

export function firstAppearancesReport(input: ReportInput): ReportTable {
  const scenes = collectReportScenes(input.doc, input.timing);
  const presence = presenceByCharacter(input, scenes);
  const first = (set: Set<number>): number => Math.min(...set);
  const rows = [...presence.entries()]
    .sort(([a, x], [b, y]) => first(x.scenes) - first(y.scenes) || a.localeCompare(b))
    .map(([name, p]) => {
      const scene = scenes[first(p.scenes)];
      return [
        name, scene.number, scene.heading,
        p.speaking.has(scene.index) ? t('messages:reports.firstAppearances.speaks') : t('messages:reports.firstAppearances.silent'),
        p.speaking.size ? scenes[first(p.speaking)].number : '', p.scenes.size,
      ];
    });
  return {
    title: t('messages:reports.firstAppearances.label'),
    summary: plural(rows.length, 'castMember'),
    columns: [
      t('messages:reports.characters.columns.character'), t('messages:reports.scenes.columns.scene'),
      t('messages:reports.scenes.columns.heading'), t('messages:reports.firstAppearances.columns.there'),
      t('messages:reports.firstAppearances.columns.firstLine'), t('messages:reports.characters.columns.scenes'),
    ],
    rows,
  };
}
