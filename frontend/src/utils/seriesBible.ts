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
import { putEntry, relatedEntries, setLinked, type BibleEntry } from './storyBible';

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
      return other && e.links.includes(other) ? { ...e, links: e.links.filter((l) => l !== other) } : e;
    });
    return { script: cut(lists.script), series: cut(lists.series) };
  }
  if (relatedEntries(allEntries(lists), a).some((e) => e.id === b)) return lists;
  const [own, shared] = has(lists.series, a) ? [b, a] : [a, b];
  return { ...lists, script: lists.script.map((e) => (e.id === own ? { ...e, links: [...e.links, shared] } : e)) };
}

/**
 * Share one of the script's entries with the whole project, or bring a shared
 * one back into this script, keeping what it links to. `script` is the open
 * script, which what its characters learn "in this script" is then said to be in.
 */
export function moveEntry(
  lists: BibleLists, id: string, to: 'script' | 'series', script: { id?: string; title: string },
): BibleLists {
  const from = to === 'series' ? lists.script : lists.series;
  const entry = from.find((e) => e.id === id);
  if (!entry) return lists;
  const linked = relatedEntries(allEntries(lists), id).map((e) => e.id);
  const knownBy = to === 'series'
    ? entry.knownBy?.map((k) => (!k.scriptId && !k.script && (k.sceneUid || k.heading)
      ? { ...k, ...(script.id ? { scriptId: script.id } : {}), script: script.title } : k))
    : entry.knownBy;
  const bare: BibleEntry = { ...entry, links: [], ...(knownBy ? { knownBy } : {}) };
  const without = (list: BibleEntry[]) => list.filter((e) => e.id !== id)
    .map((e) => (e.links.includes(id) ? { ...e, links: e.links.filter((l) => l !== id) } : e));
  const moved: BibleLists = {
    script: to === 'script' ? putEntry(without(lists.script), bare) : without(lists.script),
    series: to === 'series' ? putEntry(without(lists.series), bare) : without(lists.series),
  };
  return linked.reduce((next, other) => setLinkedAcross(next, id, other, true), moved);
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
