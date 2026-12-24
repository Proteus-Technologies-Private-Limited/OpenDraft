/**
 * The Story Bible: the script's world beyond its characters — props, places,
 * rules, groups and lore — as entries that link to each other and to the
 * characters, with the scenes each is named in.
 *
 * Entries are kept with the script in its document data (stores/
 * pluginDataStore) under STORY_BIBLE_KEY, the per-script JSON that is already
 * saved, carried through .odraft, backups, FDX and Fountain, and synced to
 * collaborators. Character profiles stay where they are; an entry links to a
 * character by name.
 *
 * Entries shared by a whole series are the same `BibleEntry`, kept with the
 * project instead (utils/seriesBible); utils/storyKnowledge reads who knows what.
 */
import type { JSONContent } from '@tiptap/react';
import { characterKey, jsonBlockText, singleLine } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { uuid } from './uuid';

export const STORY_BIBLE_KEY = 'opendraft.storyBible';

export const BIBLE_KINDS = ['item', 'place', 'rule', 'group', 'lore', 'secret', 'other'] as const;
export type BibleKind = typeof BIBLE_KINDS[number];

/** Someone who knows the entry, and where they learn it; from the start when it names no script and no scene. */
export interface Knowing {
  /** Character key. */
  character: string;
  /** The script they learn it in, for an entry a whole series shares. Its title finds it where the id is another device's. */
  scriptId?: string;
  script?: string;
  /** The scene they learn it in: its stable id where it has one, and its number and heading as last seen. */
  sceneUid?: string;
  number?: string;
  heading?: string;
}

export interface BibleEntry {
  id: string;
  name: string;
  kind: BibleKind;
  description: string;
  /** Ids of the entries this one links to. Links read both ways (relatedEntries). */
  links: string[];
  /** Characters it links to, by character key. */
  characters: string[];
  /** Who knows it, one record a character. Absent when nobody is listed. */
  knownBy?: Knowing[];
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : []);

function readKnownBy(raw: unknown): Knowing[] {
  const out = new Map<string, Knowing>();
  for (const item of Array.isArray(raw) ? raw : []) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const character = characterKey(str(r.character));
    if (!character || out.has(character)) continue;
    const knowing: Knowing = { character };
    for (const key of ['scriptId', 'script', 'sceneUid', 'number', 'heading'] as const) {
      if (str(r[key])) knowing[key] = singleLine(str(r[key]));
    }
    out.set(character, knowing);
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
    const knownBy = readKnownBy(r.knownBy);
    out.push({
      id,
      name: singleLine(str(r.name)),
      kind: (BIBLE_KINDS as readonly string[]).includes(str(r.kind)) ? r.kind as BibleKind : 'other',
      description: str(r.description),
      links: [...new Set(strings(r.links))].filter((link) => link !== id),
      characters: [...new Set(strings(r.characters).map(characterKey).filter(Boolean))],
      ...(knownBy.length ? { knownBy } : {}),
    });
  }
  return out;
}

/** The value to keep in the document data: undefined when there is nothing. */
export function storyBibleValue(entries: readonly BibleEntry[]): { entries: BibleEntry[] } | undefined {
  return entries.length ? { entries: [...entries] } : undefined;
}

export function newBibleEntry(name: string, kind: BibleKind): BibleEntry {
  return { id: uuid(), name: singleLine(name).trim(), kind, description: '', links: [], characters: [] };
}

/** The list with one entry replaced (matched by id), or added when it is new. */
export function putEntry(entries: readonly BibleEntry[], entry: BibleEntry): BibleEntry[] {
  return entries.some((e) => e.id === entry.id) ? entries.map((e) => (e.id === entry.id ? entry : e)) : [...entries, entry];
}

/** The list without the entry, and without any link to it. */
export function removeEntry(entries: readonly BibleEntry[], id: string): BibleEntry[] {
  return entries.filter((e) => e.id !== id).map((e) => (e.links.includes(id) ? { ...e, links: e.links.filter((l) => l !== id) } : e));
}

/** Link or unlink two entries. A link is kept once, on whichever side has it; unlinking clears both. */
export function setLinked(entries: readonly BibleEntry[], a: string, b: string, on: boolean): BibleEntry[] {
  if (a === b) return [...entries];
  if (on) {
    if (relatedEntries(entries, a).some((e) => e.id === b)) return [...entries];
    return entries.map((e) => (e.id === a ? { ...e, links: [...e.links, b] } : e));
  }
  return entries.map((e) => {
    if (e.id === a && e.links.includes(b)) return { ...e, links: e.links.filter((l) => l !== b) };
    if (e.id === b && e.links.includes(a)) return { ...e, links: e.links.filter((l) => l !== a) };
    return e;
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
  return entries.map((e) => (names(e) ? {
    ...e,
    characters: [...new Set(e.characters.map((c) => (c === a ? b : c)))],
    // Renamed into someone already listed: their own record stands.
    ...(e.knownBy ? { knownBy: readKnownBy(
      [...e.knownBy.filter((k) => k.character === b), ...e.knownBy.filter((k) => k.character !== b)]
        .map((k) => (k.character === a ? { ...k, character: b } : k)),
    ) } : {}),
  } : e));
}
