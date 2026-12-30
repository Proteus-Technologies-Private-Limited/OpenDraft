/**
 * Scene status and scene fields: where each scene stands in the writing
 * (Outline, First Draft, Revised, Locked) and whatever else the writer wants
 * to keep per scene — whose point of view it is, a draft owner, a mood.
 *
 * The list of statuses and fields belongs to the script and is saved with it
 * (`_sceneFields`, see utils/saveContent); null until the writer changes it,
 * which reads as the defaults below. A scene's own status and field values
 * are kept in its scene details (utils/sceneDetails) on the scene heading, so
 * they move with the scene and reach collaborators like any other edit.
 *
 * The default statuses and the POV field have no stored name: they show in
 * the reader's language until the writer renames them.
 */
import { uuid } from './uuid';
import { t } from '../i18n';
import { PLOTLINE_COLORS } from './plotlines';

export interface SceneStatus {
  id: string;
  /** Empty for a default status that keeps its translated name. */
  name: string;
  color: string;
}

/** A free text value, one of a list of choices, or one of the script's characters. */
export type SceneFieldType = 'text' | 'choice' | 'character';

export interface SceneField {
  id: string;
  /** Empty for a default field that keeps its translated name. */
  name: string;
  type: SceneFieldType;
  /** The values a choice field offers. */
  options: string[];
}

export interface SceneFieldSetup {
  statuses: SceneStatus[];
  fields: SceneField[];
  /** Id of the status from which a scene counts as finished (utils/writerSplit). Absent for the usual one. */
  finishedFrom?: string;
}

export const DEFAULT_STATUS_IDS = ['outline', 'firstDraft', 'revised', 'locked'] as const;
const DEFAULT_STATUS_COLORS: Record<(typeof DEFAULT_STATUS_IDS)[number], string> = {
  outline: '#9aa0a6',
  firstDraft: '#e89b4f',
  revised: '#4a9eff',
  locked: '#6abf69',
};
/** The field that says who writes the scene: a choice field whose choices are the writers (utils/writerSplit). */
export const WRITER_FIELD_ID = 'writer';
/** The fields that have a translated name of their own; a script starts with POV only. */
const NAMED_FIELD_IDS = ['pov', WRITER_FIELD_ID] as const;

export const DEFAULT_SCENE_FIELD_SETUP: SceneFieldSetup = Object.freeze({
  statuses: DEFAULT_STATUS_IDS.map((id) => ({ id, name: '', color: DEFAULT_STATUS_COLORS[id] })),
  fields: [{ id: 'pov', name: '', type: 'character' as const, options: [] }],
});

const UNSAFE_IDS = new Set(['__proto__', 'constructor', 'prototype', 'hasOwnProperty', 'toString', 'valueOf']);
const TYPES: SceneFieldType[] = ['text', 'choice', 'character'];
const COLOR = /^#[0-9a-f]{6}$/i;

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

/** The setup as read from a file or a collaborator: null when there is none, anything malformed dropped. */
export function normalizeSceneFieldSetup(raw: unknown): SceneFieldSetup | null {
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return null; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  const fresh = (seen: Set<string>, id: unknown): boolean => {
    // Ids are used as keys of each scene's field values: never one that means the prototype.
    if (typeof id !== 'string' || !id || UNSAFE_IDS.has(id) || seen.has(id)) return false;
    seen.add(id);
    return true;
  };
  const statusIds = new Set<string>();
  const fieldIds = new Set<string>();

  const statuses: SceneStatus[] = [];
  for (const s of Array.isArray(r.statuses) ? r.statuses : []) {
    if (!s || typeof s !== 'object' || !fresh(statusIds, (s as SceneStatus).id)) continue;
    const { id, name, color } = s as Record<string, unknown>;
    statuses.push({
      id: id as string,
      name: cleanText(name),
      color: typeof color === 'string' && COLOR.test(color) ? color : PLOTLINE_COLORS[statuses.length % PLOTLINE_COLORS.length],
    });
  }
  const fields: SceneField[] = [];
  for (const f of Array.isArray(r.fields) ? r.fields : []) {
    if (!f || typeof f !== 'object' || !fresh(fieldIds, (f as SceneField).id)) continue;
    const { id, name, type, options } = f as Record<string, unknown>;
    fields.push({
      id: id as string,
      name: cleanText(name),
      type: TYPES.includes(type as SceneFieldType) ? (type as SceneFieldType) : 'text',
      options: cleanOptions(Array.isArray(options) ? options : []),
    });
  }
  const finishedFrom = typeof r.finishedFrom === 'string' && statusIds.has(r.finishedFrom) ? r.finishedFrom : '';
  return { statuses, fields, ...(finishedFrom ? { finishedFrom } : {}) };
}

/** Choices as kept: one line each, no blanks, no repeats. */
export function cleanOptions(options: unknown[]): string[] {
  return [...new Set(options.map(cleanText).filter(Boolean))];
}

/** The setup in use: the script's own, or the defaults when it has none. */
export function activeSceneFieldSetup(setup: SceneFieldSetup | null | undefined): SceneFieldSetup {
  return setup ?? DEFAULT_SCENE_FIELD_SETUP;
}

type DefaultId = (typeof DEFAULT_STATUS_IDS)[number] | (typeof NAMED_FIELD_IDS)[number];
const isDefaultId = (id: string): id is DefaultId =>
  (DEFAULT_STATUS_IDS as readonly string[]).includes(id) || (NAMED_FIELD_IDS as readonly string[]).includes(id);

/** The status's name: its own, or a default's in the reader's language; empty when it has neither. */
export function sceneStatusName(status: SceneStatus): string {
  return status.name || (isDefaultId(status.id) ? t(`story:sceneStatus.defaults.${status.id}`) : '');
}

export function sceneFieldName(field: SceneField): string {
  return field.name || (isDefaultId(field.id) ? t(`story:sceneStatus.defaults.${field.id}`) : '');
}

/** The scene's status, or null for none — or one deleted from the list since. */
export function statusById(setup: SceneFieldSetup, id: string | undefined): SceneStatus | null {
  return (id && setup.statuses.find((s) => s.id === id)) || null;
}

/** A new status, in the next colour no other status uses. */
export function newSceneStatus(existing: SceneStatus[], name: string): SceneStatus {
  const used = new Set(existing.map((s) => s.color));
  const color = PLOTLINE_COLORS.find((c) => !used.has(c)) ?? PLOTLINE_COLORS[existing.length % PLOTLINE_COLORS.length];
  return { id: uuid(), name: cleanText(name), color };
}

export function newSceneField(name: string, type: SceneFieldType = 'text'): SceneField {
  return { id: uuid(), name: cleanText(name), type, options: [] };
}

/** The setup with one item moved up (-1) or down (1); unchanged at either end. */
export function moveItem<T>(list: T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (index < 0 || to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** Ids of the fields whose values name a character, which follow a character's rename. */
export function characterFieldIds(setup: SceneFieldSetup | null | undefined): Set<string> {
  return new Set(activeSceneFieldSetup(setup).fields.filter((f) => f.type === 'character').map((f) => f.id));
}

/** A writable copy of the defaults, kept as the script's own setup. */
export function copyOfDefaults(): SceneFieldSetup {
  return {
    statuses: DEFAULT_SCENE_FIELD_SETUP.statuses.map((st) => ({ ...st })),
    fields: DEFAULT_SCENE_FIELD_SETUP.fields.map((f) => ({ ...f, options: [...f.options] })),
  };
}

/**
 * Whether the script uses statuses and fields: its setup has been opened or
 * changed, or a scene has a status or a field value. Until then the panels
 * show no status picker, filter or POV field, so a script that does not use
 * them looks as it did before.
 */
export function sceneFieldsInUse(
  setup: SceneFieldSetup | null | undefined,
  scenes: Iterable<{ status?: string; fields?: Record<string, string> }>,
): boolean {
  if (setup) return true;
  for (const scene of scenes) {
    if (scene.status || (scene.fields && Object.keys(scene.fields).length)) return true;
  }
  return false;
}
