export type PanelSide = 'left' | 'right';

/** How narrow and wide a side dock's panels can be dragged. */
export const PANEL_WIDTH = {
  left: { min: 160, max: 500, initial: 240 },
  right: { min: 200, max: 600, initial: 300 },
} as const;

const clampWidth = (side: PanelSide, width: number) =>
  Math.max(PANEL_WIDTH[side].min, Math.min(PANEL_WIDTH[side].max, width));

/** Physical arrow movement of a sidebar's inner edge, mirrored for RTL chrome. */
export function panelResize(width: number, key: string, side: PanelSide, rtl = false): number | null {
  if (key === 'Home') return PANEL_WIDTH[side].min;
  if (key === 'End') return PANEL_WIDTH[side].max;
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null;
  return panelDrag(width, key === 'ArrowRight' ? 10 : -10, side, rtl);
}

/** The width of each panel once the dock's inner edge has been dragged by
 * `dx` pixels. Panels side by side (`columns`) all have the same width, so
 * each takes its share and the edge stays under the pointer. */
export function panelDrag(width: number, dx: number, side: PanelSide, rtl = false, columns = 1): number {
  const direction = (side === 'left' ? 1 : -1) * (rtl ? -1 : 1);
  return clampWidth(side, width + (dx * direction) / columns);
}

/** How many panels of `width` sit side by side in `space`. An add-on strip
 * that shows only its tabs is narrower than a panel and is not counted. */
export function panelColumns(space: number, width: number): number {
  return Math.max(1, Math.floor(space / width + 0.01));
}

// ── The sizes the writer left, on this device ──

export interface PanelSizes {
  left: number;
  right: number;
  /** Height of the bottom dock, as the writer set it: a shorter window draws
   * less of it (clampBottomHeight) without changing what is kept. */
  bottom: number;
}

const SIZES_KEY = 'opendraft:panelSizes';
export const MIN_BOTTOM_HEIGHT = 120;
const INITIAL_BOTTOM_HEIGHT = 260;

export function clampBottomHeight(height: number, windowHeight: number): number {
  return Math.max(MIN_BOTTOM_HEIGHT, Math.min(Math.round(windowHeight * 0.7), height));
}

export function readPanelSizes(): PanelSizes {
  let saved: Partial<Record<keyof PanelSizes, unknown>> = {};
  try {
    saved = JSON.parse(localStorage.getItem(SIZES_KEY) ?? '{}') ?? {};
  } catch { /* Unreadable or unavailable: the sizes start as they first were. */ }
  const size = (value: unknown, initial: number) => (typeof value === 'number' && Number.isFinite(value) ? value : initial);
  return {
    left: clampWidth('left', size(saved.left, PANEL_WIDTH.left.initial)),
    right: clampWidth('right', size(saved.right, PANEL_WIDTH.right.initial)),
    bottom: Math.max(MIN_BOTTOM_HEIGHT, size(saved.bottom, INITIAL_BOTTOM_HEIGHT)),
  };
}

export function writePanelSizes(sizes: PanelSizes): void {
  try {
    localStorage.setItem(SIZES_KEY, JSON.stringify(sizes));
  } catch { /* Sizes are a convenience; storage may be unavailable. */ }
}
