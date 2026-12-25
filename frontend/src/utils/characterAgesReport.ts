/**
 * Character Ages, for Tools → Analytics → Reports: every age each character
 * is in the script, youngest first, with the scenes and dates of each. Two
 * rows far apart are a part to cast twice, or a job for makeup.
 */
import type { ReportTable } from '../plugins/registry';
import { collectReportScenes, type ReportInput } from './scriptReports';
import { readSceneDetails, SCENE_DETAILS_ATTR } from './sceneDetails';
import { ageOn, ageText, birthDates, sceneDates, type Age } from './characterAges';
import { characterKey } from './nodeText';
import { t } from '../i18n';

interface AgeRow {
  age: Age | 'unborn' | null;
  dates: Set<string>;
  scenes: string[];
}

/** Rows in order of age; before the birth first, scenes without a date last. */
const order = ({ age }: AgeRow): [number, number] => (age === null ? [Infinity, 0] : age === 'unborn' ? [-1, 0] : [age.min, age.max]);

/** Each scene's date, worked out as utils/characterAges says. `scenes` are the script's report scenes. */
export function reportSceneDates(input: ReportInput, scenes: ReturnType<typeof collectReportScenes>) {
  return sceneDates(scenes.map((scene) => {
    const { storyDate, storyDay } = readSceneDetails(input.doc.content?.[scene.nodeIndex]?.attrs?.[SCENE_DETAILS_ATTR]);
    return { number: scene.number, heading: scene.heading, storyDate, storyDay };
  }));
}

export function characterAgesReport(input: ReportInput): ReportTable {
  const scenes = collectReportScenes(input.doc, input.timing);
  const dates = reportSceneDates(input, scenes);
  const born = birthDates(input.characterProfiles);
  const people = new Map<string, Map<string, AgeRow>>();
  const withoutBirthDate = new Set<string>();

  scenes.forEach((scene, i) => {
    const date = dates[i]?.date;
    for (const name of new Set([...scene.speakers, ...scene.present].map(characterKey).filter(Boolean))) {
      if (!born.has(name)) {
        withoutBirthDate.add(name);
        continue;
      }
      const age = ageOn(born.get(name), date);
      const key = age ? ageText(age) : '';
      const rows = people.get(name) ?? new Map<string, AgeRow>();
      const row = rows.get(key) ?? { age, dates: new Set<string>(), scenes: [] };
      if (date) row.dates.add(date);
      row.scenes.push(scene.number);
      people.set(name, rows.set(key, row));
    }
  });

  const rows = [...people].flatMap(([name, ages]) => [...ages.values()]
    .sort((a, b) => {
      const [x, y] = [order(a), order(b)];
      return x[0] === y[0] ? x[1] - y[1] : x[0] - y[0];
    })
    .map((row) => [
      name, born.get(name)!, row.age ? ageText(row.age) : t('messages:reports.characterAges.noDate'),
      [...row.dates].join(', '), row.scenes.length, row.scenes.join(', '),
    ]));
  return {
    title: t('messages:reports.characterAges.label'),
    summary: t('messages:reports.characterAges.summary', {
      characters: people.size, without: withoutBirthDate.size, undated: dates.filter((d) => !d).length,
    }),
    columns: [
      t('messages:reports.characters.columns.character'), t('messages:reports.characterAges.columns.born'),
      t('messages:reports.cast.columns.age'), t('messages:reports.characterAges.columns.storyDate'),
      t('messages:reports.breakdown.columns.scenes'), t('messages:reports.breakdown.columns.sceneNumbers'),
    ],
    rows,
  };
}
