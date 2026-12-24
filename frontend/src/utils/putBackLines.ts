/** Puts a cut passage (utils/paragraphHistory) back into the script. */
import type { JSONContent } from '@tiptap/react';
import { Fragment, type Node as PmNode, type Schema } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import {
  SUGGEST_DELETE, SUGGEST_FORMAT, SUGGEST_INSERT, SUGGESTION_BLOCK_ATTRS,
} from '../editor/suggestions';
import { dropTakenSceneUids, sceneUidOf } from './beatScenes';
import { topLevelPos } from './nodeText';
import type { CutPassage } from './paragraphHistory';
import { freshFrameIds, storyboardFramesIn } from './storyboard';

const SUGGESTION_MARKS = new Set([SUGGEST_INSERT, SUGGEST_DELETE, SUGGEST_FORMAT]);
const IN_SPEECH = new Set(['character', 'dialogue', 'parenthetical', 'lyrics']);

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
  const before = doc.maybeChild(passage.after);
  const nodes = passage.lines.map((line) => line.node);
  // A speech needs its cue again when the place it returns to has none.
  if (passage.cue && !(before && IN_SPEECH.has(before.type.name))) nodes.unshift(passage.cue);
  const at = topLevelPos(doc, passage.after + 1) ?? doc.content.size;
  return state.tr.insert(at, blocksFor(doc, state.schema, nodes));
}
