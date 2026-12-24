/** Puts a cut passage (utils/paragraphHistory) back into the script. */
import type { JSONContent } from '@tiptap/react';
import { Fragment, type Node as PmNode, type Schema } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import {
  SUGGEST_DELETE, SUGGEST_FORMAT, SUGGEST_INSERT, SUGGESTION_BLOCK_ATTRS,
} from '../editor/suggestions';
import { dropTakenSceneUids, sceneUidOf } from './beatScenes';
import { jsonBlockText, topLevelPos } from './nodeText';
import type { CutPassage } from './paragraphHistory';
import { cueName } from './scriptStatistics';
import { freshFrameIds, storyboardFramesIn } from './storyboard';

const SUGGESTION_MARKS = new Set([SUGGEST_INSERT, SUGGEST_DELETE, SUGGEST_FORMAT]);
const SPOKEN = new Set(['dialogue', 'parenthetical', 'lyrics']);

/** The cue that says who speaks right after block `index`, or null outside a speech. */
function cueAt(doc: PmNode, index: number): PmNode | null {
  let i = index;
  while (i >= 0 && SPOKEN.has(doc.child(i).type.name)) i--;
  return i >= 0 && doc.child(i).type.name === 'character' ? doc.child(i) : null;
}

/** The block without suggestions still pending on it then: they were settled when it was cut. */
function settled(node: JSONContent): JSONContent {
  const next: JSONContent = { ...node };
  if (node.marks) next.marks = node.marks.filter((m) => !SUGGESTION_MARKS.has(m.type));
  if (node.attrs) {
    next.attrs = { ...node.attrs };
    for (const attr of SUGGESTION_BLOCK_ATTRS) delete next.attrs[attr];
  }
  if (node.content) next.content = node.content.map(settled);
  return next;
}

/** The passage's blocks as `doc` can take them: no id, or scene number, it already uses. */
function blocksFor(doc: PmNode, schema: Schema, nodes: JSONContent[]): Fragment {
  const sceneIds = new Set<string>();
  const frameIds = new Set<string>();
  const numbers = new Set<string>();
  doc.forEach((node) => {
    for (const frame of storyboardFramesIn(node.attrs)) frameIds.add(frame.id);
    if (node.type.name !== 'sceneHeading') return;
    const uid = sceneUidOf(node.attrs);
    if (uid) sceneIds.add(uid);
    if (node.attrs.sceneNumber != null) numbers.add(String(node.attrs.sceneNumber));
  });
  const blocks = nodes.map((json) => {
    const node = schema.nodeFromJSON(settled(json));
    return node.type.name === 'sceneHeading' && numbers.has(String(node.attrs.sceneNumber))
      ? node.type.create({ ...node.attrs, sceneNumber: null, locked: false }, node.content, node.marks)
      : node;
  });
  return freshFrameIds(dropTakenSceneUids(Fragment.fromArray(blocks), sceneIds), frameIds);
}

/**
 * The passage inserted where it was, as one undoable step; null when the script
 * is no longer the one it was placed in. `opened` is that script.
 */
export function putBackTransaction(state: EditorState, passage: CutPassage, opened: PmNode): Transaction | null {
  const { doc } = state;
  const same = (index: number) => {
    const was = opened.maybeChild(index);
    const is = doc.maybeChild(index);
    return was ? !!is && is.type === was.type && is.textContent === was.textContent : !is;
  };
  if (!same(passage.after + 1) || (passage.after >= 0 && !same(passage.after))) return null;
  const nodes = passage.lines.map((line) => line.node);
  // A speech needs its cue again unless it returns to the same character's words.
  const here = cueAt(doc, passage.after);
  const speaker = here && cueName(here.textContent);
  if (passage.cue && cueName(jsonBlockText(passage.cue)) !== speaker) nodes.unshift(passage.cue);
  // Put into the middle of someone else's speech, it must not take over the rest of it.
  let last = nodes.length - 1;
  while (last >= 0 && SPOKEN.has(nodes[last].type ?? '')) last--;
  const next = doc.maybeChild(passage.after + 1);
  if (here && next && SPOKEN.has(next.type.name) && nodes[last]?.type === 'character'
    && cueName(jsonBlockText(nodes[last])) !== speaker) nodes.push(here.toJSON() as JSONContent);
  const at = topLevelPos(doc, passage.after + 1) ?? doc.content.size;
  return state.tr.insert(at, blocksFor(doc, state.schema, nodes));
}
