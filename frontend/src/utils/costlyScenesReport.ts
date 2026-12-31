/**
 * Costly Scenes, for Tools → Analytics → Reports: the scenes that make a
 * script look expensive to shoot, in page order, and why — crowds, stunts,
 * effects, vehicles, night exteriors and places used only once.
 *
 * It goes by the breakdown tags and the scene headings. Things Suggested Tags
 * finds that are not tagged yet are listed too, marked, so a spec nobody has
 * broken down still gets an answer. It names no amounts: that is the budget's.
 */
import type { Node as PMNode } from '@tiptap/pm/model';
import type { ReportTable } from '../plugins/registry';
import { collectReportScenes, formatEighths, sceneAtNode, type ReportInput, type ReportPart, type ReportScene } from './scriptReports';
import { stripColor } from './shootingSchedule';
import type { TagSuggestion } from './tagSuggestions';
import { t } from '../i18n';

const KINDS = ['crowds', 'stunts', 'effects', 'vehicles', 'nightExteriors', 'oneOffLocations'] as const;
type Kind = (typeof KINDS)[number];

/** The built-in tag categories behind each kind that goes by tags. */
const KIND_OF_CATEGORY: ReadonlyMap<string, Kind> = new Map([
  ['extras', 'crowds'], ['stunts', 'stunts'], ['vehicles', 'vehicles'],
  ['special-effects', 'effects'], ['mechanical-fx', 'effects'], ['vfx', 'effects'],
]);

/** Something in the description that Suggested Tags would tag. */
export interface UntaggedItem {
  categoryId: string;
  name: string;
  /** Index of the top-level node it is in. */
  nodeIndex: number;
}

const CROWD_WORDS = new Set(['crowd', 'mob', 'audience']);

/** The suggestions that point to a cost. One passerby is not a crowd, so a single person counts only once the writer tags them. */
export function untaggedCosts(doc: PMNode, suggestions: readonly TagSuggestion[]): UntaggedItem[] {
  return suggestions.filter((s) => KIND_OF_CATEGORY.has(s.categoryId)).flatMap(({ categoryId, name, tagId, mentions }) => mentions
    .filter(({ text }) => categoryId !== 'extras' || tagId || CROWD_WORDS.has(name.toLowerCase()) || text.toLowerCase() !== name.toLowerCase())
    .map(({ from }) => ({ categoryId, name, nodeIndex: doc.resolve(from).index(0) })));
}

// The heading reader knows English times after a hyphen. These are read here as well, so a long dash, "LATER THAT NIGHT" or "NUIT" is not missed.
/** Night and evening in the interface languages, and a few more that write INT. and EXT. Evening counts, as on the stripboard. */
const NIGHT_WORDS = `night evening midnight nuit soir soirée minuit noche medianoche noite notte sera mezzanotte nacht mitternacht abend avond middernacht
  gece akşam yarısı yarisi ночь вечер полночь ليل ليلا ليلًا الليل مساء مساءً المساء شب رات شام रात रात्रि रात्री रात्र शाम संध्याकाळ রাত রাত্রি সন্ধ্যা
  રાત રાત્રિ રાત્રી સાંજ ਰਾਤ ਸ਼ਾਮ ରାତି ରାତ୍ରି ସନ୍ଧ୍ୟା இரவு மாலை రాత్రి సాయంత్రం ರಾತ್ರಿ ಸಂಜೆ രാത്രി വൈകുന്നേരം 夜 밤`.normalize('NFC').split(/\s+/).join('|');
/** A part that ends with one, "NIGHT 2" too: "LATER THAT NIGHT", but not "NIGHT CLUB". */
const ENDS_IN_NIGHT = new RegExp(`(?:^|[^\\p{L}\\p{M}])(?:${NIGHT_WORDS})(?:\\s+\\d+)?$`, 'iu');
const ONLY_NIGHT = new RegExp(`^(?:${NIGHT_WORDS})(?:\\s+\\d+)?$`, 'iu');
const DAY_TIME = /^(?:DAY|DAWN|DUSK|MORNING|AFTERNOON|SUNSET|SUNRISE|MAGIC HOUR)(?:\s+\d+)?$/i;
/** Times that carry on from the scene before. */
const SAME_TIME = /^(?:CONTINUOUS|LATER|MOMENTS LATER|SAME|SAME TIME)$/i;
const isTime = (part: string) => ONLY_NIGHT.test(part) || DAY_TIME.test(part) || SAME_TIME.test(part);

const BETWEEN_PARTS = /\s*[–—]+\s*|\s+[-/]+\s*|\s*[-/]+\s+/;
const partsOf = (scene: ReportScene) => (scene.location || scene.heading.toUpperCase()).normalize('NFC').split(BETWEEN_PARTS).map((part) => part.trim()).filter(Boolean);

/** A place to go to and shoot at. "MONTAGE" and "LATER" name none. */
const isSet = (scene: ReportScene) => /INT|EXT/.test(scene.prefix);

/** The place a set is in: "HOUSE - KITCHEN" and "HOUSE - HALL" are one house to go to. */
export const placeOf = (scene: ReportScene) => {
  const place = partsOf(scene).find((part) => !isTime(part)) ?? '';
  const [, name, end] = /^(.+)[.,]\s+([^.,]+)$/.exec(place) ?? [];
  return (end && isTime(end) ? name : place).replace(/’/g, "'").trim();
};

/** When a set's scene happens, given when the one before it did; empty when its heading does not say. */
function timeOf(scene: ReportScene, before: string): string {
  if (scene.timeOfDay && !SAME_TIME.test(scene.timeOfDay)) return scene.timeOfDay;
  const parts = partsOf(scene).flatMap((part, i) => part.replace(/\s*[([][^)\]]*[)\]]/g, '').split(/[.,]\s+/)
    .map((text, j) => ({ text: text.trim(), opens: i + j === 0 })));
  // The first part is the place, unless it is nothing but a time: "EXT. NUIT - RUE".
  const own = parts.filter(({ text, opens }) => DAY_TIME.test(text) || (opens ? ONLY_NIGHT : ENDS_IN_NIGHT).test(text)).pop();
  if (own) return own.text;
  return SAME_TIME.test(scene.timeOfDay) || parts.some(({ text }) => SAME_TIME.test(text)) ? before : '';
}

/** The kinds that come from the headings, whatever the tags are sorted into. */
type HeadingKind = 'nightExteriors' | 'oneOffLocations';

interface SceneReasons<K extends string> {
  scene: ReportScene;
  /** What it has of each kind; a kind it has nothing of is not there. */
  reasons: Map<K | HeadingKind, string[]>;
}

/** Every scene to be shot, with its reasons. `kindOf` sorts the tagged and the untagged items. Omitted scenes are not in the script any more. */
export function scenesWithReasons<K extends string>(
  input: ReportInput, kindOf: (item: { categoryId: string; name: string; text?: string }) => K | undefined,
): SceneReasons<K>[] {
  const all = collectReportScenes(input.doc, input.timing);
  const scenes = all.filter((scene) => input.doc.content?.[scene.nodeIndex]?.attrs?.omitted !== true);
  const uses = new Map<string, number>();
  for (const scene of scenes.filter(isSet)) uses.set(placeOf(scene), (uses.get(placeOf(scene)) ?? 0) + 1);
  const untagged = new Map<ReportScene, UntaggedItem[]>();
  for (const item of input.untagged ?? []) {
    const scene = sceneAtNode(all, item.nodeIndex);
    if (scene) untagged.set(scene, [...(untagged.get(scene) ?? []), item]);
  }

  let timeOfDay = '';
  return scenes.map((scene) => {
    const reasons = new Map<K | HeadingKind, string[]>();
    const named = new Set<string>();
    const add = (kind: K | HeadingKind | undefined, name: string, mark = '') => {
      const key = `${kind}:${name.toLowerCase()}`;
      if (!kind || !name || named.has(key)) return;
      named.add(key);
      reasons.set(kind, [...(reasons.get(kind) ?? []), name + mark]);
    };
    for (const tag of input.tags) {
      if (scene.tagIds.has(tag.id)) add(kindOf(tag), (tag.name || tag.text || '').trim());
    }
    for (const item of untagged.get(scene) ?? []) add(kindOf(item), item.name, '*');
    if (isSet(scene)) {
      timeOfDay = timeOf(scene, timeOfDay);
      if (stripColor({ prefix: scene.prefix, timeOfDay: ENDS_IN_NIGHT.test(timeOfDay) ? 'NIGHT' : '' }) === 'ext-night') add('nightExteriors', timeOfDay);
      if (uses.get(placeOf(scene)) === 1) add('oneOffLocations', placeOf(scene));
    }
    return { scene, reasons };
  });
}

const costlyKind = ({ categoryId }: { categoryId: string }) => KIND_OF_CATEGORY.get(categoryId);

const kindLabel = (kind: Kind) => (kind === 'stunts' || kind === 'vehicles'
  ? t(`story:tags.category.${kind}`) : t(`messages:reports.costlyScenes.kinds.${kind}`));

/** The kinds some scene has. */
export function costlyScenesParts(input: ReportInput): ReportPart[] {
  const scenes = scenesWithReasons<Kind>(input, costlyKind);
  return KINDS.filter((kind) => scenes.some(({ reasons }) => reasons.has(kind))).map((id) => ({ id, label: kindLabel(id) }));
}

export function costlyScenesReport(input: ReportInput): ReportTable {
  const all = scenesWithReasons<Kind>(input, costlyKind);
  const one = KINDS.find((kind) => kind === input.part);
  const listed = all.filter(({ reasons }) => (one ? reasons.has(one) : reasons.size > 0));
  const { pages } = input;
  return {
    title: [t('messages:reports.costlyScenes.label'), one && kindLabel(one)].filter(Boolean).join(' · '),
    summary: [
      t('messages:reports.costlyScenes.summary', {
        costly: listed.length, scenes: all.length, length: formatEighths(listed.reduce((n, { scene }) => n + scene.eighths, 0)),
      }),
      ...(one ? [] : KINDS.flatMap((kind) => {
        const n = listed.filter(({ reasons }) => reasons.has(kind)).length;
        return n ? [`${kindLabel(kind)}: ${n}`] : [];
      })),
    ].join(' · '),
    columns: [
      ...(pages ? [t('messages:reports.schedule.columns.pages')] : []),
      t('messages:reports.scenes.columns.scene'), t('messages:reports.scenes.columns.heading'), t('messages:reports.scenes.columns.length'),
      t('messages:reports.costlyScenes.reasons'), ...KINDS.map(kindLabel),
    ],
    rows: listed.map(({ scene, reasons }) => [
      ...(pages ? [pages[scene.nodeIndex] ?? ''] : []),
      scene.number, scene.heading, formatEighths(scene.eighths),
      reasons.size, ...KINDS.map((kind) => reasons.get(kind)?.join(', ') ?? ''),
    ]),
    notes: [
      t('messages:reports.costlyScenes.about'),
      ...(listed.some(({ reasons }) => [...reasons.values()].flat().some((name) => name.endsWith('*'))) ? [t('messages:reports.costlyScenes.untagged', { panel: t('story:tags.title'), tab: t('story:tags.tabSuggestions') })] : []),
    ],
  };
}
