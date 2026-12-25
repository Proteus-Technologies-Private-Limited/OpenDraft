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
 * - `recordTableRead` records the script in its Table Read voices, with
 *   Table Read's own casting, delivery notes and pauses, and streams the
 *   samples to the plugin, which encodes them however it likes.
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

/** A line as recorded, with where it falls in its part's audio, in seconds. */
export interface HostRecordedLine {
  kind: string;
  /** What the script says, for a page; the cue is apart. */
  text: string;
  /** The speaker's name for dialogue, as the script writes it. */
  cue: string | null;
  begin: number;
  end: number;
}

/** One stretch of the recording: the whole read, or one scene. */
export interface HostRecordedPart {
  /** Scene number of the part's first line; -1 before the first scene heading. */
  sceneIndex: number;
  /** The scene heading's text, or '' before the first scene. */
  title: string;
  /** Seconds. */
  duration: number;
  lines: HostRecordedLine[];
}

export interface HostRecording {
  /** Samples per second of everything given to the sink. */
  sampleRate: number;
  parts: HostRecordedPart[];
  /** BCP 47 tag of the language the read lines are written in, if it is clear. */
  language: string | null;
  direction: 'ltr' | 'rtl';
  /** Lines left out because the voice would not read them as written. */
  skipped: number;
}

export interface HostRecordOptions {
  /** 'read': one part for everything. 'scenes': a new part at each scene. */
  split: 'read' | 'scenes';
  /** Gets mono float samples at `sampleRate`, one part after another, a line at a time. */
  sink: {
    startPart(sceneIndex: number, sampleRate: number): void | Promise<void>;
    samples(chunk: Float32Array, signal: AbortSignal): void | Promise<void>;
    endPart(): void | Promise<void>;
  };
  signal: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  /** Called with the text of each line left out because the voice would not read it as written. */
  onSkip?: (text: string) => void;
  editor?: Editor | null;
}

/** Thrown by {@link recordTableRead} when the script has nothing Table Read would read. */
export class NothingToRecordError extends Error {
  constructor() {
    super('Nothing to read.');
    this.name = 'NothingToRecordError';
  }
}

/**
 * Record the script as Table Read would read it aloud. Only AI voices can be
 * recorded (Kokoro on this device, or a provider the writer set up): with the
 * platform's own voices this throws an error named 'CannotRecordError' before
 * anything is read. Every line is a request to that engine, so a cloud
 * provider may count it toward the writer's usage. A line the voice will not
 * read as written is left out (`skipped`) and the recording goes on; three such
 * lines in a row end it with an error named `LineNotReadError`.
 *
 * Each line is recorded with its voice and its delivery: the note on how to
 * say it, and its parenthetical for engines that act on one. What playback adds
 * on top, its speed and volume settings, is not in the recording.
 */
export async function recordTableRead(opts: HostRecordOptions): Promise<HostRecording> {
  const editor = opts.editor ?? pluginRegistry.getEditor();
  if (!editor || editor.isDestroyed) throw new NothingToRecordError();
  const [{ readVoicing }, { recordRead, RECORDING_RATE }, { sceneHeadingTitles }, { scriptLanguage }, { textDirection }] = await Promise.all([
    import('../services/tts/player'),
    import('../services/tts/readAudio'),
    import('../services/tts/script'),
    import('../utils/pdfDocumentInfo'),
    import('../utils/bookModel'),
  ]);
  // One snapshot: the lines and the scene titles come from the same document,
  // whatever a collaborator changes while the recording runs.
  const doc = editor.state.doc;
  const titles = sceneHeadingTitles(doc);
  const voicing = await readVoicing(doc);
  if (!voicing.lines.length) throw new NothingToRecordError();
  let skipped = 0;
  const parts = await recordRead(voicing, {
    split: opts.split, sink: opts.sink, signal: opts.signal, onProgress: opts.onProgress,
    onSkip: (line) => { skipped++; opts.onSkip?.(line.text); },
  });
  const sample = voicing.lines.map((l) => l.text).join('\n').slice(0, 20000);
  return {
    sampleRate: RECORDING_RATE,
    parts: parts.map((part) => ({
      sceneIndex: part.sceneIndex,
      title: part.sceneIndex < 0 ? '' : titles[part.sceneIndex] ?? '',
      duration: part.duration,
      lines: part.lines.map(({ line, begin, end }) => ({ kind: line.kind, text: line.text, cue: line.cue, begin, end })),
    })),
    language: scriptLanguage(sample),
    direction: textDirection(sample),
    skipped,
  };
}
