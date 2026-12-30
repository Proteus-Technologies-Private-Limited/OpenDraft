/**
 * The Story Bible a series shares: entries kept with the project
 * (`ProjectProperties.story_bible`) rather than with one script, so every
 * episode or book in it reads the same ones.
 *
 * The Story Bible shows both lists as one. A link between a shared entry and
 * one of the script's own is kept on the script's side: the project's other
 * scripts do not have that entry, and would be left with a link to nothing.
 */
import type { ProjectProperties } from '../services/api';
import {
  keepLinkedNotes, linkNote, putEntry, relatedEntries, setLinked, setLinkNote, unlinked, type BibleEntry, type SceneRef,
} from './storyBible';

export interface BibleLists {
  /** The open script's own entries. */
  script: BibleEntry[];
  /** The entries the whole project shares. */
  series: BibleEntry[];
}

/** Both lists as one. An entry in both, part-way through being moved, is the shared one. */
export function allEntries({ script, series }: BibleLists): BibleEntry[] {
  const shared = new Set(series.map((e) => e.id));
  return [...series, ...script.filter((e) => !shared.has(e.id))];
}

const has = (list: readonly BibleEntry[], id: string) => list.some((e) => e.id === id);

/** Link or unlink two entries, whichever list each is in. */
export function setLinkedAcross(lists: BibleLists, a: string, b: string, on: boolean): BibleLists {
  if (has(lists.series, a) === has(lists.series, b)) {
    return { script: setLinked(lists.script, a, b, on), series: setLinked(lists.series, a, b, on) };
  }
  if (!on) {
    const cut = (list: BibleEntry[]) => list.map((e) => {
      const other = e.id === a ? b : e.id === b ? a : null;
      return other ? unlinked(e, other) : e;
    });
    return { script: cut(lists.script), series: cut(lists.series) };
  }
  if (relatedEntries(allEntries(lists), a).some((e) => e.id === b)) return lists;
  const [own, shared] = has(lists.series, a) ? [b, a] : [a, b];
  return { ...lists, script: lists.script.map((e) => (e.id === own ? { ...e, links: [...e.links, shared] } : e)) };
}

/** Note how two entries are linked, whichever list each is in. The note is kept where the link is. */
export function setLinkNoteAcross(lists: BibleLists, a: string, b: string, note: string): BibleLists {
  const noted = new Map(setLinkNote(allEntries(lists), a, b, note).map((e) => [e.id, e]));
  const from = (list: BibleEntry[]) => list.map((e) => ((e.id === a || e.id === b) && noted.get(e.id)) || e);
  return { script: from(lists.script), series: from(lists.series) };
}

/** The script a move starts from: what it places "in this script" is then said to be in. */
export interface HomeScript {
  id?: string;
  title: string;
}

/** The entry as other scripts can read it: every scene it names says which script it is in. */
export function forSeries(entry: BibleEntry, { id, title }: HomeScript): BibleEntry {
  const inScript = <R extends SceneRef>(ref: R): R => (!ref.scriptId && !ref.script && (ref.sceneUid || ref.heading)
    ? { ...ref, ...(id ? { scriptId: id } : {}), script: title } : ref);
  return {
    ...entry,
    ...(entry.knownBy ? { knownBy: entry.knownBy.map(inScript) } : {}),
    ...(entry.questionScenes ? { questionScenes: entry.questionScenes.map(inScript) } : {}),
  };
}

/*
 * An entry changes lists in two steps, put where it is going and then taken
 * from where it was, with a save in between (services/moveBibleEntry). Each
 * step reads only the list it changes as that is by then, and the entry.
 */

/** The shared list with one of the script's entries, and its links to entries shared already. */
export function putInSeries(series: BibleEntry[], entry: BibleEntry, script: BibleEntry[]): BibleEntry[] {
  const both = allEntries({ script, series: series.filter((e) => e.id !== entry.id) });
  const shared = relatedEntries(both, entry.id).filter((e) => series.some((s) => s.id === e.id)).map((e) => e.id);
  return putEntry(series, keepLinkedNotes({ ...entry, links: shared }));
}

/** The script's list without an entry it now shares. Its links to the script's other entries move to those. */
export function takeFromScript(script: BibleEntry[], id: string): BibleEntry[] {
  const entry = script.find((e) => e.id === id);
  if (!entry) return script;
  return script.filter((e) => e.id !== id).map((e) => {
    if (!entry.links.includes(e.id) || e.links.includes(id)) return e;
    const note = entry.linkNotes?.[e.id];
    return { ...e, links: [...e.links, id], ...(note ? { linkNotes: { ...e.linkNotes, [id]: note } } : {}) };
  });
}

/** The script's list with an entry the series shares, holding the links the two have there. */
export function putInScript(script: BibleEntry[], id: string, series: BibleEntry[]): BibleEntry[] {
  const entry = series.find((e) => e.id === id);
  if (!entry) return script;
  const linked = relatedEntries(series, id).map((e) => e.id);
  const notes = Object.fromEntries(linked.map((other) => [other, linkNote(series, id, other)]).filter(([, note]) => note));
  return putEntry(script, keepLinkedNotes({ ...entry, links: linked, linkNotes: { ...entry.linkNotes, ...notes } }));
}

/** `entry` with what changed in another copy of it between two readings. Its links stay: each list keeps its own. */
export function withChanges(entry: BibleEntry, before: BibleEntry, after: BibleEntry): BibleEntry {
  const next: Record<string, unknown> = { ...entry };
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof BibleEntry>) {
    if (key === 'id' || key === 'links' || key === 'linkNotes') continue;
    if (JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
    if (after[key] === undefined) delete next[key];
    else next[key] = after[key];
  }
  return keepLinkedNotes(next as unknown as BibleEntry);
}

/**
 * Project properties without the shared Story Bible, for every write but its
 * own: they are written whole, from a copy that can be older than the bible.
 */
export function withoutStoryBible<T extends Partial<ProjectProperties>>(properties: T): Omit<T, 'story_bible'> {
  const rest = { ...properties };
  delete rest.story_bible;
  return rest;
}
