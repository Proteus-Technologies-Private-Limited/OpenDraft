import { describe, expect, it } from 'vitest';
import { beatPlace, moveBeatInColumn, moveBeatToColumn } from './beatMoves';

const board = [
  { id: 'a', columnId: 'c1', position: 0 },
  { id: 'b', columnId: 'c1', position: 1 },
  { id: 'c', columnId: 'c1', position: 2 },
  { id: 'd', columnId: 'c2', position: 0 },
];
const order = (beats: typeof board, col: string) =>
  beats.filter((b) => b.columnId === col).sort((x, y) => x.position - y.position).map((b) => b.id);

describe('beat moves', () => {
  it('moves a beat within its column and renumbers it', () => {
    const next = moveBeatInColumn(board, 'c', 'first')!;
    expect(order(next, 'c1')).toEqual(['c', 'a', 'b']);
    expect(next.filter((b) => b.columnId === 'c1').map((b) => b.position).sort()).toEqual([0, 1, 2]);
  });

  it('refuses a move past the end', () => {
    expect(moveBeatInColumn(board, 'a', 'earlier')).toBeNull();
    expect(moveBeatInColumn(board, 'x', 'later')).toBeNull();
  });

  it('moves a beat to the end of another column, closing the gap it left', () => {
    const next = moveBeatToColumn(board, 'a', 'c2')!;
    expect(order(next, 'c1')).toEqual(['b', 'c']);
    expect(order(next, 'c2')).toEqual(['d', 'a']);
    expect(beatPlace(next, 'b')).toEqual([0, 2]);
    expect(moveBeatToColumn(board, 'd', 'c2')).toBeNull();
  });
});
