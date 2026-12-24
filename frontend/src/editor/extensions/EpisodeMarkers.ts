/**
 * EpisodeMarkers — the hook and paywall markers of a vertical series, stored as
 * an `episodeMarker` attribute on the element (utils/episodeMarkers) and drawn
 * as a small badge in the left margin. Never printed or exported.
 *
 * The badge is a floated widget for the same reasons as the bookmark flag (see
 * Bookmark.ts), so the script's layout and page breaks are untouched.
 */
import { Extension } from '@tiptap/core';
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { t } from '../../i18n';
import { BOOKMARKABLE_TYPES } from '../../utils/bookmarks';
import { EPISODE_MARKER_ATTR, episodeMarkerOf, listEpisodeMarkers, type EpisodeMarker } from '../../utils/episodeMarkers';

export const episodeMarkersPluginKey = new PluginKey<DecorationSet>('episodeMarkers');

function badge(marker: EpisodeMarker): HTMLElement {
  const el = document.createElement('span');
  const label = marker === 'hook' ? t('story:episodeMarkers.hook') : t('story:episodeMarkers.paywall');
  el.className = `episode-marker episode-marker--${marker}`;
  el.contentEditable = 'false';
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', label);
  el.title = label;
  return el;
}

function buildDecorations(state: EditorState): DecorationSet {
  return DecorationSet.create(state.doc, listEpisodeMarkers(state.doc).map(({ marker, pos }) =>
    Decoration.widget(pos + 1, () => badge(marker), {
      side: -1,
      ignoreSelection: true,
      marks: [],
      key: `episode-marker:${marker}`,
    })));
}

function withoutPaywall(fragment: Fragment): Fragment {
  const nodes: PMNode[] = [];
  fragment.forEach((node) => {
    nodes.push(episodeMarkerOf(node.type.name, node.attrs) === 'paywall'
      ? node.type.create({ ...node.attrs, [EPISODE_MARKER_ATTR]: null }, node.content, node.marks)
      : node);
  });
  return Fragment.fromArray(nodes);
}

/**
 * Where a marked element was split in two and both halves kept its marker:
 * splitting mid-line copies every attribute, which `keepOnSplit: false` does
 * not cover. The half left empty gives it up, else the second. Two lines
 * marked in a row by the writer are left alone.
 */
export function splitMarkerCopies(before: PMNode, after: PMNode): number[] {
  const markers = listEpisodeMarkers(after);
  if (markers.length <= listEpisodeMarkers(before).length) return [];
  const start = before.content.findDiffStart(after.content);
  if (start === null) return [];
  for (const [i, { marker, pos }] of markers.entries()) {
    const next = markers[i + 1];
    const first = after.nodeAt(pos);
    if (!first || !next || next.marker !== marker || next.pos !== pos + first.nodeSize) continue;
    // Everything before `start` is unchanged, so the split element is still at `pos` in the old script.
    if (start < pos || start > next.pos) continue;
    const whole = before.nodeAt(pos);
    if (whole?.textContent !== first.textContent + (after.nodeAt(next.pos)?.textContent ?? '')) continue;
    return [first.textContent.trim() ? next.pos : pos];
  }
  return [];
}

export function createEpisodeMarkersPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: episodeMarkersPluginKey,
    appendTransaction: (trs, oldState, newState) => {
      if (!trs.some((tr) => tr.docChanged && !tr.getMeta('y-sync$'))) return null;
      const extra = splitMarkerCopies(oldState.doc, newState.doc);
      if (!extra.length) return null;
      const tr = newState.tr;
      for (const pos of extra) tr.setNodeAttribute(pos, EPISODE_MARKER_ATTR, null);
      return tr;
    },
    state: {
      init: (_, state) => buildDecorations(state),
      apply: (tr, old, _oldState, newState) => (tr.docChanged ? buildDecorations(newState) : old),
    },
    props: {
      decorations: (state) => episodeMarkersPluginKey.getState(state),
      // A script has one paywall: moving its episode keeps it, copying it does not add another.
      transformPasted: (slice, view) => (listEpisodeMarkers(view.state.doc).some((m) => m.marker === 'paywall')
        ? new Slice(withoutPaywall(slice.content), slice.openStart, slice.openEnd)
        : slice),
    },
  });
}

export const EpisodeMarkers = Extension.create({
  name: 'episodeMarkers',

  addGlobalAttributes() {
    return [{
      types: [...BOOKMARKABLE_TYPES],
      attributes: {
        [EPISODE_MARKER_ATTR]: {
          default: null,
          keepOnSplit: false,
          parseHTML: (element: HTMLElement) => {
            const value = element.getAttribute('data-episode-marker');
            return value === 'hook' || value === 'paywall' ? value : null;
          },
          renderHTML: (attributes: Record<string, unknown>) =>
            attributes[EPISODE_MARKER_ATTR] ? { 'data-episode-marker': String(attributes[EPISODE_MARKER_ATTR]) } : {},
        },
      },
    }];
  },

  addProseMirrorPlugins() {
    return [createEpisodeMarkersPlugin()];
  },
});
