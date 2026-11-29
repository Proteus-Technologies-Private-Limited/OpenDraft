/**
 * One paragraph's history through the script's checkpoints (Version History).
 *
 * A paragraph has no identity of its own that survives a checkpoint, so it is
 * followed the way the version comparison follows it: each checkpoint is
 * aligned with the next newer one (computeScriptDiff), starting from the script
 * as it is now, and the paragraph the alignment pairs with it — unchanged,
 * edited or moved — is its text at that checkpoint. Step by step, so a line
 * rewritten several times is still followed. Going back, the history ends at
 * the first checkpoint the paragraph was not yet in.
 */
import type { JSONContent } from '@tiptap/react';
import { computeScriptDiff } from './scriptDiff';
import { jsonBlockText } from './nodeText';

export interface Checkpoint {
  hash: string;
  short_hash: string;
  message: string;
  date: string;
  /** The script at that checkpoint; null when it was not part of it. */
  doc: JSONContent | null;
}

export interface ParagraphRevision {
  checkpoint: Omit<Checkpoint, 'doc'>;
  /** The paragraph as it was, to restore. */
  node: JSONContent;
  text: string;
  /** How many older checkpoints held the same text after this one. */
  alsoIn: number;
}

export interface ParagraphHistory {
  /** Each different text the paragraph had, newest first, not counting today's. */
  revisions: ParagraphRevision[];
  /** The newest checkpoint the paragraph was not in yet, if any was read. */
  addedAfter: Omit<Checkpoint, 'doc'> | null;
}

const textOf = (node: JSONContent) => jsonBlockText(node).trim();

/**
 * Where the paragraph at `index` of `newer` sat in the older draft, or -1 when
 * it was not there. A line rewritten until it shares few words reads to the
 * comparison as one deleted and one added; between the same unchanged
 * neighbours, as many of each and of the same elements are the same lines
 * rewritten, in order.
 */
export function paragraphIndexIn(older: JSONContent, newer: JSONContent, index: number): number {
  const { blocks } = computeScriptDiff(older, newer);
  const target = blocks.find((b) => b.newIndex === index);
  if (!target) return -1;
  if (target.type !== 'added') return target.oldIndex;
  const kept = blocks.filter((b) => b.newIndex >= 0 && b.oldIndex >= 0);
  const before = kept.filter((b) => b.newIndex < index).sort((x, y) => y.newIndex - x.newIndex)[0];
  const after = kept.filter((b) => b.newIndex > index).sort((x, y) => x.newIndex - y.newIndex)[0];
  const [oldFrom, oldTo] = [before?.oldIndex ?? -1, after?.oldIndex ?? Infinity];
  const [newFrom, newTo] = [before?.newIndex ?? -1, after?.newIndex ?? Infinity];
  const deleted = blocks.filter((b) => b.type === 'deleted' && b.oldIndex > oldFrom && b.oldIndex < oldTo)
    .sort((x, y) => x.oldIndex - y.oldIndex);
  const added = blocks.filter((b) => b.type === 'added' && b.newIndex > newFrom && b.newIndex < newTo)
    .sort((x, y) => x.newIndex - y.newIndex);
  if (deleted.length !== added.length || deleted.some((b, i) => b.elementType !== added[i].elementType)) return -1;
  return deleted[added.indexOf(target)].oldIndex;
}

/** The paragraph at `index` of `current` as it was in `older`, or null. */
export function paragraphAt(older: JSONContent, current: JSONContent, index: number): JSONContent | null {
  const at = paragraphIndexIn(older, current, index);
  return at < 0 ? null : older.content?.[at] ?? null;
}

/**
 * The paragraph's earlier texts, from checkpoints given newest first. A run of
 * checkpoints holding the same text is one revision.
 */
export function paragraphHistory(current: JSONContent, index: number, checkpoints: Checkpoint[]): ParagraphHistory {
  const now = current.content?.[index];
  const revisions: ParagraphRevision[] = [];
  if (!now) return { revisions, addedAfter: null };
  let newest = textOf(now);
  let newer = current;
  let at = index;
  for (const { doc, ...checkpoint } of checkpoints) {
    at = doc ? paragraphIndexIn(doc, newer, at) : -1;
    const node = doc && at >= 0 ? doc.content?.[at] : undefined;
    if (!doc || !node) return { revisions, addedAfter: checkpoint };
    newer = doc;
    const text = textOf(node);
    if (text === newest) {
      const last = revisions[revisions.length - 1];
      if (last) last.alsoIn += 1;
      continue;
    }
    revisions.push({ checkpoint, node, text, alsoIn: 0 });
    newest = text;
  }
  return { revisions, addedAfter: null };
}
