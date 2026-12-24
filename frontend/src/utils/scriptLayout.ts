/** Where the script's blocks sit on screen, for anything drawn over or beside the page. */

/** An element's top relative to `container`, in layout pixels (zoom transforms ignored). */
export function offsetWithin(el: HTMLElement, container: HTMLElement): number {
  let top = 0;
  let node: HTMLElement | null = el;
  while (node && node !== container) {
    top += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return top;
}

/**
 * The editor's top-level elements, one per top-level node of the document.
 *
 * Track-change deletion widgets become DOM siblings of real document nodes,
 * which would shift every index after them, so they are left out. Normal
 * editing has no such widgets.
 */
export function topLevelElements(root: Element): HTMLElement[] {
  const all = Array.from(root.children) as HTMLElement[];
  return root.querySelector(':scope > .track-change-deleted, :scope > .track-change-deleted-block')
    ? all.filter((el) => !el.classList.contains('track-change-deleted') && !el.classList.contains('track-change-deleted-block'))
    : all;
}
