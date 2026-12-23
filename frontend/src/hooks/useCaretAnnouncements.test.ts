/**
 * Where Am I must only speak: no editor keymap may act on its shortcut.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import TextAlign from '@tiptap/extension-text-align';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import { WHERE_AM_I_SHORTCUT } from './useCaretAnnouncements';
import { ELEMENT_SHORTCUT_TYPES } from '../utils/elementShortcuts';
import { formatShortcut } from '../utils/shortcuts';

type Ext = { name: string; config: { addKeyboardShortcuts?: (this: unknown) => Record<string, unknown> }; options?: unknown };

function keysOf(ext: Ext): string[] {
  const add = ext.config.addKeyboardShortcuts;
  if (!add) return [];
  const editor = new Proxy({}, { get: () => new Proxy(() => true, { get: () => () => true }) });
  return Object.keys(add.call({ editor, options: ext.options ?? {}, name: ext.name, type: null, parent: undefined }));
}

describe('Where Am I shortcut', () => {
  it('is not an editor shortcut', () => {
    const exts = [TextAlign.configure({ types: ['action'] }), Underline, ...(StarterKit.configure().config.addExtensions?.call({ options: {} } as never) ?? [])] as unknown as Ext[];
    const taken = [
      ...exts.flatMap(keysOf),
      ...ELEMENT_SHORTCUT_TYPES.map((_, i) => `Mod-${i + 1}`),
    ].map((k) => formatShortcut(k, false));
    expect(taken).toContain(formatShortcut('Mod-Shift-l', false));
    expect(taken).not.toContain(formatShortcut(WHERE_AM_I_SHORTCUT, false));
  });
});
