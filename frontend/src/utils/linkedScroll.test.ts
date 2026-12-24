import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import { computeScriptDiff } from './scriptDiff';
import { matchedLines, matchingHeight, type Column } from './linkedScroll';

const doc = (...lines: string[]): JSONContent => ({
  type: 'doc', content: lines.map((text) => ({ type: 'action', content: [{ type: 'text', text }] })),
});
/** Lines 10 high. */
const column = (lines: number): Column => ({ topOf: (i) => i * 10, end: lines * 10 });

describe('linked scrolling', () => {
  const left = doc('Alpha', 'Cut one', 'Cut two', 'Bravo', 'Charlie');
  const right = doc('Alpha', 'Bravo', 'Added', 'Charlie');
  const pairs = matchedLines(computeScriptDiff(left, right).blocks);

  it('matches the lines both drafts have', () => {
    expect(pairs).toEqual([[0, 0], [3, 1], [4, 3]]);
  });

  it('keeps a shared line level however much was cut or added above it', () => {
    expect(matchingHeight(pairs, 0, 30, column(5), column(4))).toBe(10);
    expect(matchingHeight(pairs, 1, 10, column(4), column(5))).toBe(30);
    expect(matchingHeight(pairs, 0, 45, column(5), column(4))).toBe(35);
  });

  it('moves through a cut in proportion, and stops at the ends', () => {
    expect(matchingHeight(pairs, 0, 15, column(5), column(4))).toBe(5);
    expect(matchingHeight(pairs, 0, 999, column(5), column(4))).toBe(40);
  });

  it('goes by proportion when the drafts share nothing', () => {
    expect(matchingHeight([], 0, 50, column(10), column(20))).toBe(100);
  });

  it('does not follow a line that moved', () => {
    const moved = matchedLines(computeScriptDiff(
      doc('One line here', 'Two', 'Three', 'Four'), doc('Two', 'Three', 'Four', 'One line here'),
    ).blocks);
    expect(moved).toEqual([[1, 0], [2, 1], [3, 2]]);
  });
});
