/**
 * Where a list that opens at the cursor goes: under the line if it fits there,
 * over it if not, and always on the part of the window that shows. That part
 * starts under the clock and ends at the on-screen keyboard, which `--vv-height`
 * follows (see main.tsx).
 */
import { readSafeAreaInsets } from './safeAreaInsets';

const EDGE = 8;
/** From the top of the list under a line to the line's own top. */
const LINE = 20;

export interface Viewport { width: number; height: number; /** The clock or a notch. */ top?: number }

/** The window less the status bar and the on-screen keyboard. */
export function visibleViewport(): Viewport {
  const shown = parseFloat(document.documentElement.style.getPropertyValue('--vv-height'));
  return { width: window.innerWidth, top: readSafeAreaInsets().top, height: Number.isFinite(shown) ? Math.min(window.innerHeight, shown) : window.innerHeight };
}

export function placeAtCaret(
  position: { top: number; left: number }, size: { width: number; height: number }, view: Viewport,
): { top: number; left: number; maxHeight: number } {
  const first = (view.top ?? 0) + EDGE;
  const below = view.height - EDGE - position.top;
  const above = position.top - LINE - first;
  const under = size.height <= below || below >= above;
  // Three rows at least, over the line if it must be, on however short a screen.
  const maxHeight = Math.min(Math.max(120, under ? below : above), view.height - EDGE - first);
  const height = Math.min(size.height, maxHeight);
  const top = under ? position.top : position.top - LINE - height;
  return {
    top: Math.max(first, Math.min(top, view.height - EDGE - height)),
    left: Math.max(EDGE, Math.min(position.left, view.width - EDGE - size.width)),
    maxHeight,
  };
}
