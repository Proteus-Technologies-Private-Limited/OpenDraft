/**
 * Draws a speech beside its character name on screen (utils/speechBeside).
 *
 * The first speech element after a name is lifted by the name's height and
 * given at least the name's height, so the pair takes exactly the lines
 * pagination counts for it. The lift is a decoration, not a stylesheet rule,
 * because it depends on how many lines each name wraps to. Where the speech's
 * column starts is the stylesheet's job (`generateSpeechBesideCss`).
 *
 * Decorations only: the document is untouched, so collaboration, undo and
 * every export see an ordinary Character → Dialogue script.
 */
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import type { PageLayout } from '../stores/editorStore';
import { fontScaleOf } from '../utils/fontScale';
import { besidePlacements, getPageMetrics, type TemplateHints } from './pagination';

export const speechBesidePluginKey = new PluginKey<DecorationSet>('speechBeside');

/** Class on a speech element drawn beside its name. */
export const SPEECH_BESIDE_CLASS = 'sp-beside';

/** The decorations for one document — exported for tests. */
export function speechBesideDecorations(doc: PmNode, layout: PageLayout, hints: TemplateHints): DecorationSet {
  if (!hints.besideSpeech || hints.besideSpeech.size === 0) return DecorationSet.empty;
  const { lineHeightPx } = getPageMetrics(layout);
  const decorations = besidePlacements(doc, hints, fontScaleOf(layout)).map((b) => {
    const px = Math.round(b.nameLines * lineHeightPx * 100) / 100;
    return Decoration.node(b.offset, b.offset + b.nodeSize, {
      class: SPEECH_BESIDE_CLASS,
      style: `margin-top: -${px}px; min-height: ${px}px`,
    });
  });
  return decorations.length ? DecorationSet.create(doc, decorations) : DecorationSet.empty;
}

export function createSpeechBesidePlugin(
  getLayout: () => PageLayout,
  getHints: () => TemplateHints,
): Plugin<DecorationSet> {
  const compute = (doc: PmNode): DecorationSet => {
    try {
      return speechBesideDecorations(doc, getLayout(), getHints());
    } catch (err) {
      // A layout aid: if it fails the script still shows, one element per line.
      console.warn('[speechBeside] could not place speeches beside names', err);
      return DecorationSet.empty;
    }
  };
  return new Plugin<DecorationSet>({
    key: speechBesidePluginKey,
    state: {
      init: (_config, state) => compute(state.doc),
      apply(tr, old, _oldState, newState) {
        // A template or page-layout change reaches here as `forceRepaginate`,
        // the same nudge pagination recomputes on.
        if (tr.docChanged || tr.getMeta('forceRepaginate')) return compute(newState.doc);
        return old;
      },
    },
    props: {
      decorations: (state) => speechBesidePluginKey.getState(state) ?? DecorationSet.empty,
    },
  });
}
