/**
 * Scrolling two drafts together.
 *
 * Two drafts of a script are different lengths, so the same scroll position
 * shows different scenes. The lines both have are matched points instead: a
 * place between two of them in one draft is the same way between them in the
 * other, which keeps a scene level with itself however much was cut above it.
 */
import type { DiffBlock } from './scriptDiff';

/** Indexes of one line in the left and the right draft. */
export type LinePair = [number, number];

/** The lines both drafts have, in reading order. A moved line is left out: it
 *  is in a different place in each, and following it would jump. */
export function matchedLines(blocks: DiffBlock[]): LinePair[] {
  const pairs: LinePair[] = [];
  let left = -1;
  let right = -1;
  for (const block of blocks) {
    if (block.type !== 'unchanged' && block.type !== 'modified') continue;
    if (block.oldIndex <= left || block.newIndex <= right) continue;
    left = block.oldIndex;
    right = block.newIndex;
    pairs.push([left, right]);
  }
  return pairs;
}

/** One draft's column: where its lines start, and where the last one ends. */
export interface Column {
  topOf: (index: number) => number;
  end: number;
}

/** The height in `to` that matches height `y` in `from`. `side` is the place of
 *  `from` in the pairs: 0 for the left draft, 1 for the right. */
export function matchingHeight(pairs: LinePair[], side: 0 | 1, y: number, from: Column, to: Column): number {
  const other = side === 0 ? 1 : 0;
  // The last matched line at or above y.
  let lo = 0;
  let hi = pairs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (from.topOf(pairs[mid][side]) <= y) lo = mid + 1;
    else hi = mid;
  }
  const above = pairs[lo - 1];
  const below = pairs[lo];
  const fromStart = above ? from.topOf(above[side]) : 0;
  const toStart = above ? to.topOf(above[other]) : 0;
  const fromEnd = below ? from.topOf(below[side]) : from.end;
  const toEnd = below ? to.topOf(below[other]) : to.end;
  if (fromEnd <= fromStart) return toStart;
  const share = Math.min(1, Math.max(0, (y - fromStart) / (fromEnd - fromStart)));
  return toStart + share * (toEnd - toStart);
}
