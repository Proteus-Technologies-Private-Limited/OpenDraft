/**
 * The elements with a shortcut of their own: Mod-1 through Mod-8 by default,
 * remappable in Settings (utils/keyboardShortcuts).
 *
 * One list, shared by the editor's keymap, the toolbar's element dropdown and
 * the element menu, so the shortcut and the name printed beside it cannot drift
 * apart. The order is the order the shortcuts have always had.
 */

/** Elements set by Mod-1 … Mod-8 by default, in that order. */
export const ELEMENT_SHORTCUT_TYPES = [
  'sceneHeading', 'action', 'character', 'dialogue',
  'parenthetical', 'transition', 'general', 'shot',
] as const;

export type ElementShortcutType = typeof ELEMENT_SHORTCUT_TYPES[number];
