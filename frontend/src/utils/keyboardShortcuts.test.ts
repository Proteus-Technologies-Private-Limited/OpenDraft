import { describe, it, expect } from 'vitest';
import { ELEMENT_SHORTCUT_TYPES } from './elementShortcuts';
import {
  SHORTCUT_COMMANDS, commandClashes, commandForSpec, elementShortcutSpec, heldShortcuts, normalizeShortcutOverrides,
  parseShortcutsFile, resolvedShortcuts, serializeShortcuts, shortcutForCommand, suggestedSwap,
} from './keyboardShortcuts';
import { formatShortcut, parseShortcut, shortcutFromEvent } from './shortcuts';

const key = (code: string, mods: { meta?: boolean; ctrl?: boolean; alt?: boolean; shift?: boolean } = {}) => ({
  code, metaKey: !!mods.meta, ctrlKey: !!mods.ctrl, altKey: !!mods.alt, shiftKey: !!mods.shift,
});

describe('keyboardShortcuts', () => {
  it('maps the eight elements to Mod-1 … Mod-8 by default', () => {
    expect(ELEMENT_SHORTCUT_TYPES.map((id) => elementShortcutSpec(id))).toEqual(
      ['Mod-1', 'Mod-2', 'Mod-3', 'Mod-4', 'Mod-5', 'Mod-6', 'Mod-7', 'Mod-8']);
    expect(elementShortcutSpec('lyrics')).toBeNull();
    expect(elementShortcutSpec('notAnElement')).toBeNull();
  });

  it('every default parses, and no two commands share one', () => {
    const defaults = SHORTCUT_COMMANDS.map((c) => c.defaultSpec).filter(Boolean);
    defaults.forEach((spec) => expect(parseShortcut(spec), spec).not.toBeNull());
    expect(commandClashes(resolvedShortcuts({})).size).toBe(0);
  });

  it('Show Story Element takes no key until it is given one', () => {
    const ctrlK = shortcutFromEvent(key('KeyK', { ctrl: true }), false);
    const ids = ['story-element', 'save'] as const;
    // A macro or a command the writer moved to Ctrl+K keeps it.
    expect(commandForSpec(ctrlK, ids, {})).toBeNull();
    expect(commandForSpec(ctrlK, ids, normalizeShortcutOverrides({ save: 'Mod-k' }))).toBe('save');
    expect(commandClashes(resolvedShortcuts({ save: 'Mod-k' }), [{ spec: 'Mod-k', label: 'My macro' }]).has('story-element')).toBe(false);
    const given = normalizeShortcutOverrides({ 'story-element': 'Mod-k' });
    expect(commandForSpec(ctrlK, ids, given)).toBe('story-element');
    // Clearing or resetting it leaves nothing stored.
    expect(normalizeShortcutOverrides({ 'story-element': '' })).toEqual({});
  });

  it('the Command Palette gives its default keys up to a command moved there', () => {
    const ctrlK = shortcutFromEvent(key('KeyK', { ctrl: true }), false);
    const ids = ['save', 'command-palette'] as const;
    expect(commandForSpec(ctrlK, ids, {})).toBe('command-palette');
    expect(commandForSpec(ctrlK, ids, normalizeShortcutOverrides({ save: 'Mod-k' }))).toBe('save');
    // Its default is not held against an add-on's key; one the writer chose is.
    expect(heldShortcuts({})).not.toContain('Mod-k');
    expect(heldShortcuts({ 'command-palette': 'Mod-j' })).toContain('Mod-j');
    expect(heldShortcuts({})).toContain('Mod-s');
  });

  it('reads the Minus key out of Mod--', () => {
    expect(parseShortcut('Mod--')).toMatchObject({ mod: true, key: '-' });
    expect(formatShortcut('Mod--', false)).toBe('Ctrl+-');
    expect(shortcutFromEvent(key('Minus', { ctrl: true }), false)).toBe('Mod--');
  });

  it('keeps only real overrides, and treats an empty one as off', () => {
    const o = normalizeShortcutOverrides({ save: 'Mod-Shift-K', print: '', 'zoom-in': 'Mod-=', bogus: 'Mod-j', find: 'k' });
    expect(o).toEqual({ save: 'Mod-Shift-k', print: '' });
    expect(shortcutForCommand('save', o)).toBe('Mod-Shift-k');
    expect(shortcutForCommand('print', o)).toBe('');
    expect(shortcutForCommand('find', o)).toBe('Mod-f');
    expect(elementShortcutSpec('action', normalizeShortcutOverrides({ 'element-action': '' }))).toBeNull();
  });

  it('runs the command a key event is bound to', () => {
    const o = normalizeShortcutOverrides({ 'element-action': 'Alt-a' });
    const ids = ['element-action', 'element-character'] as const;
    expect(commandForSpec(shortcutFromEvent(key('KeyA', { alt: true }), false), ids, o)).toBe('element-action');
    expect(commandForSpec(shortcutFromEvent(key('Digit2', { ctrl: true }), false), ids, o)).toBeNull();
    expect(commandForSpec(shortcutFromEvent(key('Digit3', { meta: true }), true), ids, o)).toBe('element-character');
  });

  it('flags a remap that collides with another command, a fixed shortcut, or a macro', () => {
    const bindings = resolvedShortcuts(normalizeShortcutOverrides({ print: 'Mod-s', find: 'Mod-b', 'go-to-page': 'Alt-m' }));
    const clashes = commandClashes(bindings, [{ spec: 'Alt-m', label: 'My macro' }]);
    expect(clashes.get('print')).toEqual({ kind: 'command', id: 'save' });
    expect(clashes.get('save')).toEqual({ kind: 'command', id: 'print' });
    expect(clashes.get('find')).toEqual({ kind: 'reserved', labelKey: 'menu:format.bold' });
    expect(clashes.get('go-to-page')).toEqual({ kind: 'other', label: 'My macro' });
  });
});

describe('shortcut files', () => {
  it('round-trips the changes, and only the changes', () => {
    const overrides = { save: 'Mod-Alt-s', 'zoom-in': '' } as const;
    const text = serializeShortcuts({ ...overrides, print: 'Mod-p' });
    expect(JSON.parse(text).shortcuts).toEqual({ save: 'Mod-Alt-s', 'zoom-in': '' });
    expect(parseShortcutsFile(text)).toEqual({ save: 'Mod-Alt-s', 'zoom-in': '' });
  });

  it('drops unknown commands and unreadable keys from a file', () => {
    const text = JSON.stringify({ format: 'opendraft-shortcuts', version: 1, shortcuts: { save: 'Mod-Alt-s', nope: 'Mod-k', print: 'banana' } });
    expect(parseShortcutsFile(text)).toEqual({ save: 'Mod-Alt-s' });
  });

  it('refuses what is not a shortcuts file', () => {
    expect(() => parseShortcutsFile('not json')).toThrow();
    expect(() => parseShortcutsFile(JSON.stringify({ format: 'opendraft-macros', macros: [] }))).toThrow();
    expect(() => parseShortcutsFile(JSON.stringify({ format: 'opendraft-shortcuts' }))).toThrow();
  });
});

describe('suggestedSwap', () => {
  it('gives the other command the keys this one had', () => {
    // Save takes Print's keys; Print should get Save's old ones.
    const bindings = resolvedShortcuts({ save: 'Mod-p' });
    expect(suggestedSwap('save', 'Mod-s', bindings)).toEqual({ id: 'print', spec: 'Mod-s' });
  });

  it('turns the other one off when this one had no keys', () => {
    const bindings = resolvedShortcuts({ save: 'Mod-p' });
    expect(suggestedSwap('save', '', bindings)).toEqual({ id: 'print', spec: '' });
  });

  it('does not move the clash onto a third command or a fixed shortcut', () => {
    const bindings = resolvedShortcuts({ save: 'Mod-p' });
    expect(suggestedSwap('save', 'Mod-f', bindings)).toEqual({ id: 'print', spec: '' });
    expect(suggestedSwap('save', 'Mod-z', bindings)).toEqual({ id: 'print', spec: '' });
  });

  it('is null when there is no clash with a command', () => {
    expect(suggestedSwap('save', 'Mod-s', resolvedShortcuts({ save: 'Mod-Alt-s' }))).toBeNull();
    expect(suggestedSwap('save', 'Mod-s', resolvedShortcuts({ save: '' }))).toBeNull();
  });
});
