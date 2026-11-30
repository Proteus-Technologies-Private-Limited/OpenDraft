/**
 * Host services: things core does for plugins that a plugin could not do the
 * same way on every platform by itself.
 *
 * Plugins import this as `@core/plugins/host`. Build-time plugins resolve it
 * straight to this file (vite.plugins.ts); runtime plugins read it from the
 * global core publishes for it (runtimeHost.ts). It is part of the runtime
 * plugin API, so its exports only ever grow: renaming or removing one, or
 * changing what one returns, needs a new RUNTIME_PLUGIN_API_VERSION.
 *
 * - `pickFile` opens a file the way File → Import does: the native dialog on
 *   desktop, the document picker on phones and tablets, a file input on the
 *   web, with the bytes read over the fast path on desktop. A plugin that
 *   made its own `<input type="file">` would get none of that.
 * - `insertFountain` puts Fountain text into the script the way
 *   Edit → Paste as Fountain does, as one ordinary transaction, so undo,
 *   revision marks, suggestions and collaboration all treat it like typing.
 */
import type { Editor } from '@tiptap/core';
import { openFileBytes } from '../utils/fileOps';
import { insertFountainText } from '../utils/pasteFountain';
import { pluginRegistry } from './registry';

export interface HostFileFilter {
  /** Shown in the desktop file dialog, e.g. "Images". */
  name: string;
  /** Extensions, e.g. ['png', 'jpg']. A leading '.' or '*.' and spaces are
   *  dropped and case is ignored, so '*.PNG' works too. */
  extensions: string[];
}

export interface HostPickedFile {
  /** The file's name, without its folder. */
  name: string;
  bytes: ArrayBuffer;
}

/**
 * Ask the writer for one file and read its bytes.
 *
 * Resolves to null when the writer cancels. Filters narrow the desktop and web
 * pickers; phone and tablet pickers ignore them (they filter by type, and
 * would hide files they do not recognise), so check the file you get back.
 * Rejects, with the reason, when the file cannot be read.
 */
export async function pickFile(filters?: HostFileFilter[]): Promise<HostPickedFile | null> {
  const cleaned = filters
    ?.map((f) => ({
      name: f.name,
      extensions: f.extensions.map((e) => e.trim().replace(/^\*?\./, '').toLowerCase()).filter(Boolean),
    }))
    .filter((f) => f.extensions.length > 0);
  const opened = await openFileBytes(cleaned && cleaned.length > 0 ? cleaned : undefined);
  if (!opened) return null;
  return { name: opened.name, bytes: opened.content };
}

/**
 * Parse `text` as Fountain and insert it at the cursor of `editor` (by
 * default the script open now).
 *
 * Scene headings, cues, dialogue and transitions arrive as those elements; a
 * single line of plain prose goes in as text at the caret, inside the element
 * the caret is in. Prefix a paragraph with `!` to force it to be Action.
 *
 * Returns false, changing nothing, when there is no open script, it is
 * read-only, `text` holds nothing to insert, or the editor will not take it
 * where the selection is.
 */
export function insertFountain(text: string, editor: Editor | null = pluginRegistry.getEditor()): boolean {
  if (!editor || editor.isDestroyed || !editor.isEditable) return false;
  return insertFountainText(editor, text) === 'inserted';
}
