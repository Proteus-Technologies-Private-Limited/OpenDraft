import type { Transaction } from '@tiptap/pm/state';
import { StepMap, type Mappable } from '@tiptap/pm/transform';
import { isRemoteChange, isWholeDocReplace } from '../../../editor/revisionMarks';

/** Another script, or a rewritten one, took this one's place, so nothing said for it belongs there. */
export function replacesScript(tr: Transaction): boolean {
  return tr.docChanged && !isRemoteChange(tr) && isWholeDocReplace(tr);
}

/** How places in the script moved. A co-writer's edit replaces the whole document, so only what differs counts. */
export function moves(tr: Transaction): Mappable {
  if (!isRemoteChange(tr)) return tr.mapping;
  const start = tr.before.content.findDiffStart(tr.doc.content);
  const end = tr.before.content.findDiffEnd(tr.doc.content);
  if (start === null || !end) return StepMap.empty;
  // In a run of equal letters both searches can claim the same ones.
  const overlap = Math.max(0, start - Math.min(end.a, end.b));
  return new StepMap([start, end.a + overlap - start, end.b + overlap - start]);
}
