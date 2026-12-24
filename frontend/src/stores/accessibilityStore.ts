/**
 * Accessibility preferences that belong to this device rather than to a
 * script: contrast, interface text spacing, spoken caret announcements and
 * single-key shortcuts. Kept in localStorage, like the appearance.
 *
 * <html> carries the visual ones, and `applyAccessibility` is their only
 * writer:
 *  - `data-contrast="more"` switches the colour tokens in screenplay.css to the
 *    high-contrast set. "Follow the system" sets it while the operating system
 *    asks for more contrast (`prefers-contrast: more`).
 *  - `data-text-spacing="on"` applies WCAG 1.4.12 spacing to the interface.
 *    The script page keeps its format's spacing, which is what prints.
 *  - `data-large-icons="on"` draws the toolbar's buttons and icons larger.
 *  - `data-reading-font` draws the script page in a reading face (Atkinson
 *    Hyperlegible Mono or OpenDyslexic Mono) on screen only; exports keep the
 *    script's own font.
 *  - `--od-caret-color` colours the text cursor on the script page; unset, it
 *    is the text's own colour.
 */
import { create } from 'zustand';

export type ContrastPreference = 'system' | 'more' | 'standard';

/** The face the script page is drawn in on this screen: the script's own, or a reading font. */
export type ReadingFont = 'script' | 'atkinson' | 'opendyslexic';
export const READING_FONTS: readonly ReadingFont[] = ['script', 'atkinson', 'opendyslexic'];

export interface AccessibilityPrefs {
  contrast: ContrastPreference;
  textSpacing: boolean;
  largeToolbarIcons: boolean;
  /** Say the element, scene and page when the caret moves to a new one. */
  announceNavigation: boolean;
  /**
   * Keys with no modifier act as commands where a view offers them (Space to
   * play the Table Read, + and − in the teleprompter). Off leaves those keys
   * alone; every command still has a button. WCAG 2.1.4.
   */
  singleKeyShortcuts: boolean;
  readingFont: ReadingFont;
  /**
   * Write script, sides and report PDFs as tagged PDFs for screen readers
   * (utils/pdfTags). Off leaves those files exactly as they were.
   */
  tagPdfs: boolean;
  /** The text cursor's colour as #rrggbb; empty follows the text colour. */
  caretColor: string;
}

export const ACCESSIBILITY_STORAGE_KEY = 'opendraft:accessibility';

export const DEFAULT_ACCESSIBILITY: AccessibilityPrefs = {
  // Standard until the writer chooses otherwise: an update never changes the
  // theme for someone whose system asks for more contrast.
  contrast: 'standard',
  textSpacing: false,
  largeToolbarIcons: false,
  announceNavigation: true,
  singleKeyShortcuts: true,
  readingFont: 'script',
  tagPdfs: false,
  caretColor: '',
};

const CONTRASTS: readonly ContrastPreference[] = ['system', 'more', 'standard'];

/** Stored prefs, falling back field by field so one bad value cannot wipe the rest. */
export function parseAccessibility(raw: string | null): AccessibilityPrefs {
  const prefs = { ...DEFAULT_ACCESSIBILITY };
  if (!raw) return prefs;
  let parsed: Record<string, unknown>;
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object') return prefs;
    parsed = value as Record<string, unknown>;
  } catch {
    return prefs;
  }
  if (CONTRASTS.includes(parsed.contrast as ContrastPreference)) prefs.contrast = parsed.contrast as ContrastPreference;
  if (READING_FONTS.includes(parsed.readingFont as ReadingFont)) prefs.readingFont = parsed.readingFont as ReadingFont;
  for (const key of ['textSpacing', 'largeToolbarIcons', 'announceNavigation', 'singleKeyShortcuts', 'tagPdfs'] as const) {
    if (typeof parsed[key] === 'boolean') prefs[key] = parsed[key] as boolean;
  }
  if (typeof parsed.caretColor === 'string' && /^#[0-9a-f]{6}$/i.test(parsed.caretColor)) prefs.caretColor = parsed.caretColor;
  return prefs;
}

function readPrefs(): AccessibilityPrefs {
  try {
    return parseAccessibility(localStorage.getItem(ACCESSIBILITY_STORAGE_KEY));
  } catch (err) {
    console.warn('[accessibility] could not read the saved preferences', err);
    return { ...DEFAULT_ACCESSIBILITY };
  }
}

function systemWantsMoreContrast(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-contrast: more)').matches;
  } catch {
    return false;
  }
}

/** Whether the high-contrast colours apply for a preference. */
export function contrastIsMore(pref: ContrastPreference, systemMore = systemWantsMoreContrast()): boolean {
  return pref === 'more' || (pref === 'system' && systemMore);
}

/** Put the visual preferences on <html>. */
export function applyAccessibility(
  prefs: AccessibilityPrefs,
  root: Pick<HTMLElement, 'setAttribute'> & { style: Pick<CSSStyleDeclaration, 'setProperty' | 'removeProperty'> } = document.documentElement,
  systemMore = systemWantsMoreContrast(),
): void {
  root.setAttribute('data-contrast', contrastIsMore(prefs.contrast, systemMore) ? 'more' : 'standard');
  root.setAttribute('data-text-spacing', prefs.textSpacing ? 'on' : 'off');
  root.setAttribute('data-large-icons', prefs.largeToolbarIcons ? 'on' : 'off');
  root.setAttribute('data-reading-font', prefs.readingFont);
  if (prefs.caretColor) root.style.setProperty('--od-caret-color', prefs.caretColor);
  else root.style.removeProperty('--od-caret-color');
}

interface AccessibilityState extends AccessibilityPrefs {
  setPrefs: (patch: Partial<AccessibilityPrefs>) => void;
}

export const useAccessibilityStore = create<AccessibilityState>((set, get) => ({
  ...readPrefs(),
  setPrefs: (patch) => {
    set(patch);
    const { setPrefs: _omit, ...prefs } = get();
    void _omit;
    try {
      localStorage.setItem(ACCESSIBILITY_STORAGE_KEY, JSON.stringify(prefs));
    } catch (err) {
      console.warn('[accessibility] could not save the preferences', err);
    }
    applyAccessibility(prefs);
  },
}));

/** Whether exported script, sides and report PDFs are tagged for screen readers. */
export function tagPdfsOn(): boolean {
  return useAccessibilityStore.getState().tagPdfs;
}

/** Whether a bare key (no Ctrl, Command or Alt) may act as a command now. */
export function singleKeyShortcutsOn(): boolean {
  return useAccessibilityStore.getState().singleKeyShortcuts;
}

/**
 * Apply the saved preferences before first render, and follow the system's
 * contrast setting while "Follow the system" is chosen.
 */
export function initAccessibility(): void {
  applyAccessibility(useAccessibilityStore.getState());
  try {
    window.matchMedia?.('(prefers-contrast: more)').addEventListener?.('change', () => {
      applyAccessibility(useAccessibilityStore.getState());
    });
  } catch (err) {
    console.warn('[accessibility] cannot follow the system contrast setting', err);
  }
}
