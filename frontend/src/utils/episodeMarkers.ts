/**
 * Hook and paywall markers for vertical episodes (the Vertical Series format).
 *
 * A hook is a line an episode is built to catch or keep the viewer with: the
 * opening beat, or the cliffhanger it ends on. The paywall is the episode from
 * which viewers pay. Both are one `episodeMarker` attribute on the element they
 * mark — the line for a hook, the episode's heading for the paywall — so they
 * move, sync and undo with the script (see editor/extensions/EpisodeMarkers).
 */
import type { JSONContent } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { VERTICAL_SERIES_ID, VERTICAL_SERIES_TEMPLATE } from '../stores/templates/verticalSeriesTemplate';
import { BOOKMARKABLE_TYPES } from './bookmarks';
import { jsonBlockText, singleLine } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { elementTimeline, type TimingOptions } from './scriptTiming';

export const EPISODE_MARKER_ATTR = 'episodeMarker';
export type EpisodeMarker = 'hook' | 'paywall';

/** The heading an episode starts at: New Act under another name. */
export const EPISODE_TYPE = 'newAct';

/** Elements that can be a hook: every line of the script itself. */
const HOOK_TYPES = new Set<string>(
  BOOKMARKABLE_TYPES.filter((type) => type !== EPISODE_TYPE && type !== 'endOfAct' && !isNonPrintingType(type)),
);

/** The marker an element carries, or null when it has none that fits its type. */
export function episodeMarkerOf(type: string | undefined, attrs: Record<string, unknown> | null | undefined): EpisodeMarker | null {
  const value = attrs?.[EPISODE_MARKER_ATTR];
  if (value === 'paywall') return type === EPISODE_TYPE ? value : null;
  if (value === 'hook') return HOOK_TYPES.has(type ?? '') ? value : null;
  return null;
}

/** Whether a format is written in episodes: Vertical Series, or a writer's copy of it. */
export function isEpisodeFormat(tpl: Pick<FormattingTemplate, 'id' | 'rules'>): boolean {
  return tpl.id === VERTICAL_SERIES_ID
    || tpl.rules[EPISODE_TYPE]?.label === VERTICAL_SERIES_TEMPLATE.rules[EPISODE_TYPE].label;
}

export interface MarkedElement {
  marker: EpisodeMarker;
  pos: number;
}

/** Every marker in the script, in order. */
export function listEpisodeMarkers(doc: PMNode): MarkedElement[] {
  const out: MarkedElement[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const marker = episodeMarkerOf(node.type.name, node.attrs);
    if (marker) out.push({ marker, pos });
    return false;
  });
  return out;
}

export interface MarkerTarget {
  pos: number;
  marked: boolean;
}

/** The line at `pos` that can be a hook, and whether it is one. */
export function hookTargetAt(doc: PMNode, pos: number): MarkerTarget | null {
  const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  const node = $pos.parent;
  if (!node.isTextblock || !HOOK_TYPES.has(node.type.name)) return null;
  return { pos: $pos.before(), marked: episodeMarkerOf(node.type.name, node.attrs) === 'hook' };
}

/** The heading of the episode holding `pos`, and whether the paywall is on it. */
export function paywallTargetAt(doc: PMNode, pos: number): MarkerTarget | null {
  let target: MarkerTarget | null = null;
  doc.forEach((node, offset) => {
    if (offset <= pos && node.type.name === EPISODE_TYPE) {
      target = { pos: offset, marked: episodeMarkerOf(node.type.name, node.attrs) === 'paywall' };
    }
  });
  return target;
}

export function toggleHook(tr: Transaction, target: MarkerTarget): Transaction {
  return tr.setNodeAttribute(target.pos, EPISODE_MARKER_ATTR, target.marked ? null : 'hook');
}

/** A script has one paywall, so setting it on an episode takes it off any other. */
export function togglePaywall(tr: Transaction, target: MarkerTarget): Transaction {
  for (const { marker, pos } of listEpisodeMarkers(tr.doc)) {
    if (marker === 'paywall') tr.setNodeAttribute(pos, EPISODE_MARKER_ATTR, null);
  }
  return target.marked ? tr : tr.setNodeAttribute(target.pos, EPISODE_MARKER_ATTR, 'paywall');
}

export interface EpisodeHook {
  text: string;
  /** Estimated seconds into the episode. */
  atSeconds: number;
}

export interface Episode {
  /** The heading as written ("EPISODE 1"). */
  heading: string;
  /** The lines before the first episode heading, which belong to no episode. */
  lead: boolean;
  /** Estimated screen time. */
  seconds: number;
  hooks: EpisodeHook[];
  /** Null when the script has no paywall. */
  paid: boolean | null;
}

/** The script's episodes with their hooks. Lines before the first heading count only if they hold a hook. */
export function collectEpisodes(doc: JSONContent, timing: TimingOptions): Episode[] {
  const times = new Map(elementTimeline(doc, timing).map((entry) => [entry.index, entry]));
  const lead: Episode = { heading: '', lead: true, seconds: 0, hooks: [], paid: null };
  const episodes: Episode[] = [];
  let current = lead;
  let paywall = -1;

  (doc.content ?? []).forEach((node, index) => {
    if (node.type === EPISODE_TYPE) {
      current = { heading: singleLine(jsonBlockText(node)).trim(), lead: false, seconds: 0, hooks: [], paid: null };
      if (paywall < 0 && episodeMarkerOf(node.type, node.attrs) === 'paywall') paywall = episodes.length;
      episodes.push(current);
    }
    const atSeconds = current.seconds;
    const visit = (child: JSONContent) => {
      if (episodeMarkerOf(child.type, child.attrs) === 'hook') {
        current.hooks.push({ text: singleLine(jsonBlockText(child)).trim(), atSeconds });
        return;
      }
      child.content?.forEach(visit);
    };
    visit(node);
    current.seconds += times.get(index)?.seconds ?? 0;
  });

  if (paywall >= 0) episodes.forEach((episode, i) => { episode.paid = i >= paywall; });
  return lead.hooks.length ? [lead, ...episodes] : episodes;
}

/** Whether a saved script carries any marker. */
export function hasEpisodeMarkers(node: JSONContent): boolean {
  return episodeMarkerOf(node.type, node.attrs) !== null || (node.content ?? []).some(hasEpisodeMarkers);
}
