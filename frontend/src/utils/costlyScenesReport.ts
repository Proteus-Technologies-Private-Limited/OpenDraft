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

/** Times that carry on from the scene before. */
const SAME_TIME = /^(?:CONTINUOUS|LATER|MOMENTS LATER|SAME|SAME TIME)$/;
/** The place a set is in: "HOUSE - KITCHEN" and "HOUSE - HALL" are one house to go to. */
export const placeOf = (scene: ReportScene) => (scene.location || scene.heading.toUpperCase()).split(/\s+[-–—/]+\s+/)[0].replace(/’/g, "'").trim();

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
  for (const scene of scenes) uses.set(placeOf(scene), (uses.get(placeOf(scene)) ?? 0) + 1);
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
    if (!SAME_TIME.test(scene.timeOfDay)) timeOfDay = scene.timeOfDay;
    if (stripColor({ prefix: scene.prefix, timeOfDay }) === 'ext-night') add('nightExteriors', timeOfDay);
    if (uses.get(placeOf(scene)) === 1) add('oneOffLocations', placeOf(scene));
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
