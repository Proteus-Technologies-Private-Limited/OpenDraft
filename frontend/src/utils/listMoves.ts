/**
 * Moving an item in an ordered list without dragging it (WCAG 2.1.1, 2.5.7):
 * the arithmetic shared by every board and list that can also be dragged.
 *
 * Alt with an arrow moves the focused item one place; Alt+Home and Alt+End
 * send it to the start or the end. Left and Right swap in a right-to-left
 * interface, so "earlier" is always toward where reading starts.
 */

export type MoveStep = 'earlier' | 'later' | 'first' | 'last';

type KeyLike = Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey'>;

/** The move a key press asks for, or null when it is not a move key. */
export function moveStepForKey(e: KeyLike, rtl = false): MoveStep | null {
  if (!e.altKey || e.ctrlKey || e.metaKey) return null;
  switch (e.key) {
    case 'ArrowUp': return 'earlier';
    case 'ArrowDown': return 'later';
    case 'ArrowLeft': return rtl ? 'later' : 'earlier';
    case 'ArrowRight': return rtl ? 'earlier' : 'later';
    case 'Home': return 'first';
    case 'End': return 'last';
    default: return null;
  }
}

/** Where an item at `index` of `length` goes for a step; `index` when it cannot move. */
export function targetIndex(step: MoveStep, index: number, length: number): number {
  if (length <= 0 || index < 0 || index >= length) return index;
  switch (step) {
    case 'earlier': return Math.max(0, index - 1);
    case 'later': return Math.min(length - 1, index + 1);
    case 'first': return 0;
    case 'last': return length - 1;
  }
}

/** A copy of `list` with the item at `from` moved to `to`. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length || from === to) return next;
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Whether the interface reads right to left. */
export function interfaceIsRtl(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
}
