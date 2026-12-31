/**
 * Finding a line or scene again after the script changed under an open dialog.
 *
 * A mapped position is not enough in a live session: Yjs replaces the whole
 * document for each change from someone else, so every position counts as
 * deleted (see editor/elementNumberTarget). The blocks before and after are
 * compared instead.
 */
import type { Node as PmNode } from '@tiptap/pm/model';
import { sceneUidOf } from './beatScenes';

const kindOf = (node: PmNode) => `${node.type.name}:${node.attrs.customTypeId ?? ''}`;
/** What tells a block from its neighbours, leaving out what a renumbering or a note changes. */
const signOf = (node: PmNode) => JSON.stringify([kindOf(node), node.textContent, node.attrs.branch ?? null]);

function indexOfUid(doc: PmNode, uid: string): number {
  for (let i = 0; i < doc.childCount; i++) if (sceneUidOf(doc.child(i).attrs) === uid) return i;
  return -1;
}

/** Where each top-level block of `before` is in `after`, by index; null for one that is gone. */
export function followBlocks(before: PmNode, after: PmNode): (index: number) => number | null {
  const most = Math.min(before.childCount, after.childCount);
  let start = 0;
  while (start < most && before.child(start).eq(after.child(start))) start++;
  let end = 0;
  while (end < most - start && before.child(before.childCount - 1 - end).eq(after.child(after.childCount - 1 - end))) end++;
  const oldEnd = before.childCount - end;
  const newEnd = after.childCount - end;

  /** The changed blocks that read the same as `sign`. */
  const alike = (doc: PmNode, to: number, sign: string) => {
    const out: number[] = [];
    for (let i = start; i < to; i++) if (signOf(doc.child(i)) === sign) out.push(i);
    return out;
  };

  return (index) => {
    if (index < start) return index;
    if (index >= oldEnd) return index - oldEnd + newEnd;
    const node = before.child(index);
    const uid = sceneUidOf(node.attrs);
    // An id belongs to the first scene that has it; a copy is found by its words.
    if (uid && indexOfUid(before, uid) === index) {
      const found = indexOfUid(after, uid);
      return found < 0 ? null : found;
    }
    const sign = signOf(node);
    const was = alike(before, oldEnd, sign);
    const is = alike(after, newEnd, sign);
    if (is.length === was.length) return is[was.indexOf(index)];
    // Its own words or link were changed: the same place, if nothing came or went around it.
    if (oldEnd !== newEnd) return null;
    const there = after.child(index);
    if (kindOf(there) !== kindOf(node)) return null;
    const same = oldEnd - start === 1 || there.textContent === node.textContent
      || (!!node.attrs.branch && JSON.stringify(there.attrs.branch) === JSON.stringify(node.attrs.branch));
    return same ? index : null;
  };
}

function indexAt(doc: PmNode, pos: number): number {
  return doc.resolve(pos).index(0);
}

function posAt(doc: PmNode, index: number): number {
  let pos = 0;
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize;
  return pos;
}

/** Keeps the positions of some top-level blocks up to date while a dialog is open. */
export class BlockTracker {
  /** Where each was last seen. One that is gone keeps its last place, so undoing the deletion finds it. */
  private seen: Map<number, { doc: PmNode; index: number }>;
  private doc: PmNode;

  constructor(doc: PmNode, positions: readonly number[]) {
    this.doc = doc;
    this.seen = new Map(positions.map((pos) => [pos, { doc, index: indexAt(doc, pos) }]));
  }

  /** The script changed. Called for every change, so that each is small enough to follow. */
  update(doc: PmNode): void {
    if (doc === this.doc) return;
    this.doc = doc;
    const from = new Map<PmNode, (index: number) => number | null>();
    for (const [pos, last] of this.seen) {
      let follow = from.get(last.doc);
      if (!follow) from.set(last.doc, follow = followBlocks(last.doc, doc));
      const index = follow(last.index);
      if (index !== null) this.seen.set(pos, { doc, index });
    }
  }

  /** Where the block that was at `pos` is now, or null when it is gone. */
  now(pos: number): number | null {
    const last = this.seen.get(pos);
    return last && last.doc === this.doc ? posAt(this.doc, last.index) : null;
  }
}
