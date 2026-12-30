/**
 * Scroll `list` just far enough to show `row`, and not at all when it already
 * shows. Moves the list alone: `scrollIntoView` would also scroll whatever the
 * list sits in, such as a panel still sliding in from the edge of a phone.
 *
 * `header` is a bar inside the list that sticks to its top while the writer
 * scrolls up. It covers rows only while stuck, but any scroll up brings it back.
 */
export function revealInList(list: HTMLElement, row: HTMLElement, header?: HTMLElement | null): void {
  const box = list.getBoundingClientRect();
  const at = row.getBoundingClientRect();
  const above = at.top - box.top;
  const headerHeight = header?.offsetHeight ?? 0;
  const covered = header ? Math.max(0, header.getBoundingClientRect().bottom - box.top) : 0;
  if (above < covered) {
    list.scrollTop += above - headerHeight;
  } else if (at.bottom > box.bottom) {
    // A row taller than the list shows from its top.
    list.scrollTop += Math.min(at.bottom - box.bottom, above);
  }
}
