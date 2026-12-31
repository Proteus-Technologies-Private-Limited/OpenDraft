/**
 * Department Breakdown, for Tools → Analytics → Reports and a project's Series
 * Reports: what each department has to bring to each scene, in the order the
 * scenes are shot. One department's part is the list to hand to it.
 *
 * A department is the tag categories it looks after; a category the writer
 * added is a department of its own. The costume department also gets who wears
 * what from Scene Details. Cast tags are left to the cast reports.
 */
import type { ReportTable } from '../plugins/registry';
import type { TagCategory, TagItem } from '../stores/editorStore';
import {
  collectReportScenes, formatEighths, plainText, plural, scheduleScenes, shootDayTitle,
  type ReportInput, type ReportPart, type ReportScene,
} from './scriptReports';
import { calendarDays, layOutSchedule, type ScheduledDay } from './shootingSchedule';
import { matchEpisodeScenes } from './scheduleEpisodes';
import { savedReportInput } from './savedReportInput';
import { episodeLabels, type Episode } from './seriesReports';
import { characterKey } from './nodeText';
import { readSceneDetails, SCENE_DETAILS_ATTR } from './sceneDetails';
import { t } from '../i18n';

/** Each department and the built-in tag categories it looks after, in the order they are listed. Labels follow the interface language. */
const DEPARTMENTS: ReadonlyArray<ReportPart & { categories: readonly string[] }> = [
  { id: 'extras', get label() { return t('story:tags.category.extras'); }, categories: ['extras'] },
  { id: 'props', get label() { return t('story:tags.category.props'); }, categories: ['props'] },
  { id: 'art', get label() { return t('messages:reports.departments.names.art'); }, categories: ['set-dressing', 'greenery'] },
  { id: 'costume', get label() { return t('messages:reports.departments.names.costume'); }, categories: ['costumes'] },
  { id: 'makeup', get label() { return t('messages:reports.departments.names.makeup'); }, categories: ['makeup'] },
  { id: 'stunts', get label() { return t('messages:reports.departments.names.stunts'); }, categories: ['stunts', 'intimacy'] },
  { id: 'specialEffects', get label() { return t('story:tags.category.specialEffects'); }, categories: ['special-effects', 'mechanical-fx'] },
  { id: 'visualEffects', get label() { return t('story:tags.category.vfx'); }, categories: ['vfx', 'optical-fx'] },
  { id: 'camera', get label() { return t('messages:reports.departments.names.camera'); }, categories: ['special-equipment'] },
  { id: 'sound', get label() { return t('messages:reports.departments.names.sound'); }, categories: ['sound', 'music'] },
  { id: 'transport', get label() { return t('messages:reports.departments.names.transport'); }, categories: ['vehicles'] },
  { id: 'animals', get label() { return t('story:tags.category.animals'); }, categories: ['animals', 'animal-handler'] },
  { id: 'production', get label() { return t('messages:reports.departments.names.production'); }, categories: ['security', 'additional-labor'] },
];

interface Department extends ReportPart {
  /** Its place in the list. */
  order: number;
}

function departmentOf(categoryId: string, categories: ReadonlyMap<string, TagCategory>): Department {
  const order = DEPARTMENTS.findIndex((d) => d.categories.includes(categoryId));
  if (order >= 0) {
    const { id, label } = DEPARTMENTS[order];
    return { id, label, order };
  }
  const name = (categories.get(categoryId)?.name ?? categoryId).trim();
  // By name, so the same category added to two episodes is one department.
  return { id: `category:${name.toLowerCase()}`, label: name, order: DEPARTMENTS.length };
}

/** Something a department brings to a scene. */
export interface Need {
  department: Department;
  categoryId: string;
  category: string;
  item: string;
  scene: ReportScene;
  cast: string[];
  notes: string;
}

const tagName = (tag: TagItem) => (tag.name || tag.text || '').trim();

/** Everything the script's scenes need, scene by scene. */
export function needsOf(input: ReportInput): Need[] {
  const categories = new Map(input.tagCategories.map((c) => [c.id, c]));
  const categoryName = (id: string) => categories.get(id)?.name ?? id;
  const casts = scheduleScenes(input).map((s) => s.cast);
  const profiles = new Map(input.characterProfiles.map((p) => [characterKey(p.name), p]));
  return collectReportScenes(input.doc, input.timing).flatMap((scene, i) => {
    const needs = new Map<string, Need>();
    // The same thing tagged twice in a scene is brought once, with the notes of both.
    for (const tag of input.tags) {
      const item = tagName(tag);
      if (tag.categoryId === 'cast' || !item || !scene.tagIds.has(tag.id)) continue;
      const key = `${tag.categoryId}\u0000${item.toUpperCase()}`;
      const notes = plainText(tag.notes ?? '');
      const known = needs.get(key);
      if (!known) {
        needs.set(key, { department: departmentOf(tag.categoryId, categories), categoryId: tag.categoryId, category: categoryName(tag.categoryId), item, scene, cast: casts[i], notes });
      } else if (notes && !known.notes.includes(notes)) {
        known.notes = [known.notes, notes].filter(Boolean).join('; ');
      }
    }
    const details = readSceneDetails(input.doc.content?.[scene.nodeIndex]?.attrs?.[SCENE_DETAILS_ATTR]);
    const worn = Object.entries(details.costumes).flatMap(([who, refs]) => refs.flatMap((ref, n): Need[] => {
      const profile = profiles.get(who);
      const item = profile?.costumes?.find((c) => c.id === ref.costumeId)?.name?.trim();
      if (!profile || !item) return [];
      return [{
        department: departmentOf('costumes', categories), categoryId: 'costumes', category: categoryName('costumes'), item, scene,
        cast: [profile.name], notes: n > 0 ? ref.when.trim() : '',
      }];
    }));
    return [...needs.values(), ...worn];
  });
}

/** When a scene is shot: what the day is called, and what sorts it into shooting order. */
interface Slot {
  day: string;
  sort: string;
}
const NOT_SCHEDULED = '~';

/** The slots of a schedule, by the strip's id on it. */
function slotsOf(days: ScheduledDay[], byDateFirst: boolean, place = 0): Map<string, Slot> {
  const pad = (n: number) => String(n).padStart(5, '0');
  const slots = new Map<string, Slot>();
  calendarDays(days).forEach((group, g) => group.forEach((d, u) => d.strips.forEach((strip, i) => {
    if (strip.kind !== 'scene') return;
    slots.set(strip.id, {
      day: [shootDayTitle(d), d.day.date].filter(Boolean).join(' · '),
      sort: [byDateFirst ? d.day.date || NOT_SCHEDULED : '', pad(place), pad(g), pad(u), pad(i)].join('|'),
    });
  })));
  return slots;
}

interface PlacedNeed extends Need {
  slot?: Slot;
  episode?: string;
}

function departmentParts(needs: readonly Need[]): ReportPart[] {
  const found = new Map(needs.map((n) => [n.department.id, n.department]));
  return [...found.values()]
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label))
    .map(({ id, label }) => ({ id, label }));
}

function departmentTable(all: PlacedNeed[], part: string | undefined): ReportTable {
  const parts = departmentParts(all);
  const place = new Map(parts.map((p, i) => [p.id, i]));
  const at = (n: PlacedNeed) => place.get(n.department.id)!;
  const when = (n: PlacedNeed) => n.slot?.sort ?? NOT_SCHEDULED;
  const needs = all.filter((n) => part === undefined || n.department.id === part)
    // Stable, so scenes on no day stay in script order, and a scene's items in the order they were tagged.
    .sort((a, b) => at(a) - at(b) || (when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : 0));
  const label = parts.find((p) => p.id === part)?.label;
  const scheduled = all.some((n) => n.slot);
  const episodes = all.some((n) => n.episode !== undefined);
  const scenes = new Set(needs.map((n) => n.scene));
  const cells = (department: string, day: string, episode: string, rest: string[]) =>
    [...(label ? [] : [department]), ...(scheduled ? [day] : []), ...(episodes ? [episode] : []), ...rest];
  return {
    title: [t('messages:reports.departments.label'), label].filter(Boolean).join(' · '),
    summary: [plural(needs.length, 'taggedItem'), plural(scenes.size, 'scene')].join(' · '),
    columns: cells(t('messages:reports.departments.columns.department'), t('messages:reports.departments.columns.shootDay'), t('projects:seriesReports.columns.episode'), [
      t('messages:reports.schedule.columns.scene'), t('messages:reports.schedule.columns.set'), t('messages:reports.schedule.columns.time'),
      t('messages:reports.schedule.columns.pages'), t('messages:reports.breakdown.columns.category'), t('messages:reports.breakdown.columns.item'),
      t('messages:reports.schedule.columns.cast'), t('messages:reports.breakdown.columns.notes'),
    ]),
    rows: needs.map((n) => cells(n.department.label, n.slot?.day ?? t('messages:reports.schedule.unscheduled'), n.episode ?? '', [
      n.scene.number, [n.scene.prefix, n.scene.location].filter(Boolean).join(' '), n.scene.timeOfDay, formatEighths(n.scene.eighths),
      n.category, n.item, n.cast.join(', '), n.notes,
    ])),
  };
}

/** The departments with something to bring to the script. */
export const departmentsWithItems = (input: ReportInput): ReportPart[] => departmentParts(needsOf(input));

/** What every department brings, or only the one `part` names. */
export function departmentBreakdownReport(input: ReportInput): ReportTable {
  const slots = slotsOf(layOutSchedule(input.shootingSchedule ?? [], scheduleScenes(input)).days, false);
  return departmentTable(needsOf(input).map((n) => ({ ...n, slot: n.scene.uid ? slots.get(n.scene.uid) : undefined })), input.part);
}

// The parts and the table are read from the same episodes; read them once per list.
const seriesCache = new WeakMap<Episode[], PlacedNeed[]>();

/**
 * What the departments bring to every episode. A scene's shoot day is on its
 * own script's schedule, or on that of another episode that has it.
 */
function seriesNeeds(episodes: Episode[]): PlacedNeed[] {
  const cached = seriesCache.get(episodes);
  if (cached) return cached;
  const labels = episodeLabels(episodes.map((e) => e.title));
  const inputs = episodes.map((e) => savedReportInput(e.doc as Record<string, unknown>));
  const scenes = inputs.map((input) => scheduleScenes(input));
  const schedules = inputs.map((input, i) => layOutSchedule(input.shootingSchedule ?? [], scenes[i]).days);
  const slots = schedules.map((days, i) => slotsOf(days, true, i));
  const needs = episodes.flatMap((episode, e) => {
    const elsewhere = new Map<number, Slot>();
    schedules.forEach((days, host) => {
      if (!episode.id) return;
      matchEpisodeScenes(days.map((d) => d.day), { scriptId: episode.id, scenes: scenes[e] }).forEach((match, id) => {
        const slot = slots[host].get(id);
        if (!slot || !('scene' in match)) return;
        const at = scenes[e].indexOf(match.scene);
        if (!elsewhere.has(at)) elsewhere.set(at, slot);
      });
    });
    return needsOf(inputs[e]).map((n): PlacedNeed => ({
      ...n, episode: labels[e], slot: (n.scene.uid ? slots[e].get(n.scene.uid) : undefined) ?? elsewhere.get(n.scene.index),
    }));
  });
  seriesCache.set(episodes, needs);
  return needs;
}

export const seriesDepartments = (episodes: Episode[]): ReportPart[] => departmentParts(seriesNeeds(episodes));

export const seriesDepartmentReport = (episodes: Episode[], part?: string): ReportTable => departmentTable(seriesNeeds(episodes), part);
