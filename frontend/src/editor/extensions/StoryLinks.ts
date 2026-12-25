/**
 * Underlines the names of characters, locations and Story Bible entries in
 * the script (utils/storyLinks) while View → Highlights → Story Links is on.
 *
 * Decorations only: nothing is written into the document and nothing prints.
 * An edit rescans the paragraphs it touched and moves the rest along, so a
 * key pressed costs the same in a long script as in a short one. Character
 * cues and scene headings are left without a line — every one of them is a
 * name — but answer the pointer like the rest (components/StoryLinks).
 */
import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { NO_STORY_NAMES, blockTextForNames, findStoryNames, type StoryNameIndex } from '../../utils/storyLinks';
import { getChangedRange } from './SpellCheck';

interface StoryLinksState {
  /** The names being underlined; NO_STORY_NAMES while the view is off. */
  names: StoryNameIndex;
  decorations: DecorationSet;
}

export const storyLinksPluginKey = new PluginKey<StoryLinksState>('storyLinks');

const UNMARKED = new Set(['character', 'sceneHeading', 'titlePage', 'castList']);
const OFF: StoryLinksState = { names: NO_STORY_NAMES, decorations: DecorationSet.empty };

function scanBlock(block: PMNode, pos: number, names: StoryNameIndex, out: Decoration[]): void {
  if (UNMARKED.has(block.type.name)) return;
  for (const m of findStoryNames(blockTextForNames(block), names)) {
    out.push(Decoration.inline(pos + 1 + m.from, pos + 1 + m.to, { class: 'story-link' }));
  }
}

function scanAll(doc: PMNode, names: StoryNameIndex): DecorationSet {
  const decos: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    scanBlock(node, pos, names, decos);
    return false;
  });
  return DecorationSet.create(doc, decos);
}

/** The set after an edit: moved along, with the blocks in `from`–`to` scanned again. */
function rescan(set: DecorationSet, doc: PMNode, from: number, to: number, names: StoryNameIndex): DecorationSet {
  const stale: Decoration[] = [];
  const fresh: Decoration[] = [];
  const size = doc.content.size;
  doc.nodesBetween(Math.max(0, Math.min(from, size)), Math.min(Math.max(from, to), size), (node, pos) => {
    if (!node.isTextblock) return true;
    stale.push(...set.find(pos + 1, pos + 1 + node.content.size));
    scanBlock(node, pos, names, fresh);
    return false;
  });
  const kept = stale.length ? set.remove(stale) : set;
  return fresh.length ? kept.add(doc, fresh) : kept;
}

export const StoryLinks = Extension.create({
  name: 'storyLinks',

  addProseMirrorPlugins() {
    return [
      new Plugin<StoryLinksState>({
        key: storyLinksPluginKey,
        state: {
          init: () => OFF,
          apply(tr, prev, _old, state: EditorState): StoryLinksState {
            const names = tr.getMeta(storyLinksPluginKey) as StoryNameIndex | undefined;
            if (names) return names.size ? { names, decorations: scanAll(state.doc, names) } : OFF;
            if (!tr.docChanged || !prev.names.size) return prev;
            const mapped = prev.decorations.map(tr.mapping, tr.doc);
            const changed = getChangedRange(tr);
            return {
              names: prev.names,
              decorations: changed ? rescan(mapped, tr.doc, changed.from, changed.to, prev.names) : mapped,
            };
          },
        },
        props: {
          decorations: (state) => storyLinksPluginKey.getState(state)?.decorations ?? DecorationSet.empty,
        },
      }),
    ];
  },
});
