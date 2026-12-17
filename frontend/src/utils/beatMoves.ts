/**
 * Moving a beat on the Beat Board without dragging it (components/MoveMenu):
 * one place up or down its column, to the top or bottom, or to the end of
 * another column. Positions are renumbered 0…n-1 in every column touched, as
 * a drag leaves them.
 */
import type { BeatInfo } from '../stores/editorStore';
import { moveItem, targetIndex, type MoveStep } from './listMoves';

type Beat = Pick<BeatInfo, 'id' | 'columnId' | 'position'>;

function columnOf<T extends Beat>(beats: readonly T[], columnId: string): T[] {
  return beats.filter((b) => b.columnId === columnId).sort((a, b) => a.position - b.position);
}

function renumber<T extends Beat>(beats: readonly T[], ordered: readonly T[], columnId: string): T[] {
  const at = new Map(ordered.map((b, i) => [b.id, i]));
  return beats.map((b) => {
    const p = at.get(b.id);
    return p === undefined ? b : { ...b, columnId, position: p };
  });
}

/** Where the beat sits in its column: [index, column length], or null if it is not on the board. */
export function beatPlace(beats: readonly Beat[], id: string): [number, number] | null {
  const beat = beats.find((b) => b.id === id);
  if (!beat) return null;
  const column = columnOf(beats, beat.columnId);
  return [column.findIndex((b) => b.id === id), column.length];
}

/** The board with the beat moved within its column, or null when it cannot move that way. */
export function moveBeatInColumn<T extends Beat>(beats: readonly T[], id: string, step: MoveStep): T[] | null {
  const beat = beats.find((b) => b.id === id);
  if (!beat) return null;
  const column = columnOf(beats, beat.columnId);
  const from = column.findIndex((b) => b.id === id);
  const to = targetIndex(step, from, column.length);
  if (to === from) return null;
  return renumber(beats, moveItem(column, from, to), beat.columnId);
}

/** The board with the beat moved to the end of another column, or null when it is already there. */
export function moveBeatToColumn<T extends Beat>(beats: readonly T[], id: string, columnId: string): T[] | null {
  const beat = beats.find((b) => b.id === id);
  if (!beat || beat.columnId === columnId) return null;
  const source = columnOf(beats, beat.columnId).filter((b) => b.id !== id);
  const target = [...columnOf(beats, columnId), beat];
  return renumber(renumber(beats, source, beat.columnId), target, columnId);
}
