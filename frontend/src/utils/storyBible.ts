/**
 * The Story Bible: the script's world beyond its characters — props, places,
 * peoples, beliefs, magic, history and so on — as entries that link to each
 * other and to the characters, with the scenes each is named in.
 *
 * Entries are kept with the script in its document data (stores/
 * pluginDataStore) under STORY_BIBLE_KEY, the per-script JSON that is already
 * saved, carried through .odraft, backups, FDX and Fountain, and synced to
 * collaborators. Character profiles stay where they are; an entry links to a
 * character by name.
 *
 * Entries shared by a whole series are the same `BibleEntry`, kept with the
 * project instead (utils/seriesBible); utils/storyKnowledge reads who knows what,
 * and utils/storyQuestions the story's open questions.
 */
import type { JSONContent } from '@tiptap/react';
import { characterKey, jsonBlockText, singleLine } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { uuid } from './uuid';

export const STORY_BIBLE_KEY = 'opendraft.storyBible';

/** The built-in categories, in the order they are listed. */
export const BIBLE_KINDS = [
  'item', 'place', 'group', 'species', 'culture', 'religion', 'language', 'government',
  'magic', 'technology', 'rule', 'event', 'lore', 'secret', 'question', 'research', 'other',
] as const;
export type BibleKind = typeof BIBLE_KINDS[number];

/** The details each category asks about, by key (labels: story:storyBible.fields). */
export const KIND_FIELDS = {
  item: ['owner', 'appearance', 'abilities'],
  place: ['climate', 'people', 'leader'],
  group: ['goal', 'leader', 'people'],
  species: ['appearance', 'habitat', 'abilities'],
  culture: ['values', 'customs', 'dailyLife'],
  religion: ['beliefs', 'customs', 'leader'],
  language: ['people', 'sound', 'phrases'],
  government: ['leader', 'laws', 'opposition'],
  magic: ['source', 'howItWorks', 'limits'],
  technology: ['howItWorks', 'owner', 'limits'],
  rule: ['limits', 'broken'],
  event: ['when', 'cause', 'consequences'],
  lore: [],
  secret: [],
  question: ['answer'],
  research: ['source'],
  other: [],
} as const satisfies Record<BibleKind, readonly string[]>;
export type BibleField = typeof KIND_FIELDS[BibleKind][number];
const FIELD_KEYS: BibleField[] = [...new Set(Object.values(KIND_FIELDS).flat())];

/** A place in the scripts: a scene, or a whole script when it names no scene. */
export interface SceneRef {
  /** The script it is in, for an entry a whole series shares. Its title finds it where the id is another device's. */
  scriptId?: string;
  script?: string;
  /** The scene: its stable id where it has one, and its number and heading as last seen. */
  sceneUid?: string;
  number?: string;
  heading?: string;
}

/** Someone who knows the entry, and where they learn it; from the start when it names no script and no scene. */
export interface Knowing extends SceneRef {
  /** Character key. */
  character: string;
}

/** What a scene does with a question: asks it, hints at the answer, or gives it. */
export const QUESTION_PARTS = ['raised', 'clue', 'answered'] as const;
export type QuestionPart = typeof QUESTION_PARTS[number];

export interface QuestionScene extends SceneRef {
  part: QuestionPart;
}

export interface BibleEntry {
  id: string;
  name: string;
  kind: BibleKind;
  /** The writer's own category, for an entry of kind 'other'. */
  category?: string;
  description: string;
  /** Answers to the category's questions (KIND_FIELDS), by field key. */
  details?: Record<string, string>;
  /** Ids of the entries this one links to. Links read both ways (relatedEntries). */
  links: string[];
  /** Characters it links to, by character key. */
  characters: string[];
  /** How a link is meant ("enemy of"), by linked entry id, or characterNoteKey for a character. */
  linkNotes?: Record<string, string>;
  /** Who knows it, one record a character. Absent when nobody is listed. */
  knownBy?: Knowing[];
  /** Whether a question's answer (details.answer) is settled. Absent when it is not. */
  answerLocked?: true;
  /** The scenes that show a question. Absent when there are none. */
  questionScenes?: QuestionScene[];
}

/** The linkNotes key of a linked character. */
export const characterNoteKey = (character: string) => `c:${character}`;

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : []);

/** The non-empty strings of a stored map that pass `keep`; undefined when none do. */
function textMap(v: unknown, keep: (key: string) => boolean = () => true): Record<string, string> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const kept = Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1].trim() && keep(e[0]));
  return kept.length ? Object.fromEntries(kept) : undefined;
}

/** The map with one key set, or removed when the text is blank. */
const withText = (map: Record<string, string> | undefined, key: string, text: string) => textMap({ ...map, [key]: text.trim() });

export function readSceneRef(r: Record<string, unknown>): SceneRef {
  const ref: SceneRef = {};
  for (const key of ['scriptId', 'script', 'sceneUid', 'number', 'heading'] as const) {
    if (str(r[key])) ref[key] = singleLine(str(r[key]));
  }
  return ref;
}

function readQuestionScenes(raw: unknown): QuestionScene[] {
  return (Array.isArray(raw) ? raw : []).flatMap((item): QuestionScene[] => {
    if (!item || typeof item !== 'object') return [];
    const part = QUESTION_PARTS.find((p) => p === (item as { part?: unknown }).part);
    const ref = readSceneRef(item as Record<string, unknown>);
    return part && (ref.scriptId || ref.script || ref.sceneUid || ref.heading) ? [{ part, ...ref }] : [];
  });
}

function readKnownBy(raw: unknown): Knowing[] {
  const out = new Map<string, Knowing>();
  for (const item of Array.isArray(raw) ? raw : []) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const character = characterKey(str(r.character));
    if (!character || out.has(character)) continue;
    out.set(character, { character, ...readSceneRef(r) });
  }
  return [...out.values()];
}

/**
 * The entries as stored, whatever a file or a collaborator sent; anything malformed is dropped.
 * A link to an entry that is not in this list is kept: it can be one the series shares.
 */
export function readStoryBible(raw: unknown): BibleEntry[] {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { entries?: unknown }).entries)
    ? (raw as { entries: unknown[] }).entries : [];
  const seen = new Set<string>();
  const out: BibleEntry[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const id = str(r.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const kind = (BIBLE_KINDS as readonly string[]).includes(str(r.kind)) ? r.kind as BibleKind : 'other';
    const category = kind === 'other' ? singleLine(str(r.category)).trim() : '';
    const details = textMap(r.details);
    const linkNotes = textMap(r.linkNotes);
    const knownBy = readKnownBy(r.knownBy);
    const questionScenes = readQuestionScenes(r.questionScenes);
    out.push(keepLinkedNotes({
      id,
      name: singleLine(str(r.name)),
      kind,
      ...(category ? { category } : {}),
      description: str(r.description),
      ...(details ? { details } : {}),
      links: [...new Set(strings(r.links))].filter((link) => link !== id),
      characters: [...new Set(strings(r.characters).map(characterKey).filter(Boolean))],
      ...(linkNotes ? { linkNotes } : {}),
      ...(knownBy.length ? { knownBy } : {}),
      ...(kind === 'question' && r.answerLocked === true && details?.answer ? { answerLocked: true as const } : {}),
      ...(questionScenes.length ? { questionScenes } : {}),
    }));
  }
  return out;
}

/** The entry without notes on links it no longer has. */
export function keepLinkedNotes(entry: BibleEntry): BibleEntry {
  if (!entry.linkNotes) return entry;
  const { linkNotes, ...rest } = entry;
  const kept = textMap(linkNotes, (key) => entry.links.includes(key) || entry.characters.some((c) => characterNoteKey(c) === key));
  return kept ? { ...rest, linkNotes: kept } : rest;
}

/** The value to keep in the document data: undefined when there is nothing. */
export function storyBibleValue(entries: readonly BibleEntry[]): { entries: BibleEntry[] } | undefined {
  return entries.length ? { entries: [...entries] } : undefined;
}

export function newBibleEntry(name: string, kind: BibleKind, category?: string): BibleEntry {
  return { id: uuid(), name: singleLine(name).trim(), kind, ...(category ? { category } : {}), description: '', links: [], characters: [] };
}

/** The writer's own categories in use, sorted. */
export function ownCategories(entries: readonly BibleEntry[]): string[] {
  return [...new Set(entries.flatMap((e) => e.category ?? []))].sort((a, b) => a.localeCompare(b));
}

/**
 * The entry moved to a category. A name already in use in another case keeps its first spelling.
 * Only a question has a lock to undo, so one that becomes something else is unlocked.
 */
export function withCategory(entry: BibleEntry, kind: BibleKind, name = '', inUse: readonly string[] = []): BibleEntry {
  const own = kind === 'other' ? singleLine(name).trim() : '';
  const category = inUse.find((c) => c.toLocaleLowerCase() === own.toLocaleLowerCase()) ?? own;
  const moved = withKey({ ...entry, kind }, 'category', category || undefined);
  return kind === 'question' ? moved : withKey(moved, 'answerLocked', undefined);
}

/** The entries by category: built-in ones in order, then the writer's own, then the uncategorized. Empty ones are left out. */
export function groupEntries(entries: readonly BibleEntry[]): { kind: BibleKind; category?: string; entries: BibleEntry[] }[] {
  const groups: { kind: BibleKind; category?: string }[] = [
    ...BIBLE_KINDS.filter((kind) => kind !== 'other').map((kind) => ({ kind })),
    ...ownCategories(entries).map((category) => ({ kind: 'other' as const, category })),
    { kind: 'other' },
  ];
  return groups
    .map((g) => ({ ...g, entries: entries.filter((e) => e.kind === g.kind && e.category === g.category) }))
    .filter((g) => g.entries.length > 0);
}

/** The fields to show for an entry: its category's, then any other it was given an answer to before it changed category. */
export function entryFields(entry: BibleEntry): BibleField[] {
  const own: readonly BibleField[] = KIND_FIELDS[entry.kind];
  return [...own, ...FIELD_KEYS.filter((key) => !own.includes(key) && entry.details?.[key])];
}

/** The entry with one detail answered. A locked answer stays as it is. */
export function withDetail(entry: BibleEntry, field: BibleField, text: string): BibleEntry {
  if (field === 'answer' && entry.answerLocked) return entry;
  return withKey(entry, 'details', withText(entry.details, field, text));
}

/** Whether an entry's name, category, description, details or link notes contain the text (given in lower case). */
export function entryContains(entry: BibleEntry, text: string): boolean {
  return [entry.name, entry.category ?? '', entry.description, ...Object.values(entry.details ?? {}), ...Object.values(entry.linkNotes ?? {})]
    .some((s) => s.toLocaleLowerCase().includes(text));
}

/** The list with one entry replaced (matched by id), or added when it is new. */
export function putEntry(entries: readonly BibleEntry[], entry: BibleEntry): BibleEntry[] {
  return entries.some((e) => e.id === entry.id) ? entries.map((e) => (e.id === entry.id ? entry : e)) : [...entries, entry];
}

/** The list without the entry, and without any link to it. */
export function removeEntry(entries: readonly BibleEntry[], id: string): BibleEntry[] {
  return entries.filter((e) => e.id !== id).map((e) => unlinked(e, id));
}

/** Link or unlink two entries. A link is kept once, on whichever side has it; unlinking clears both. */
export function setLinked(entries: readonly BibleEntry[], a: string, b: string, on: boolean): BibleEntry[] {
  if (a === b) return [...entries];
  if (on) {
    if (relatedEntries(entries, a).some((e) => e.id === b)) return [...entries];
    return entries.map((e) => (e.id === a ? { ...e, links: [...e.links, b] } : e));
  }
  return entries.map((e) => {
    if (e.id === a) return unlinked(e, b);
    if (e.id === b) return unlinked(e, a);
    return e;
  });
}

/** The entry without its link to another, or that link's note. */
export function unlinked(entry: BibleEntry, id: string): BibleEntry {
  return entry.links.includes(id) ? keepLinkedNotes({ ...entry, links: entry.links.filter((l) => l !== id) }) : entry;
}

/** The entry without its link to a character, or that link's note. */
export function withoutCharacter(entry: BibleEntry, character: string): BibleEntry {
  return keepLinkedNotes({ ...entry, characters: entry.characters.filter((c) => c !== character) });
}

/** The entry with a note on one of its links, by linkNotes key; a blank note is removed. */
export function withLinkNote(entry: BibleEntry, key: string, note: string): BibleEntry {
  return withKey(entry, 'linkNotes', withText(entry.linkNotes, key, note));
}

/** The note on the link between two entries, whichever side keeps it. */
export function linkNote(entries: readonly BibleEntry[], a: string, b: string): string {
  const noteOn = (from: string, to: string) => entries.find((e) => e.id === from)?.linkNotes?.[to];
  return noteOn(a, b) ?? noteOn(b, a) ?? '';
}

/** Note how two entries are linked. The note is kept once, on a side that has the link. */
export function setLinkNote(entries: readonly BibleEntry[], a: string, b: string, note: string): BibleEntry[] {
  const holder = entries.find((e) => e.id === a)?.links.includes(b) ? a : b;
  return entries.map((e) => {
    if (e.id !== a && e.id !== b) return e;
    const other = e.id === a ? b : a;
    return withLinkNote(e, other, e.id === holder && e.links.includes(other) ? note : '');
  });
}

/** Entries linked to `id`, either way, in list order. */
export function relatedEntries(entries: readonly BibleEntry[], id: string): BibleEntry[] {
  const own = entries.find((e) => e.id === id)?.links ?? [];
  return entries.filter((e) => e.id !== id && (own.includes(e.id) || e.links.includes(id)));
}

/** A test for whether text names the entry: the whole name, in any case, not inside a longer word. */
export function nameMatcher(name: string): (text: string) => boolean {
  const words = name.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return () => false;
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u');
  return (text) => re.test(text.toLocaleLowerCase());
}

export interface MentionScene {
  /** Index of the heading among the document's top-level nodes. */
  nodeIndex: number;
  number: string;
  heading: string;
}

/** The scenes whose heading or lines name the entry. */
export function scenesNaming(doc: JSONContent, name: string): MentionScene[] {
  const names = nameMatcher(name);
  const out: MentionScene[] = [];
  let scene: (MentionScene & { hit: boolean }) | null = null;
  const close = () => { if (scene?.hit) out.push({ nodeIndex: scene.nodeIndex, number: scene.number, heading: scene.heading }); };
  let count = 0;
  (doc.content ?? []).forEach((node, nodeIndex) => {
    const type = node.type || '';
    if (type === 'titlePage' || isNonPrintingType(type)) return;
    const text = jsonBlockText(node);
    if (type === 'sceneHeading') {
      const heading = singleLine(text).trim();
      if (!heading) return;
      close();
      const number = node.attrs?.sceneNumber;
      count++;
      scene = { nodeIndex, number: number != null && String(number).trim() ? String(number) : String(count), heading, hit: names(heading) };
      return;
    }
    if (scene && !scene.hit && names(text)) scene.hit = true;
  });
  close();
  return out;
}

/** The entries with a renamed character's links, and what they know, following it; the same list when none names it. */
export function renameBibleCharacter(entries: BibleEntry[], from: string, to: string): BibleEntry[] {
  const [a, b] = [characterKey(from), characterKey(to)];
  const names = (e: BibleEntry) => e.characters.includes(a) || !!e.knownBy?.some((k) => k.character === a);
  if (!a || !b || a === b || !entries.some(names)) return entries;
  return entries.map((e) => {
    if (!names(e)) return e;
    const notes = [e.linkNotes?.[characterNoteKey(b)], e.linkNotes?.[characterNoteKey(a)]].filter(Boolean);
    const renamed = {
      ...e,
      characters: [...new Set(e.characters.map((c) => (c === a ? b : c)))],
      // Renamed into someone already listed: their own record stands.
      ...(e.knownBy ? { knownBy: readKnownBy(
        [...e.knownBy.filter((k) => k.character === b), ...e.knownBy.filter((k) => k.character !== b)]
          .map((k) => (k.character === a ? { ...k, character: b } : k)),
      ) } : {}),
    };
    return notes.length ? keepLinkedNotes(withLinkNote(renamed, characterNoteKey(b), notes.join('; '))) : renamed;
  });
}

/**
 * The entry with an optional key set in its place, or removed when undefined.
 * Keeping the key where it was lets the dialog tell an unchanged entry from a
 * changed one by comparing them as JSON.
 */
function withKey<K extends 'category' | 'details' | 'linkNotes' | 'answerLocked'>(entry: BibleEntry, key: K, value: BibleEntry[K] | undefined): BibleEntry {
  if (value !== undefined) return { ...entry, [key]: value };
  const rest = { ...entry };
  delete rest[key];
  return rest;
}
