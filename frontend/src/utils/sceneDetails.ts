/**
 * What a scene holds beyond its text: who is in it and what they wear, how
 * its location looks, and the shots written in it.
 *
 * Who speaks in a scene and where it is set are read from the script. Only
 * what the script cannot say is entered by hand, and it is kept on the scene
 * heading as the `sceneDetails` attribute — beside the synopsis and the scene
 * colour — so it moves with the scene when it is cut, pasted or reordered and
 * reaches collaborators like any other edit:
 *
 * - the costumes each character wears, in order, with a note on when a change
 *   happens (a character can change costume within a scene);
 * - characters who are there without speaking;
 * - which of the location's looks the scene shows, and a note on how the place
 *   differs in this scene;
 * - the day of the story it happens on ("DAY 2", "NIGHT 1"), for continuity,
 *   and the date, for how old everyone is;
 * - voice notes recorded about it;
 * - what the writer tells the director about it at the tone meeting.
 *
 * Costumes belong to the character profile and looks to the location record;
 * a scene names them by id, so renaming a costume or replacing its image
 * changes every scene that uses it. A shot names which of a character's
 * costumes it shows when the scene has more than one (`shotCostumes` on the
 * shot node).
 */
import type { Node as PmNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { characterKey, singleLine } from './nodeText';
import { parseHeadingLocation, type LocationType } from './locationData';
import { sceneUidOf } from './beatScenes';
import { cleanStoryDate } from './characterAges';
import { SHOT_DETAILS_ATTR, readShotDetails, type ShotDetails } from './shotDetails';
import { storyboardFramesIn, type StoryboardFrame } from './storyboard';
import { readVoiceNotes, type VoiceNote } from './voiceNotes';

export const SCENE_DETAILS_ATTR = 'sceneDetails';
export const SHOT_COSTUMES_ATTR = 'shotCostumes';

/** The notes a scene can carry into the tone meeting, in the order they are read. */
export const TONE_NOTE_KINDS = ['matters', 'tone', 'keep'] as const;
export type ToneNoteKind = typeof TONE_NOTE_KINDS[number];

/** The parts of a character a scene can put to the test, as their profile names them. */
export const DESIRE_KINDS = ['want', 'need', 'contradiction'] as const;
export type DesireKind = typeof DESIRE_KINDS[number];

/** One costume a character wears in a scene. */
export interface SceneCostumeRef {
  /** Id of a costume on the character's profile. */
  costumeId: string;
  /** When the change into it happens; unused for the first costume. */
  when: string;
}

export interface SceneDetails {
  /** Costumes per character (by character key), in the order they are worn. */
  costumes: Record<string, SceneCostumeRef[]>;
  /** Characters who are in the scene without speaking, by character key. */
  present: string[];
  /** Id of the location look the scene shows; null for the one its time of day suggests. */
  lookId: string | null;
  /** What is different about the location in this scene. */
  setting: string;
  /**
   * The day of the story the scene happens on ("DAY 2", "NIGHT 1"), as the
   * writer names it. Absent when none is given, so details written before
   * story days existed read exactly as they did.
   */
  storyDay?: string;
  /** The date the scene happens ("1994", "1994-06-12"), for the characters' ages (utils/characterAges). Absent for none. */
  storyDate?: string;
  /** Id of the scene's status (utils/sceneStatus). Absent for none. */
  status?: string;
  /** The scene's field values, by field id (utils/sceneStatus). Absent when none is filled in. */
  fields?: Record<string, string>;
  /** Where each character stands in this scene — their state or goal (Character Arcs), by character key. */
  arcs?: Record<string, string>;
  /** What the scene tests in each character — their want, need or contradiction — by character key. */
  tests?: Record<string, DesireKind[]>;
  /** How long the writer means the scene to run, in pages (Outline). Absent when none is set. */
  pageTarget?: number;
  /** Ids of the scenes this scene leads to — its effects (Story Timeline, utils/storyCauses). Absent for none. */
  leadsTo?: string[];
  /**
   * Where the scene happens in the story when that is not where it is in the
   * script (a flashback, a cold open): right after the scene with this id, or
   * STORY_START for before every other scene (utils/storyCauses). Absent: as in the script.
   */
  storyAfter?: string;
  /** Recordings about the scene (utils/voiceNotes), in the order they were made. Absent for none. */
  voiceNotes?: VoiceNote[];
  /** For the director: what matters in the scene, its tone and what not to lose. Absent when none is written. */
  toneNotes?: Partial<Record<ToneNoteKind, string>>;
  /** The turn the story takes here, named in a few words (Script Study). Absent for none. */
  plotPoint?: string;
  /** What the scene says about the script's theme (Script Study). Absent for none. */
  theme?: string;
}

export const EMPTY_SCENE_DETAILS: SceneDetails = Object.freeze({
  costumes: Object.freeze({}) as Record<string, SceneCostumeRef[]>,
  present: Object.freeze([]) as unknown as string[],
  lookId: null,
  setting: '',
}) as SceneDetails;

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

const KNOWN_KEYS = new Set(['costumes', 'present', 'lookId', 'setting', 'storyDay', 'storyDate', 'status', 'fields', 'arcs', 'tests', 'pageTarget', 'leadsTo', 'storyAfter', 'voiceNotes', 'toneNotes', 'plotPoint', 'theme']);
/** Never kept: names that mean an object's prototype to code that copies keys one by one. */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Keys this version does not know, kept as they came so a newer version's details survive an edit here. */
function unknownKeys(r: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(r).filter(([key]) => !KNOWN_KEYS.has(key) && !UNSAFE_KEYS.has(key)));
}

/**
 * A heading's scene details, whatever the file or a collaborator sent. Anything
 * malformed is dropped rather than repaired: a costume without an id cannot be
 * shown, and a name that is not a string cannot be matched. Keys from a newer
 * version are kept untouched.
 */
export function readSceneDetails(raw: unknown): SceneDetails {
  let value = raw;
  if (typeof value === 'string') {
    // The HTML form (copy and paste) carries the details as JSON text.
    try { value = JSON.parse(value); } catch { return EMPTY_SCENE_DETAILS; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return EMPTY_SCENE_DETAILS;
  const r = value as Record<string, unknown>;

  const costumes: Record<string, SceneCostumeRef[]> = {};
  if (r.costumes && typeof r.costumes === 'object' && !Array.isArray(r.costumes)) {
    for (const [name, list] of Object.entries(r.costumes as Record<string, unknown>)) {
      const key = characterKey(name);
      if (!key || !Array.isArray(list)) continue;
      const refs: SceneCostumeRef[] = [];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const c = item as Record<string, unknown>;
        const costumeId = text(c.costumeId);
        if (!costumeId || refs.some((x) => x.costumeId === costumeId)) continue;
        refs.push({ costumeId, when: text(c.when) });
      }
      if (refs.length) costumes[key] = [...(costumes[key] ?? []), ...refs];
    }
  }

  const present = Array.isArray(r.present)
    ? [...new Set(r.present.filter((x): x is string => typeof x === 'string').map(characterKey).filter(Boolean))]
    : [];
  const lookId = text(r.lookId) || null;
  const setting = text(r.setting);
  const storyDay = cleanStoryDay(text(r.storyDay));
  const storyDate = cleanStoryDate(r.storyDate);
  const arcs: Record<string, string> = {};
  if (r.arcs && typeof r.arcs === 'object' && !Array.isArray(r.arcs)) {
    for (const [name, note] of Object.entries(r.arcs as Record<string, unknown>)) {
      const key = characterKey(name);
      if (key && !UNSAFE_KEYS.has(key) && typeof note === 'string' && note.trim()) arcs[key] = note;
    }
  }
  const tests = readTests(r.tests);
  const status = text(r.status);
  const fields = readFieldValues(r.fields);
  const pageTarget = cleanPageTarget(r.pageTarget);
  const leadsTo = Array.isArray(r.leadsTo)
    ? [...new Set(r.leadsTo.filter((x): x is string => typeof x === 'string' && x !== '' && !UNSAFE_KEYS.has(x)))]
    : [];
  const storyAfter = text(r.storyAfter);
  const voiceNotes = readVoiceNotes(r.voiceNotes);
  const toneNotes = readToneNotes(r.toneNotes);
  const plotPoint = singleLine(text(r.plotPoint)).trim();
  const theme = text(r.theme).trim();
  const details: SceneDetails = {
    ...unknownKeys(r), costumes, present, lookId, setting,
    ...(storyDay ? { storyDay } : {}),
    ...(storyDate ? { storyDate } : {}),
    ...(status ? { status } : {}),
    ...(fields ? { fields } : {}),
    ...(pageTarget ? { pageTarget } : {}),
    ...(Object.keys(arcs).length ? { arcs } : {}),
    ...(tests ? { tests } : {}),
    ...(leadsTo.length ? { leadsTo } : {}),
    ...(storyAfter ? { storyAfter } : {}),
    ...(voiceNotes.length ? { voiceNotes } : {}),
    ...(toneNotes ? { toneNotes } : {}),
    ...(plotPoint ? { plotPoint } : {}),
    ...(theme ? { theme } : {}),
  };
  return isEmptySceneDetails(details) ? EMPTY_SCENE_DETAILS : details;
}

/** Whether there is nothing to store. */
export function isEmptySceneDetails(d: SceneDetails): boolean {
  return !Object.keys(d.costumes).length && !d.present.length && !d.lookId && !d.setting && !d.storyDay && !d.storyDate && !d.pageTarget
    && !d.status && !Object.keys(d.fields ?? {}).length
    && !Object.keys(d.arcs ?? {}).length
    && !Object.keys(d.tests ?? {}).length
    && !d.leadsTo?.length && !d.storyAfter && !d.voiceNotes?.length && !Object.keys(d.toneNotes ?? {}).length && !d.plotPoint && !d.theme
    && !Object.keys(unknownKeys(d as unknown as Record<string, unknown>)).length;
}

// ── Status and fields ───────────────────────────────────────────────────────

/** Field values as kept: text values on one line, empty ones dropped; null when none is left. */
function readFieldValues(raw: unknown): Record<string, string> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: Record<string, string> = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (UNSAFE_KEYS.has(id)) continue;
    const v = typeof value === 'string' ? singleLine(value).trim() : '';
    if (id && v) out[id] = v;
  }
  return Object.keys(out).length ? out : null;
}

/** A heading's status and field values, as the scene list keeps them; absent when unset. */
export function sceneStatusFields(attrs: Record<string, unknown> | null | undefined): { status?: string; fields?: Record<string, string> } {
  const d = readSceneDetails(attrs?.[SCENE_DETAILS_ATTR]);
  return { ...(d.status ? { status: d.status } : {}), ...(d.fields ? { fields: d.fields } : {}) };
}

/** The scene with its status set; an empty id clears it. */
export function withSceneStatus(d: SceneDetails, statusId: string): SceneDetails {
  if (statusId === (d.status ?? '')) return d;
  const next: SceneDetails = { ...d };
  if (statusId) next.status = statusId;
  else delete next.status;
  return next;
}

/** A field's value on a scene, or '' — never a value inherited from Object.prototype. */
export function sceneFieldValue(fields: Record<string, string> | null | undefined, id: string): string {
  const value = fields && Object.hasOwn(fields, id) ? fields[id] : '';
  return typeof value === 'string' ? value : '';
}

/** The scene with one field's value set; an empty value clears it. */
export function withSceneField(d: SceneDetails, fieldId: string, value: string): SceneDetails {
  const v = singleLine(value).trim();
  if (!fieldId || UNSAFE_KEYS.has(fieldId) || v === sceneFieldValue(d.fields, fieldId)) return d;
  const fields = { ...d.fields };
  if (v) fields[fieldId] = v;
  else delete fields[fieldId];
  const next: SceneDetails = { ...d };
  if (Object.keys(fields).length) next.fields = fields;
  else delete next.fields;
  return next;
}

// ── Voice notes ─────────────────────────────────────────────────────────────

/** The scene with its voice notes changed; none left clears them. */
export function withVoiceNotes(d: SceneDetails, change: (notes: VoiceNote[]) => VoiceNote[]): SceneDetails {
  const voiceNotes = change(d.voiceNotes ?? []);
  const next: SceneDetails = { ...d, voiceNotes };
  if (!voiceNotes.length) delete next.voiceNotes;
  return next;
}

// ── Tone notes ──────────────────────────────────────────────────────────────

/** The tone notes as kept: known kinds only, blank ones dropped; null when none is left. */
function readToneNotes(raw: unknown): Partial<Record<ToneNoteKind, string>> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: Partial<Record<ToneNoteKind, string>> = {};
  for (const kind of TONE_NOTE_KINDS) {
    const note = text((raw as Record<string, unknown>)[kind]).trim();
    if (note) out[kind] = note;
  }
  return Object.keys(out).length ? out : null;
}

/** The scene with one of its tone notes set; a blank note clears it. */
export function withToneNote(d: SceneDetails, kind: ToneNoteKind, note: string): SceneDetails {
  const value = note.trim();
  if (value === (d.toneNotes?.[kind] ?? '')) return d;
  const toneNotes = readToneNotes({ ...d.toneNotes, [kind]: value });
  const next: SceneDetails = { ...d };
  if (toneNotes) next.toneNotes = toneNotes;
  else delete next.toneNotes;
  return next;
}

// ── Script Study ────────────────────────────────────────────────────────────

/** The scene with its plot point or its theme note set; a blank one clears it. */
export function withStudyNote(d: SceneDetails, kind: 'plotPoint' | 'theme', note: string): SceneDetails {
  const value = (kind === 'plotPoint' ? singleLine(note) : note).trim();
  if (value === (d[kind] ?? '')) return d;
  const next: SceneDetails = { ...d };
  if (value) next[kind] = value;
  else delete next[kind];
  return next;
}

// ── Character arcs ──────────────────────────────────────────────────────────

/** A character's arc note in the scene, or empty. */
export function arcIn(d: SceneDetails, character: string): string {
  return d.arcs?.[characterKey(character)] ?? '';
}

/** The scene with a character's arc note set; a blank note clears it. */
export function withArc(d: SceneDetails, character: string, note: string): SceneDetails {
  const key = characterKey(character);
  const value = note.trim() ? note : '';
  if (!key || UNSAFE_KEYS.has(key) || value === arcIn(d, key)) return d;
  const arcs = { ...d.arcs };
  if (value) arcs[key] = value;
  else delete arcs[key];
  const next: SceneDetails = { ...d, arcs };
  if (!Object.keys(arcs).length) delete next.arcs;
  return next;
}

// ── What a scene tests ──────────────────────────────────────────────────────

/** What each character is tested on, each kind once and in the same order; null when nothing is. */
function readTests(raw: unknown): Record<string, DesireKind[]> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: Record<string, DesireKind[]> = {};
  for (const [name, list] of Object.entries(raw as Record<string, unknown>)) {
    const key = characterKey(name);
    if (!key || UNSAFE_KEYS.has(key) || !Array.isArray(list)) continue;
    const kinds = DESIRE_KINDS.filter((k) => list.includes(k) || out[key]?.includes(k));
    if (kinds.length) out[key] = kinds;
  }
  return Object.keys(out).length ? out : null;
}

/** What the scene tests in a character. */
export function testsIn(d: SceneDetails, character: string): readonly DesireKind[] {
  return d.tests?.[characterKey(character)] ?? [];
}

/** The scene with one of a character's tests marked, or the mark taken off. */
export function withTest(d: SceneDetails, character: string, kind: DesireKind, on: boolean): SceneDetails {
  const key = characterKey(character);
  const before = testsIn(d, key);
  if (!key || UNSAFE_KEYS.has(key) || before.includes(kind) === on) return d;
  const kinds = DESIRE_KINDS.filter((k) => (k === kind ? on : before.includes(k)));
  const tests = { ...d.tests };
  if (kinds.length) tests[key] = kinds;
  else delete tests[key];
  const next: SceneDetails = { ...d, tests };
  if (!Object.keys(tests).length) delete next.tests;
  return next;
}

// ── Page targets ────────────────────────────────────────────────────────────

/** A page target as it is kept: a positive number of pages to the nearest eighth, or 0 for none. */
export function cleanPageTarget(value: unknown): number {
  const n = typeof value === 'string' ? Number(value.trim().replace(',', '.')) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return 0;
  return Math.min(999, Math.max(1, Math.round(n * 8)) / 8);
}

/** The scene with its page target set; 0 or nothing clears it. */
export function withPageTarget(d: SceneDetails, value: unknown): SceneDetails {
  const pageTarget = cleanPageTarget(value);
  if (pageTarget === (d.pageTarget ?? 0)) return d;
  const next: SceneDetails = { ...d };
  if (pageTarget) next.pageTarget = pageTarget;
  else delete next.pageTarget;
  return next;
}

// ── Story days ──────────────────────────────────────────────────────────────

/** A story day as it is kept: one line, without spaces around it, in capitals as headings are. */
export function cleanStoryDay(value: string): string {
  return singleLine(value).trim().replace(/\s+/g, ' ').toUpperCase();
}

/** The scene with its story day set; an empty one clears it. */
export function withStoryDay(d: SceneDetails, value: string): SceneDetails {
  const storyDay = cleanStoryDay(value);
  if (storyDay === (d.storyDay ?? '')) return d;
  const next: SceneDetails = { ...d };
  if (storyDay) next.storyDay = storyDay;
  else delete next.storyDay;
  return next;
}

/** The scene with its date set; anything that is not a date clears it. */
export function withStoryDate(d: SceneDetails, value: string): SceneDetails {
  const storyDate = cleanStoryDate(value);
  if (storyDate === (d.storyDate ?? '')) return d;
  const next: SceneDetails = { ...d };
  if (storyDate) next.storyDate = storyDate;
  else delete next.storyDate;
  return next;
}

const DIGIT = /^\p{Nd}$/u;
const isDigit = (cp: number) => DIGIT.test(String.fromCodePoint(cp));

/** The code point of zero in a decimal digit's script. Each script's digits run 0–9 in a block of ten. */
function zeroOf(cp: number): number {
  let start = cp;
  while (isDigit(start - 1)) start--;
  return cp - ((cp - start) % 10);
}

/**
 * The story day after `day`: its last number one higher, in the same digits
 * and at least as many of them ("DAY 2" → "DAY 3", "NIGHT 1" → "NIGHT 2",
 * "DAY 09" → "DAY 10", "দিন ১" → "দিন ২"); empty when it ends in no number.
 */
export function storyDayAfter(day: string): string {
  const match = /^(.*?)(\p{Nd}+)$/u.exec(cleanStoryDay(day));
  if (!match) return '';
  const digits = [...match[2]].map((c) => c.codePointAt(0)!);
  const zero = zeroOf(digits[digits.length - 1]);
  // Counted digit by digit, carrying, so a number of any length counts on
  // exactly: a Number would lose it past 15 digits and write it as 1e+21.
  const values = digits.map((cp) => cp - zeroOf(cp));
  let i = values.length - 1;
  while (i >= 0 && values[i] === 9) values[i--] = 0;
  if (i < 0) values.unshift(1);
  else values[i]++;
  return `${match[1]}${values.map((v) => String.fromCodePoint(zero + v)).join('')}`;
}

/**
 * The story days the Scene Details buttons offer a scene: the day of the
 * nearest scene before it that has one ("Same as before"), and the day after
 * that ("Next") — or, when no scene before it has a day, the day after its
 * own. Either is empty when there is none to offer or the scene already has it.
 */
export function storyDayChoices(daysBefore: Array<string | undefined>, own: string | undefined): { same: string; next: string } {
  const before = [...daysBefore].reverse().find(Boolean) ?? '';
  const next = storyDayAfter(before || own || '');
  return { same: before === (own ?? '') ? '' : before, next: next === (own ?? '') ? '' : next };
}

/** The value to store on the heading: null when there is nothing to keep. */
export function sceneDetailsAttr(d: SceneDetails): SceneDetails | null {
  return isEmptySceneDetails(d) ? null : d;
}

// ── Changes ─────────────────────────────────────────────────────────────────

/** The costumes a character wears in the scene, in order. */
export function costumesIn(d: SceneDetails, character: string): SceneCostumeRef[] {
  return d.costumes[characterKey(character)] ?? [];
}

function withCostumes(d: SceneDetails, character: string, list: SceneCostumeRef[]): SceneDetails {
  const key = characterKey(character);
  const costumes = { ...d.costumes };
  if (list.length) costumes[key] = list;
  else delete costumes[key];
  return { ...d, costumes };
}

/** The scene with a costume added after the character's others. A costume already listed is left alone. */
export function addSceneCostume(d: SceneDetails, character: string, costumeId: string): SceneDetails {
  const list = costumesIn(d, character);
  if (!costumeId || list.some((x) => x.costumeId === costumeId)) return d;
  return withCostumes(d, character, [...list, { costumeId, when: '' }]);
}

export function removeSceneCostume(d: SceneDetails, character: string, costumeId: string): SceneDetails {
  return withCostumes(d, character, costumesIn(d, character).filter((x) => x.costumeId !== costumeId));
}

export function setSceneCostumeWhen(d: SceneDetails, character: string, costumeId: string, when: string): SceneDetails {
  return withCostumes(d, character, costumesIn(d, character).map((x) => (x.costumeId === costumeId ? { ...x, when } : x)));
}

/** Move one of a character's costumes up (-1) or down (+1) the order they are worn in. */
export function moveSceneCostume(d: SceneDetails, character: string, costumeId: string, by: -1 | 1): SceneDetails {
  const list = [...costumesIn(d, character)];
  const i = list.findIndex((x) => x.costumeId === costumeId);
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return d;
  [list[i], list[j]] = [list[j], list[i]];
  return withCostumes(d, character, list);
}

export function addPresentCharacter(d: SceneDetails, character: string): SceneDetails {
  const key = characterKey(character);
  if (!key || d.present.includes(key)) return d;
  return { ...d, present: [...d.present, key] };
}

/** A non-speaking character taken out of the scene, with the costumes noted for them. */
export function removePresentCharacter(d: SceneDetails, character: string): SceneDetails {
  const key = characterKey(character);
  const next = withCostumes(d, key, []);
  return { ...next, present: next.present.filter((x) => x !== key) };
}

const NO_FIELDS: ReadonlySet<string> = new Set();

/**
 * The details after a character is renamed. The new name keeps the old one's arc note
 * (after its own), what the scene tests in them, and costumes after any it already had; a rename onto a character who speaks in
 * the scene drops the old name from those present without speaking.
 */
export function renameCharacterInDetails(
  d: SceneDetails, from: string, to: string, characterFields: ReadonlySet<string> = NO_FIELDS,
): SceneDetails {
  const a = characterKey(from);
  const b = characterKey(to);
  if (!a || !b || a === b) return d;
  // Character-type scene fields (the POV field, say) name the character too.
  let fields = d.fields;
  for (const [id, value] of Object.entries(d.fields ?? {})) {
    if (characterFields.has(id) && characterKey(value) === a) fields = { ...fields, [id]: b };
  }
  const moved = d.costumes[a];
  const wasPresent = d.present.includes(a);
  const arc = d.arcs?.[a];
  const tested = testsIn(d, a);
  if (!moved && !wasPresent && !arc && !tested.length) return fields === d.fields ? d : { ...d, fields };
  let next: SceneDetails = { ...d, ...(fields ? { fields } : {}), costumes: { ...d.costumes }, present: d.present.filter((x) => x !== a) };
  if (arc) {
    const arcs = { ...d.arcs };
    delete arcs[a];
    arcs[b] = arcs[b] ? `${arcs[b]}\n${arc}` : arc;
    next.arcs = arcs;
  }
  for (const kind of tested) next = withTest(withTest(next, b, kind, true), a, kind, false);
  delete next.costumes[a];
  if (moved) {
    const have = next.costumes[b] ?? [];
    next.costumes[b] = [...have, ...moved.filter((m) => !have.some((h) => h.costumeId === m.costumeId))];
  }
  if (wasPresent && !next.present.includes(b)) next = { ...next, present: [...next.present, b] };
  return next;
}

/**
 * The attribute a scene heading's details or a shot's costume choice needs
 * after `a` is renamed `b` (canonical names), or null when it names neither.
 * Shared by the editor's rename and a project's rename of saved scripts.
 */
export function renamedCharacterAttr(
  type: string, attrs: Record<string, unknown> | undefined, a: string, b: string, characterFields: ReadonlySet<string> = NO_FIELDS,
): { attr: string; value: unknown } | null {
  if (type === 'sceneHeading') {
    const before = readSceneDetails(attrs?.[SCENE_DETAILS_ATTR]);
    const after = renameCharacterInDetails(before, a, b, characterFields);
    return after !== before ? { attr: SCENE_DETAILS_ATTR, value: sceneDetailsAttr(after) } : null;
  }
  if (type === 'shot') {
    const picked = readShotCostumes(attrs?.[SHOT_COSTUMES_ATTR]);
    if (!picked[a]) return null;
    const next = { ...picked };
    if (!next[b]) next[b] = picked[a];
    delete next[a];
    return { attr: SHOT_COSTUMES_ATTR, value: Object.keys(next).length ? next : null };
  }
  return null;
}

/**
 * Rename a character in every scene's details and every shot's costume
 * choice, on the document as `tr` has it now (after the cues were rewritten).
 * Returns how many nodes changed.
 */
export function renameCharacterInScript(tr: Transaction, from: string, to: string, characterFields: ReadonlySet<string> = NO_FIELDS): number {
  const a = characterKey(from);
  const b = characterKey(to);
  if (!a || !b || a === b) return 0;
  const updates: { pos: number; attr: string; value: unknown }[] = [];
  tr.doc.descendants((node, pos) => {
    if (node.type.name === 'sceneHeading' || node.type.name === 'shot') {
      const update = renamedCharacterAttr(node.type.name, node.attrs, a, b, characterFields);
      if (update) updates.push({ pos, ...update });
      return false;
    }
    return !node.isTextblock;
  });
  for (const u of updates) tr.setNodeAttribute(u.pos, u.attr, u.value);
  return updates.length;
}

/** The details without any reference to a costume that has been deleted from its character. */
export function dropCostume(d: SceneDetails, character: string, costumeId: string): SceneDetails {
  return costumesIn(d, character).some((x) => x.costumeId === costumeId)
    ? removeSceneCostume(d, character, costumeId)
    : d;
}

// ── Shots ───────────────────────────────────────────────────────────────────

/** Which costume (by id) each character wears in a shot, as the shot node keeps it. */
export function readShotCostumes(raw: unknown): Record<string, string> {
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return {}; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [name, id] of Object.entries(value as Record<string, unknown>)) {
    const key = characterKey(name);
    if (key && typeof id === 'string' && id) out[key] = id;
  }
  return out;
}

/**
 * Whether a shot shows a character: their name, in capitals as a script
 * introduces people, or as a cue would write it, stands as a word in the shot.
 */
export function shotShowsCharacter(shotText: string, character: string): boolean {
  const name = characterKey(character);
  if (!name) return false;
  const upper = singleLine(shotText).toUpperCase();
  let from = 0;
  for (;;) {
    const i = upper.indexOf(name, from);
    if (i < 0) return false;
    const before = i > 0 ? upper[i - 1] : ' ';
    const after = i + name.length < upper.length ? upper[i + name.length] : ' ';
    if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) return true;
    from = i + 1;
  }
}

/**
 * The costume a character wears in a shot: the one the shot names if the
 * scene still lists it, else the first costume for the scene's first shot
 * and the last one after it — the change usually happens during the scene.
 */
export function shotCostumeFor(
  sceneCostumes: SceneCostumeRef[],
  shotChoice: string | undefined,
  shotIndex: number,
): string | null {
  if (!sceneCostumes.length) return null;
  if (shotChoice && sceneCostumes.some((c) => c.costumeId === shotChoice)) return shotChoice;
  return shotIndex === 0 ? sceneCostumes[0].costumeId : sceneCostumes[sceneCostumes.length - 1].costumeId;
}

// ── Reading the script ──────────────────────────────────────────────────────

export interface SceneShot {
  /** Position of the shot node in the document. */
  pos: number;
  text: string;
  costumes: Record<string, string>;
  details: ShotDetails;
  /** Its storyboard frames (utils/storyboard). */
  frames: StoryboardFrame[];
}

export interface SceneCastMember {
  /** Character key. */
  name: string;
  /** Dialogue blocks spoken in the scene. */
  lines: number;
  /** In the scene without speaking (entered by hand). */
  silent: boolean;
}

export interface SceneBrief {
  /** Place in the scene list, from 0, as the Navigator counts scenes. */
  index: number;
  /** Position of the scene heading. */
  pos: number;
  uid: string | null;
  heading: string;
  /** The stored scene number, or null. */
  number: string | null;
  synopsis: string;
  color: string;
  /** Location name parsed from the heading ('' when it names none). */
  location: string;
  locationType: LocationType;
  /** The heading's time of day, e.g. "NIGHT" ('' when it gives none). */
  timeOfDay: string;
  details: SceneDetails;
  /** Speakers in order of first line, then those present without speaking. */
  cast: SceneCastMember[];
  shots: SceneShot[];
}

const TIME_RE = /\s*[-.]\s*([\p{L} ]+?)\.?\s*$/u;

/** The time-of-day word at the end of a heading: `INT. KITCHEN - NIGHT` → `NIGHT`. */
export function headingTimeOfDay(heading: string): string {
  const line = singleLine(heading);
  const { name } = parseHeadingLocation(line);
  const m = line.match(TIME_RE);
  if (!m) return '';
  const word = m[1].trim().toUpperCase();
  // A heading with no time leaves the place name as the last word.
  return word && word !== name && !name.endsWith(word) ? word : '';
}

/**
 * Every scene in the script, in order, with who is in it and its shots.
 * Scenes are every scene heading, as the Navigator lists them, so `index`
 * matches the scene list the editor store keeps.
 */
export function collectSceneBriefs(doc: PmNode): SceneBrief[] {
  const out: SceneBrief[] = [];
  let current: (SceneBrief & { speakers: Map<string, number> }) | null = null;
  let speaker = '';

  const finish = () => {
    if (!current) return;
    const cast: SceneCastMember[] = [...current.speakers].map(([name, lines]) => ({ name, lines, silent: false }));
    for (const name of current.details.present) {
      if (!current.speakers.has(name)) cast.push({ name, lines: 0, silent: true });
    }
    const { speakers: _speakers, ...brief } = current;
    void _speakers;
    out.push({ ...brief, cast });
  };

  doc.descendants((node, pos) => {
    const type = node.type.name;
    if (type === 'sceneHeading') {
      finish();
      const heading = singleLine(node.textContent);
      const parsed = parseHeadingLocation(heading);
      current = {
        index: out.length,
        pos,
        uid: sceneUidOf(node.attrs),
        heading,
        number: node.attrs.sceneNumber == null ? null : String(node.attrs.sceneNumber),
        synopsis: text(node.attrs.synopsis),
        color: text(node.attrs.sceneColor),
        location: parsed.name,
        locationType: parsed.type,
        timeOfDay: headingTimeOfDay(heading),
        details: readSceneDetails(node.attrs[SCENE_DETAILS_ATTR]),
        cast: [],
        shots: [],
        speakers: new Map(),
      };
      speaker = '';
      return false;
    }
    if (!current) return !node.isTextblock;
    if (type === 'character') {
      speaker = characterKey(node.textContent);
      if (speaker && !current.speakers.has(speaker)) current.speakers.set(speaker, 0);
      return false;
    }
    if (type === 'dialogue') {
      if (speaker && current.speakers.has(speaker)) current.speakers.set(speaker, current.speakers.get(speaker)! + 1);
      return false;
    }
    if (type === 'shot') {
      current.shots.push({ pos, text: singleLine(node.textContent), costumes: readShotCostumes(node.attrs[SHOT_COSTUMES_ATTR]), details: readShotDetails(node.attrs[SHOT_DETAILS_ATTR]), frames: storyboardFramesIn(node.attrs) });
      return false;
    }
    if (node.isTextblock) {
      // Any other block ends a speech: a parenthetical does not, it sits inside one.
      if (type !== 'parenthetical') speaker = '';
      return false;
    }
    return true;
  });
  finish();
  return out;
}

/** The scene the document position `pos` is in, or null before the first heading. */
export function sceneAt(briefs: readonly SceneBrief[], pos: number): SceneBrief | null {
  let found: SceneBrief | null = null;
  for (const b of briefs) {
    if (b.pos > pos) break;
    found = b;
  }
  return found;
}
