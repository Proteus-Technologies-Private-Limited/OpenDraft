import { useLayoutEffect, useRef } from 'react';

/** Room kept between a menu and the edge of the screen. */
const EDGE_GAP = 8;

/**
 * Where a dropdown should open: below its button (the default), or above it
 * when it would run past the bottom of the screen and fits above. When it
 * fits neither way, it stays below and the caller scrolls it into view.
 */
export function menuPlacement(
  menuTop: number,
  menuHeight: number,
  anchorTop: number,
  viewportHeight: number,
  safeTop = 0,
): 'down' | 'up' {
  if (menuTop + menuHeight <= viewportHeight - EDGE_GAP) return 'down';
  if (anchorTop - menuHeight >= safeTop + EDGE_GAP) return 'up';
  return 'down';
}

/**
 * Keeps an item's ⋮ menu on screen: it opens upward when the item is near the
 * bottom (the last script on a phone), and is otherwise scrolled into view.
 * Put the returned ref on the menu, which must be positioned against its item;
 * `data-drop="up"` on it then selects the upward CSS. The menu is placed again
 * whenever `trigger` changes: pass whether it is open, or anything that
 * changes its height (a group opening inside it).
 */
export function useMenuInView<T extends HTMLElement>(trigger: unknown) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const menu = ref.current;
    const anchor = menu?.offsetParent as HTMLElement | null;
    if (!menu || !anchor) return;
    try {
      delete menu.dataset.drop;
      const m = menu.getBoundingClientRect();
      const a = anchor.getBoundingClientRect();
      const viewport = window.visualViewport?.height ?? window.innerHeight;
      // Opening upward stops at the app's menu bar rather than covering it.
      const bar = document.querySelector('.menu-bar')?.getBoundingClientRect();
      const safeTop = bar && bar.bottom < a.top ? bar.bottom : 0;
      if (menuPlacement(m.top, m.height, a.top, viewport, safeTop) === 'up') {
        menu.dataset.drop = 'up';
      } else if (m.bottom > viewport - EDGE_GAP) {
        menu.scrollIntoView({ block: 'nearest' });
      }
    } catch (err) {
      console.error('[menu] could not place the menu on screen:', err);
    }
  }, [trigger]);
  return ref;
}
