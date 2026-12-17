/**
 * The app's keyboard shortcuts that a writer can remap (Settings → Writing →
 * Keyboard Shortcuts), what they are by default, and which ones clash.
 *
 * Only commands OpenDraft runs itself are here. Undo, the clipboard, Select All
 * and bold/italic/underline belong to the editor and the system; they stay
 * fixed, and are listed as RESERVED so a new binding that would shadow them is
 * flagged rather than silently losing to them.
 */

import { ELEMENT_SHORTCUT_TYPES, type ElementShortcutType } from './elementShortcuts';
import { formatSpec, parseShortcut } from './shortcuts';

export type ShortcutGroup = 'file' | 'edit' | 'format' | 'view';

export type ShortcutCommandId =
  | 'new-script' | 'save' | 'save-as' | 'print'
  | 'find' | 'go-to-page' | 'add-note' | 'paste-fountain'
  | 'dual-dialogue' | `element-${ElementShortcutType}`
  | 'focus-mode' | 'zoom-in' | 'zoom-out';

export interface ShortcutCommand {
  id: ShortcutCommandId;
  group: ShortcutGroup;
  defaultSpec: string;
  /** i18n key of the command's name; element commands are named by elementLabel. */
  labelKey?: string;
  element?: ElementShortcutType;
}

export const SHORTCUT_COMMANDS: ShortcutCommand[] = [
  { id: 'new-script', group: 'file', defaultSpec: 'Mod-n', labelKey: 'menu:file.newScript' },
  { id: 'save', group: 'file', defaultSpec: 'Mod-s', labelKey: 'menu:file.saveScript' },
  { id: 'save-as', group: 'file', defaultSpec: 'Mod-Shift-s', labelKey: 'menu:file.saveScriptAs' },
  { id: 'print', group: 'file', defaultSpec: 'Mod-p', labelKey: 'menu:file.print' },
  { id: 'find', group: 'edit', defaultSpec: 'Mod-f', labelKey: 'menu:edit.findReplace' },
  { id: 'go-to-page', group: 'edit', defaultSpec: 'Mod-g', labelKey: 'menu:edit.goToPage' },
  { id: 'add-note', group: 'edit', defaultSpec: 'Mod-Shift-n', labelKey: 'editor:contextMenu.addScriptNote' },
  { id: 'paste-fountain', group: 'edit', defaultSpec: 'Mod-Shift-v', labelKey: 'menu:edit.pasteAsFountain' },
  { id: 'dual-dialogue', group: 'format', defaultSpec: 'Mod-d', labelKey: 'menu:format.dualDialogue' },
  ...ELEMENT_SHORTCUT_TYPES.map((element, i): ShortcutCommand => ({
    id: `element-${element}`, group: 'format', defaultSpec: `Mod-${i + 1}`, element,
  })),
  { id: 'focus-mode', group: 'view', defaultSpec: 'Mod-Shift-f', labelKey: 'menu:view.enterFocusMode' },
  { id: 'zoom-in', group: 'view', defaultSpec: 'Mod-=', labelKey: 'menu:view.zoomIn' },
  { id: 'zoom-out', group: 'view', defaultSpec: 'Mod--', labelKey: 'menu:view.zoomOut' },
];

/** Fixed shortcuts a remapped one must not take, with the i18n key of their name. */
export const RESERVED_SHORTCUTS: { spec: string; labelKey: string }[] = [
  { spec: 'Mod-z', labelKey: 'menu:edit.undo' },
  { spec: 'Mod-Shift-z', labelKey: 'menu:edit.redo' },
  { spec: 'Mod-y', labelKey: 'menu:edit.redo' },
  { spec: 'Mod-x', labelKey: 'menu:edit.cut' },
  { spec: 'Mod-c', labelKey: 'menu:edit.copy' },
  { spec: 'Mod-v', labelKey: 'menu:edit.paste' },
  { spec: 'Mod-a', labelKey: 'menu:edit.selectAll' },
  { spec: 'Mod-b', labelKey: 'menu:format.bold' },
  { spec: 'Mod-i', labelKey: 'menu:format.italic' },
  { spec: 'Mod-u', labelKey: 'menu:format.underline' },
];

const COMMAND_IDS = new Set<string>(SHORTCUT_COMMANDS.map((c) => c.id));

/** Canonical form, so `Mod-Shift-S` and `Shift-Mod-s` compare equal; '' when not a shortcut. */
export function canonicalSpec(spec: string): string {
  const parts = parseShortcut(spec);
  return parts ? formatSpec({ ...parts, key: parts.key.length === 1 ? parts.key.toLowerCase() : parts.key }) : '';
}

/**
 * Overrides keep only known commands and values that differ from the default.
 * '' is a real override: the writer turned that shortcut off.
 */
export function normalizeShortcutOverrides(raw: unknown): Partial<Record<ShortcutCommandId, string>> {
  const out: Partial<Record<ShortcutCommandId, string>> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!COMMAND_IDS.has(id) || typeof value !== 'string') continue;
    const spec = value ? canonicalSpec(value) : '';
    if (value && !spec) continue;
    const command = SHORTCUT_COMMANDS.find((c) => c.id === id)!;
    if (spec === canonicalSpec(command.defaultSpec)) continue;
    out[id as ShortcutCommandId] = spec;
  }
  return out;
}

/** The spec bound to a command, '' when the writer turned it off. */
export function shortcutForCommand(
  id: ShortcutCommandId,
  overrides: Partial<Record<ShortcutCommandId, string>>,
): string {
  const own = overrides[id];
  if (own !== undefined) return own;
  return canonicalSpec(SHORTCUT_COMMANDS.find((c) => c.id === id)?.defaultSpec ?? '');
}

/** Every command's current spec. */
export function resolvedShortcuts(
  overrides: Partial<Record<ShortcutCommandId, string>>,
): Record<ShortcutCommandId, string> {
  const out = {} as Record<ShortcutCommandId, string>;
  for (const c of SHORTCUT_COMMANDS) out[c.id] = shortcutForCommand(c.id, overrides);
  return out;
}

export type ShortcutClash =
  | { kind: 'command'; id: ShortcutCommandId }
  | { kind: 'reserved'; labelKey: string }
  | { kind: 'other'; label: string };

/**
 * For each command whose shortcut something else also uses, the first thing it
 * clashes with. `others` are bindings kept elsewhere (the element menu, macros).
 */
export function commandClashes(
  bindings: Record<ShortcutCommandId, string>,
  others: { spec: string; label: string }[] = [],
): Map<ShortcutCommandId, ShortcutClash> {
  const out = new Map<ShortcutCommandId, ShortcutClash>();
  for (const c of SHORTCUT_COMMANDS) {
    const spec = bindings[c.id];
    if (!spec) continue;
    const reserved = RESERVED_SHORTCUTS.find((r) => r.spec === spec);
    if (reserved) { out.set(c.id, { kind: 'reserved', labelKey: reserved.labelKey }); continue; }
    const twin = SHORTCUT_COMMANDS.find((o) => o.id !== c.id && bindings[o.id] === spec);
    if (twin) { out.set(c.id, { kind: 'command', id: twin.id }); continue; }
    const other = others.find((o) => o.spec && canonicalSpec(o.spec) === spec);
    if (other) out.set(c.id, { kind: 'other', label: other.label });
  }
  return out;
}

/** The commands in `ids` that the event fires, first match wins. */
export function commandForSpec<T extends ShortcutCommandId>(
  spec: string | null,
  ids: readonly T[],
  overrides: Partial<Record<ShortcutCommandId, string>>,
): T | null {
  if (!spec) return null;
  return ids.find((id) => shortcutForCommand(id, overrides) === spec) ?? null;
}

/** The spec that sets an element, or null when it has none (or the writer turned it off). */
export function elementShortcutSpec(
  id: string,
  overrides: Partial<Record<ShortcutCommandId, string>> = {},
): string | null {
  if (!(ELEMENT_SHORTCUT_TYPES as readonly string[]).includes(id)) return null;
  return shortcutForCommand(`element-${id as ElementShortcutType}`, overrides) || null;
}
