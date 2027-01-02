/** The gap kept from the words and from the window's edges. */
const EDGE = 8;

/** The nearest place beside or under `words` for a box that would cover them, or the same place when none is free. */
export function placeClearOf(words: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>, box: { left: number; top: number; width: number; height: number },
  view: { width: number; height: number }): { left: number; top: number } {
  const covers = box.left < words.right && box.left + box.width > words.left && box.top < words.bottom && box.top + box.height > words.top;
  if (covers) {
    if (words.right + EDGE * 2 + box.width <= view.width) return { left: words.right + EDGE, top: box.top };
    if (words.left - EDGE * 2 - box.width >= 0) return { left: words.left - EDGE - box.width, top: box.top };
    if (words.bottom + EDGE * 2 + box.height <= view.height) return { left: box.left, top: words.bottom + EDGE };
  }
  return { left: box.left, top: box.top };
}
