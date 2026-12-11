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
 */
import type { JSONContent } from '@tiptap/react';
import { characterKey, jsonBlockText, singleLine } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { uuid } from './uuid';

export const STORY_BIBLE_KEY = 'opendraft.storyBible';

export const BIBLE_KINDS = ['item', 'place', 'rule', 'group', 'lore', 'other'] as const;
export type BibleKind = typeof BIBLE_KINDS[number];

export interface BibleEntry {
  id: string;
  name: string;
  kind: BibleKind;
  description: string;
  /** Ids of the entries this one links to. Links read both ways (relatedEntries). */
  links: string[];
  /** Characters it links to, by character key. */
  characters: string[];
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : []);

/** The entries as stored, whatever a file or a collaborator sent; anything malformed is dropped. */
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
    out.push({
      id,
      name: singleLine(str(r.name)),
      kind: (BIBLE_KINDS as readonly string[]).includes(str(r.kind)) ? r.kind as BibleKind : 'other',
      description: str(r.description),
      links: [...new Set(strings(r.links))],
      characters: [...new Set(strings(r.characters).map(characterKey).filter(Boolean))],
    });
  }
  const ids = new Set(out.map((e) => e.id));
  return out.map((e) => ({ ...e, links: e.links.filter((id) => id !== e.id && ids.has(id)) }));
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

/** The entries with a renamed character's links following it; the same list when none links to it. */
export function renameBibleCharacter(entries: BibleEntry[], from: string, to: string): BibleEntry[] {
  const [a, b] = [characterKey(from), characterKey(to)];
  if (!a || !b || a === b || !entries.some((e) => e.characters.includes(a))) return entries;
  return entries.map((e) => (e.characters.includes(a)
    ? { ...e, characters: [...new Set(e.characters.map((c) => (c === a ? b : c)))] }
    : e));
}
