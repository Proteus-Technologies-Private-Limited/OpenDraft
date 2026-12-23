/**
 * Scene filters for the navigator, and the named ones a writer saves.
 *
 * A filter is a set of conditions that all have to hold; an empty condition
 * means "any". Saved filters live in the script (`_sceneFilters`, see
 * utils/saveContent), so they travel with it to other devices and
 * collaborators, the way Scrivener collections and Ulysses filters do.
 */

import { uuid } from './uuid';
import { sceneFieldValue } from './sceneDetails';
import { statusById, type SceneFieldSetup } from './sceneStatus';

/** The status condition's value for scenes with no status. */
export const NO_STATUS = '__none';

export interface SceneFilter {
  /** Every one of these characters speaks in the scene. */
  characters: string[];
  /** Upper-cased location. */
  location: string;
  prefix: string;
  timeOfDay: string;
  color: string;
  /** A phrase the synopsis contains. */
  synopsis: string;
  /** A status id, NO_STATUS, or '' for any. */
  status: string;
  /** A value per scene field id. */
  fields: Record<string, string>;
  /** A breakdown tag name the scene carries. */
  tag: string;
  /** A plotline id the scene carries. */
  plotline: string;
}

export interface SavedSceneFilter {
  id: string;
  name: string;
  filter: SceneFilter;
}

/** What a scene offers to be filtered on. */
export interface FilterableScene {
  id: string;
  color?: string;
  synopsis?: string;
  status?: string;
  fields?: Record<string, string>;
  plotlineIds?: string[];
}

export interface FilterableDetail {
  characters: string[];
  location: string;
  prefix: string;
  timeOfDay: string;
}

export const EMPTY_SCENE_FILTER: SceneFilter = {
  characters: [], location: '', prefix: '', timeOfDay: '', color: '',
  synopsis: '', status: '', fields: {}, tag: '', plotline: '',
};

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function normalizeSceneFilter(raw: unknown): SceneFilter {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const fields: Record<string, string> = {};
  if (r.fields && typeof r.fields === 'object') {
    for (const [id, v] of Object.entries(r.fields as Record<string, unknown>)) {
      if (typeof v === 'string' && v) fields[id] = v;
    }
  }
  return {
    characters: Array.isArray(r.characters) ? r.characters.filter((c): c is string => typeof c === 'string' && !!c) : [],
    location: str(r.location),
    prefix: str(r.prefix),
    timeOfDay: str(r.timeOfDay),
    color: str(r.color),
    synopsis: str(r.synopsis),
    status: str(r.status),
    fields,
    tag: str(r.tag),
    plotline: str(r.plotline),
  };
}

export function normalizeSavedSceneFilters(raw: unknown): SavedSceneFilter[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SavedSceneFilter[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { id, name, filter } = item as Record<string, unknown>;
    if (typeof id !== 'string' || !id || seen.has(id)) continue;
    const label = str(name).trim();
    if (!label) continue;
    seen.add(id);
    out.push({ id, name: label, filter: normalizeSceneFilter(filter) });
  }
  return out;
}

/** The field conditions that still name a field the script has. */
function liveFields(filter: SceneFilter, setup: SceneFieldSetup): [string, string][] {
  return Object.entries(filter.fields).filter(([id, v]) => v && setup.fields.some((f) => f.id === id));
}

export function isSceneFilterEmpty(filter: SceneFilter, setup: SceneFieldSetup): boolean {
  return !filter.characters.length && !filter.location && !filter.prefix && !filter.timeOfDay
    && !filter.color && !filter.synopsis.trim() && !filter.status && !filter.tag && !filter.plotline
    && !liveFields(filter, setup).length;
}

export function sameSceneFilter(a: SceneFilter, b: SceneFilter): boolean {
  return JSON.stringify(normalizeSceneFilter(a)) === JSON.stringify(normalizeSceneFilter(b));
}

/**
 * Whether a scene passes the filter. `taggedScenes` maps a tag name to the ids
 * of the scenes that carry it (see scenesByTag).
 */
export function matchesSceneFilter(
  filter: SceneFilter,
  scene: FilterableScene,
  detail: FilterableDetail,
  setup: SceneFieldSetup,
  taggedScenes: Map<string, Set<string>>,
): boolean {
  if (filter.characters.length && !filter.characters.every((c) => detail.characters.includes(c))) return false;
  if (filter.location && detail.location.toUpperCase() !== filter.location) return false;
  if (filter.prefix && detail.prefix !== filter.prefix) return false;
  if (filter.timeOfDay && detail.timeOfDay !== filter.timeOfDay) return false;
  if (filter.color && (scene.color || '') !== filter.color) return false;
  const phrase = filter.synopsis.trim().toLowerCase();
  if (phrase && !(scene.synopsis || '').toLowerCase().includes(phrase)) return false;
  if (filter.status) {
    const status = statusById(setup, scene.status);
    if (filter.status === NO_STATUS ? status : status?.id !== filter.status) return false;
  }
  if (liveFields(filter, setup).some(([id, v]) => sceneFieldValue(scene.fields, id) !== v)) return false;
  if (filter.tag && !taggedScenes.get(filter.tag)?.has(scene.id)) return false;
  if (filter.plotline && !(scene.plotlineIds ?? []).includes(filter.plotline)) return false;
  return true;
}

/** Tag name → ids of the scenes it is tagged in. */
export function scenesByTag(tags: { name: string; sceneId: string | null }[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const tag of tags) {
    const name = tag.name.trim();
    if (!name || !tag.sceneId) continue;
    if (!out.has(name)) out.set(name, new Set());
    out.get(name)!.add(tag.sceneId);
  }
  return out;
}

export function newSavedSceneFilter(name: string, filter: SceneFilter): SavedSceneFilter {
  return { id: uuid(), name: name.trim(), filter: normalizeSceneFilter(filter) };
}
