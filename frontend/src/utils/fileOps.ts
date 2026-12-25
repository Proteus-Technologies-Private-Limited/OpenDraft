/**
 * Cross-platform file operations.
 *
 * On desktop Tauri: uses native OS dialogs (via @tauri-apps/plugin-dialog)
 * and custom Tauri commands for reading/writing outside the fs scope.
 *
 * On iOS Tauri: uses the native share sheet for export (save dialog doesn't
 * work reliably on iOS), and browser-style file input for import.
 *
 * On Android Tauri: uses the native share intent for export, and
 * browser-style file input for import.
 *
 * On web / mobile browser: falls back to standard browser APIs
 * (anchor download for save, <input type="file"> for open).
 */
import {
  guardedExternalSave, externalScreenplay, ExternalSaveCancelled,
  recordOwnWrite, ownWriteTime, forgetOwnWrite,
} from '../services/externalSave';
import { isTauri, getOS } from '../services/platform';
import { t } from '../i18n';
import { withTimeout, FILE_TIMEOUT_MS, timedOutMessage } from './withTimeout';
import { fileFormat, withFileDiagnostics, type FileOperationContext } from '../services/fileDiagnostics';
import { recordExport } from '../services/storeReview';

export interface FileFilter {
  name: string;
  extensions: string[];
}

/** True when running inside Tauri on iOS. */
function isIOSTauri(): boolean {
  return isTauri() && getOS() === 'ios';
}

/** True when running inside Tauri on Android. */
function isAndroidTauri(): boolean {
  return isTauri() && getOS() === 'android';
}

/** True when running on a mobile Tauri platform (iOS or Android). */
function isMobileTauri(): boolean {
  return isIOSTauri() || isAndroidTauri();
}

/**
 * The bytes the `read_binary_file` command returned, as an ArrayBuffer.
 *
 * The command answers with a raw IPC response, which arrives as an
 * ArrayBuffer. Older builds of the command (and some test doubles) answer with
 * a JSON array of numbers, so both are accepted.
 */
export function binaryCommandBytes(data: unknown, command = 'read_binary_file'): ArrayBuffer {
  if (data instanceof ArrayBuffer) return data;
  if (ArrayBuffer.isView(data)) {
    const view = data as ArrayBufferView;
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice().buffer;
  }
  if (Array.isArray(data)) return new Uint8Array(data as number[]).buffer;
  // Only a broken build of the command gets here; callers show their own
  // message for a failed read.
  throw new Error(`${command} returned ${data === null ? 'null' : typeof data}, not bytes`);
}

/**
 * Read `read_content_uri_bytes`'s reply: a big-endian u16 name length, the
 * display name in UTF-8, then the file (frame_content_uri_bytes in lib.rs).
 * The older `{ bytes: number[], filename }` JSON shape is still accepted.
 */
export function contentUriReply(data: unknown): { name: string; bytes: ArrayBuffer } {
  if (data && typeof data === 'object' && !ArrayBuffer.isView(data) && !(data instanceof ArrayBuffer) && !Array.isArray(data)) {
    const old = data as { bytes?: unknown; filename?: unknown };
    if (Array.isArray(old.bytes) && typeof old.filename === 'string') {
      return { name: old.filename, bytes: new Uint8Array(old.bytes as number[]).buffer };
    }
  }
  const framed = binaryCommandBytes(data, 'read_content_uri_bytes');
  if (framed.byteLength < 2) throw new Error('read_content_uri_bytes returned a reply too short to hold a file name');
  const nameLength = new DataView(framed).getUint16(0);
  if (framed.byteLength < 2 + nameLength) {
    throw new Error('read_content_uri_bytes returned a file name longer than its reply');
  }
  const name = new TextDecoder('utf-8').decode(new Uint8Array(framed, 2, nameLength));
  return { name, bytes: framed.slice(2 + nameLength) };
}

/** Android: read a content:// document's display name and bytes. */
export async function readContentUriBytes(uri: string): Promise<{ name: string; bytes: ArrayBuffer }> {
  const { invoke } = await import('@tauri-apps/api/core');
  return contentUriReply(await invoke<unknown>('read_content_uri_bytes', { uri }));
}

/** Read a file's bytes through the desktop/mobile `read_binary_file` command. */
export async function readBinaryPath(path: string): Promise<ArrayBuffer> {
  const { invoke } = await import('@tauri-apps/api/core');
  return binaryCommandBytes(await invoke<unknown>('read_binary_file', { path }));
}

// ── Save ────────────────────────────────────────────────────────────────────

/**
 * Save data to a file.
 * Desktop Tauri → native "Save As" dialog.
 * iOS Tauri → share sheet (write to temp + present share).
 * Android Tauri → share intent (write to cache + present chooser).
 * Web → browser download to Downloads folder.
 * Returns true if saved, false if user cancelled.
 */
export async function saveFile(
  data: Uint8Array | string,
  defaultFilename: string,
  filters?: FileFilter[],
  options: {
    preserveOriginal?: string;
    /**
     * False for a save that is not a finished piece of work — getting a
     * backed-up original back, say — so it never counts toward asking for a
     * store rating.
     */
    countsAsExport?: boolean;
  } = {},
): Promise<boolean> {
  const context: FileOperationContext = {
    operation: 'export', format: fileFormat(defaultFilename),
    stage: isMobileTauri() ? 'share' : isTauri() ? 'dialog' : 'download',
  };
  const saved = await withFileDiagnostics(context, () => {
    if (isIOSTauri()) return saveFileIOS(data, defaultFilename, context);
    if (isAndroidTauri()) return saveFileAndroid(data, defaultFilename, context);
    if (isTauri()) return saveFileTauri(data, defaultFilename, filters, options, context);
    return saveFileBrowser(data, defaultFilename);
  });
  // A finished export is when a writer is most likely glad of the app, so it is
  // what counts toward asking for a store rating (phone apps only; it does
  // nothing elsewhere). It must never turn a good export into a failure.
  if (saved && options.countsAsExport !== false) {
    try {
      recordExport();
    } catch (err) {
      console.warn('[storeReview] could not record the export:', err);
    }
  }
  return saved;
}

async function saveFileTauri(
  data: Uint8Array | string,
  defaultFilename: string,
  filters: FileFilter[] | undefined,
  options: { preserveOriginal?: string },
  context: FileOperationContext,
): Promise<boolean> {
  const { save } = await import('@tauri-apps/plugin-dialog');
  const { invoke } = await import('@tauri-apps/api/core');

  const path = await save({ defaultPath: defaultFilename, filters });
  if (!path) return false;
  if (options.preserveOriginal) {
    context.stage = 'validation';
    context.command = 'same_file_path';
    if (await invoke<boolean>('same_file_path', { first: options.preserveOriginal, second: path })) {
      throw new Error(t('messages:file.chooseDifferent'));
    }
  }

  // The save dialog has already asked whether to replace an existing file, so
  // there is no second question here. Another application's file is still
  // backed up beside it before it is replaced (the commands' default).
  forgetOwnWrite(path);
  context.stage = 'native-write';
  context.format = fileFormat(path);
  if (typeof data === 'string') {
    context.command = 'save_text_to_path';
    await invoke('save_text_to_path', { path, contents: data });
  } else {
    context.command = 'save_binary_to_path';
    await invoke('save_binary_to_path', { path, contents: Array.from(data) });
  }
  return true;
}

/**
 * iOS Tauri: write to temp + present native share sheet.
 * The iOS save dialog doesn't work reliably — the share sheet lets the user
 * save to Files, AirDrop, or share via any installed app.
 */
async function saveFileIOS(
  data: Uint8Array | string,
  defaultFilename: string,
  context: FileOperationContext,
): Promise<boolean> {
  const { invoke } = await import('@tauri-apps/api/core');
  if (typeof data === 'string') {
    context.command = 'ios_save_and_share';
    await invoke('ios_save_and_share', { filename: defaultFilename, contents: data });
  } else {
    context.command = 'ios_save_and_share_binary';
    await invoke('ios_save_and_share_binary', {
      filename: defaultFilename,
      contents: Array.from(data),
    });
  }
  return true;
}

/**
 * Android Tauri: write to cache + present native share intent.
 * The Tauri save dialog doesn't work reliably on Android — the share chooser
 * lets the user save to Files, Drive, or share via any installed app.
 */
async function saveFileAndroid(
  data: Uint8Array | string,
  defaultFilename: string,
  context: FileOperationContext,
): Promise<boolean> {
  const { invoke } = await import('@tauri-apps/api/core');
  if (typeof data === 'string') {
    context.command = 'android_save_and_share';
    await invoke('android_save_and_share', { filename: defaultFilename, contents: data });
  } else {
    context.command = 'android_save_and_share_binary';
    await invoke('android_save_and_share_binary', {
      filename: defaultFilename,
      contents: Array.from(data),
    });
  }
  return true;
}

function saveFileBrowser(
  data: Uint8Array | string,
  defaultFilename: string,
): boolean {
  const blob =
    typeof data === 'string'
      ? new Blob([data], { type: 'text/plain' })
      : new Blob([data] as BlobPart[]);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultFilename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Delay revoke so the browser has time to start the download
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

// ── Open (text) ─────────────────────────────────────────────────────────────

/**
 * Open a text file.
 * Desktop Tauri → native "Open" dialog.
 * Mobile Tauri (iOS/Android) → browser-style file input (no filters).
 * Web → <input type="file"> picker.
 * Returns { name, content } or null if user cancelled.
 */
export async function openTextFile(
  filters?: FileFilter[],
): Promise<{ name: string; content: string } | null> {
  // Android Tauri: use native file picker via JNI (ACTION_OPEN_DOCUMENT).
  // The WebView's <input type="file"> doesn't work reliably on Android.
  if (isAndroidTauri()) {
    return openTextFileAndroid();
  }
  // iOS Tauri: use browser-style file input — the Tauri dialog plugin's
  // open() doesn't reliably present the document picker on iOS, but
  // the WebView's <input type="file"> works and gives us a readable copy.
  // Don't pass filters — mobile document pickers only understand MIME types
  // and would hide .fdx/.fountain files.
  if (isIOSTauri()) {
    return openTextFileBrowser();
  }
  if (isTauri()) {
    return openTextFileTauri(filters);
  }
  return openTextFileBrowser(filters);
}

async function openTextFileTauri(
  filters?: FileFilter[],
): Promise<{ name: string; content: string } | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const { invoke } = await import('@tauri-apps/api/core');

  const selected = await open({ multiple: false, filters });
  if (!selected) return null;

  const path = selected as string;
  const content: string = await invoke('read_text_file', { path });
  const name = path.split(/[/\\]/).pop() || 'file';
  return { name, content };
}

function openTextFileBrowser(
  filters?: FileFilter[],
): Promise<{ name: string; content: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (filters) {
      input.accept = filters
        .flatMap((f) => f.extensions.map((e) => `.${e}`))
        .join(',');
    }
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      const reader = new FileReader();
      reader.onload = () =>
        resolve({ name: file.name, content: reader.result as string });
      reader.onerror = () => resolve(null);
      reader.readAsText(file);
    };
    input.click();
  });
}

/**
 * Android Tauri: launch native document picker via JNI, then read the
 * selected file through ContentResolver.  The picker result is delivered
 * asynchronously via MainActivity.onActivityResult(), so we poll for it.
 */
async function openTextFileAndroid(): Promise<{ name: string; content: string; uri: string } | null> {
  const { invoke } = await import('@tauri-apps/api/core');

  // Launch the native file picker
  await invoke('android_pick_file');

  // Wait for the result — the picker runs as a separate Activity
  const uri = await waitForAndroidPickResult(invoke);
  if (!uri) return null;

  // Read the file via ContentResolver
  const result = await invoke<{ content: string; filename: string }>('read_content_uri', { uri });
  // The URI is returned as well as the text: with a persisted grant it is the
  // handle open-in-place saves back through.
  return { name: result.filename, content: result.content, uri };
}

/**
 * Poll for the file picker result.  MainActivity.onActivityResult() stores
 * the chosen URI in a companion-object field; an empty string means the
 * user cancelled; null means the picker hasn't returned yet.
 */
function waitForAndroidPickResult(
  invoke: (cmd: string) => Promise<string | null>,
): Promise<string | null> {
  return new Promise((resolve) => {
    let resolved = false;

    const finish = (uri: string | null) => {
      if (resolved) return;
      resolved = true;
      cleanup();
      resolve(uri);
    };

    const check = async () => {
      if (resolved) return;
      try {
        const uri = await invoke('android_get_picked_file');
        if (uri !== null && uri !== undefined) {
          // Empty string = user cancelled, non-empty = valid URI
          finish(uri || null);
        }
      } catch (_) { /* picker hasn't returned yet */ }
    };

    // When app returns to foreground after the picker closes
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setTimeout(check, 200);
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    // Poll as fallback (some devices don't fully background the app)
    const timer = setInterval(() => {
      if (resolved) return;
      check();
    }, 400);

    // Timeout after 2 minutes
    const timeout = setTimeout(() => finish(null), 120_000);

    const cleanup = () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
      clearTimeout(timeout);
    };
  });
}

/**
 * Android: launch the document picker and read the chosen file as raw bytes.
 *
 * Separate from {@link openTextFileAndroid}, which reads through a UTF-8
 * decoder and is still the right thing for the callers that only ever handle
 * text.
 */
async function pickAndroidFileBytes(): Promise<{ name: string; bytes: ArrayBuffer } | null> {
  const { invoke } = await import('@tauri-apps/api/core');

  await invoke('android_pick_file');
  const uri = await waitForAndroidPickResult(invoke);
  if (!uri) return null;

  return readContentUriBytes(uri);
}

// ── Open (text or binary, chosen by extension) ──────────────────────────────

export interface OpenedFile {
  name: string;
  /** Set for text formats. */
  text: string | null;
  /** Set for the formats listed in `binaryExtensions` (archives). */
  bytes: ArrayBuffer | null;
}

function extensionOf(name: string): string {
  const match = /\.([^.\\/]+)$/.exec(name);
  return match ? match[1].toLowerCase() : '';
}

/**
 * A Scrivener project is a folder: the .scriv itself, which macOS shows as one
 * file, or the folder holding the .scrivx picked inside it elsewhere.
 */
function scrivenerFolderOf(path: string): { folder: string; name: string } | null {
  const sep = path.includes('\\') ? '\\' : '/';
  const ext = extensionOf(path);
  if (ext !== 'scriv' && ext !== 'scrivx') return null;
  const folder = ext === 'scriv' ? path.replace(/[/\\]+$/, '') : path.slice(0, path.lastIndexOf(sep));
  const base = folder.split(/[/\\]/).pop() || 'Scrivener';
  return { folder, name: /\.scriv$/i.test(base) ? base : `${base}.scriv` };
}

async function readScrivenerFolder(folder: string): Promise<ArrayBuffer> {
  const { invoke } = await import('@tauri-apps/api/core');
  const { scrivenerFolderZip } = await import('./scrivenerImport');
  // Every path after the binder's own name comes from inside the binder, so
  // each read goes through the command that refuses anything outside the folder.
  const inFolder = (relative: string) =>
    withTimeout(invoke<ArrayBuffer>('read_file_in_folder', { folder, relative }), FILE_TIMEOUT_MS, timedOutMessage(relative));
  return scrivenerFolderZip({
    binders: async () => (await invoke<Array<{ name: string; is_dir: boolean }>>('list_dir_entries', { path: folder, extension: 'scrivx' }))
      .filter((e) => !e.is_dir).map((e) => e.name),
    readText: async (rel) => new TextDecoder('utf-8').decode(await inFolder(rel)),
    readBytes: (rel) => inFolder(rel).catch(() => null),
  });
}

/**
 * Open a file whose reading mode depends on its extension.
 *
 * Screenplay import accepts both plain-text formats (.fountain, .fdx) and
 * archives (.fadein), but which one the user picks isn't known until the
 * dialog closes — so the read mode has to be decided from the chosen name.
 *
 * Note: on Android Tauri the native picker reads through ContentResolver as
 * text only, so archives come back with `bytes: null`; callers should report
 * that rather than trying to parse the string.
 */
export async function openTextOrBinaryFile(
  filters: FileFilter[] | undefined,
  binaryExtensions: string[],
): Promise<OpenedFile | null> {
  const isBinary = (name: string) => binaryExtensions.includes(extensionOf(name));

  if (isAndroidTauri()) {
    // Read bytes, not text. The text path decodes as UTF-8, which destroys an
    // archive — .fadein is a zip, and reading it as text is why it could never
    // be imported on Android. Text formats are decoded from the same bytes
    // below, so one read serves both.
    const picked = await pickAndroidFileBytes();
    if (!picked) return null;
    if (isBinary(picked.name)) {
      return { name: picked.name, text: null, bytes: picked.bytes };
    }
    return {
      name: picked.name,
      text: new TextDecoder('utf-8').decode(picked.bytes),
      bytes: null,
    };
  }

  // iOS passes no filters for the same reason openTextFile() doesn't:
  // mobile document pickers only understand MIME types.
  if (isTauri() && !isIOSTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const { invoke } = await import('@tauri-apps/api/core');

    const selected = await open({ multiple: false, filters });
    if (!selected) return null;

    const path = selected as string;
    const name = path.split(/[/\\]/).pop() || 'file';
    const scrivener = scrivenerFolderOf(path);
    if (scrivener) return { name: scrivener.name, text: null, bytes: await readScrivenerFolder(scrivener.folder) };
    if (isBinary(name)) {
      return { name, text: null, bytes: await readBinaryPath(path) };
    }
    const text: string = await invoke('read_text_file', { path });
    return { name, text, bytes: null };
  }

  return openTextOrBinaryFileBrowser(isIOSTauri() ? undefined : filters, isBinary);
}

function openTextOrBinaryFileBrowser(
  filters: FileFilter[] | undefined,
  isBinary: (name: string) => boolean,
): Promise<OpenedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (filters) {
      input.accept = filters.flatMap((f) => f.extensions.map((e) => `.${e}`)).join(',');
    }
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      const reader = new FileReader();
      const binary = isBinary(file.name);
      reader.onload = () =>
        resolve(
          binary
            ? { name: file.name, text: null, bytes: reader.result as ArrayBuffer }
            : { name: file.name, text: reader.result as string, bytes: null },
        );
      reader.onerror = () => resolve(null);
      if (binary) reader.readAsArrayBuffer(file);
      else reader.readAsText(file);
    };
    input.click();
  });
}

// ── Open (several screenplay files) ─────────────────────────────────────────

export interface PickedImportFile {
  name: string;
  /** Null for a file in a picked folder that is not one of `extensions` (listed, not read), or one that could not be read. */
  bytes: ArrayBuffer | null;
  /** Why the file could not be read; it is listed as failed rather than dropped. */
  error?: string;
  /** Found in a folder rather than chosen by name (a picked folder, a shared folder). */
  fromFolder?: boolean;
}

/** Whether a whole folder can be picked: on desktop and in a browser, not on phones and tablets. */
export function supportsFolderPick(): boolean {
  return !isAndroidTauri() && !isIOSTauri();
}

/** Hidden files and folders a folder carries (.DS_Store, .git, ~$ lock files) are not the writer's. */
export const isHiddenName = (name: string) => name.startsWith('.') || name.startsWith('~$');

/**
 * Of the files a browser's folder pick returns (every subfolder, with paths
 * like "Season/Pilot.fdx"), the ones directly in the folder, not hidden.
 */
export function topLevelFolderFiles<T extends { name: string; webkitRelativePath?: string }>(files: T[]): T[] {
  return files
    .filter((file) => {
      const parts = (file.webkitRelativePath || file.name).split('/');
      return parts.length <= 2 && !parts.some(isHiddenName);
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Read each file on its own, so one that cannot be read is listed as failed rather than losing the rest. */
async function readPicked(
  name: string,
  wanted: boolean,
  read: () => Promise<ArrayBuffer>,
): Promise<PickedImportFile> {
  if (!wanted) return { name, bytes: null };
  try {
    return { name, bytes: await read() };
  } catch (err) {
    console.error('[import] could not read', name, err);
    return { name, bytes: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Pick several screenplay files, or every file in a folder, for a batch import.
 * Files of `extensions` are read as bytes; any other file in a folder is
 * listed unread, so the writer sees it was skipped. A folder is read one level
 * deep, without hidden files or folders. Empty when cancelled.
 *
 * The Android picker hands back one file at a time, so there the writer adds
 * files to the batch one by one.
 */
export async function pickImportFiles(extensions: string[], folder: boolean): Promise<PickedImportFile[]> {
  const wanted = (name: string) => extensions.includes(extensionOf(name));

  if (isAndroidTauri()) {
    const picked = await pickAndroidFileBytes();
    return picked ? [picked] : [];
  }

  if (isTauri() && !isIOSTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const { invoke } = await import('@tauri-apps/api/core');
    let paths: string[];
    if (folder) {
      const dir = await open({ directory: true, multiple: false });
      if (typeof dir !== 'string') return [];
      const entries = await withTimeout(
        invoke<Array<{ name: string; path: string; is_dir: boolean }>>('list_dir_entries', { path: dir, extension: null }),
        FILE_TIMEOUT_MS, timedOutMessage(dir),
      );
      paths = entries.filter((e) => !e.is_dir && !isHiddenName(e.name)).map((e) => e.path).sort();
    } else {
      const selected = await open({ multiple: true, filters: [{ name: 'Screenplay', extensions }] });
      if (!selected) return [];
      paths = Array.isArray(selected) ? selected : [selected as string];
    }
    const out: PickedImportFile[] = [];
    for (const path of paths) {
      const name = path.split(/[/\\]/).pop() || 'file';
      // A picked .scrivx is read as the project folder around it, as File ▸ Import does.
      const scrivener = wanted(name) ? scrivenerFolderOf(path) : null;
      out.push(scrivener
        ? await readPicked(scrivener.name, true, () => readScrivenerFolder(scrivener.folder))
        : await readPicked(name, wanted(name), () =>
          withTimeout(readBinaryPath(path), FILE_TIMEOUT_MS, timedOutMessage(name))));
    }
    return out;
  }

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (folder) input.webkitdirectory = true;
    // iOS greys out everything an extension list names; see openTextOrBinaryFile.
    else if (!isIOSTauri()) input.accept = extensions.map((e) => `.${e}`).join(',');
    input.addEventListener('cancel', () => resolve([]));
    input.onchange = async () => {
      const all = Array.from(input.files || []);
      const files = folder ? topLevelFolderFiles(all) : all.filter((file) => !isHiddenName(file.name));
      resolve(await Promise.all(files.map((file) => readPicked(file.name, wanted(file.name), () => file.arrayBuffer()))));
    };
    input.click();
  });
}

// ── Open (font files) ───────────────────────────────────────────────────────

export interface PickedFontFile {
  name: string;
  bytes: ArrayBuffer;
}

/** The font containers a writer can install. */
export const FONT_FILE_EXTENSIONS = ['ttf', 'otf', 'ttc', 'woff', 'woff2'];

/**
 * Pick one or more font files to install.
 *
 * Every platform reaches its picker a different way, and a plain
 * `<input type="file">` is only right on two of them:
 *
 *   desktop  the native dialog, because WKWebView and WebView2 do not give a
 *            file input a usable panel from a `tauri://` page — the same
 *            reason `openTextOrBinaryFile` uses the dialog plugin.
 *   Android  the ContentResolver picker, whose bytes come back through a Tauri
 *            command. One file at a time; that is what the intent offers.
 *   iOS      a file input with NO `accept`, because iOS maps `accept` through
 *            UTIs and an extension list leaves everything greyed out.
 *   web      a file input, filtered.
 */
export async function pickFontFiles(): Promise<PickedFontFile[]> {
  if (isAndroidTauri()) {
    const picked = await pickAndroidFileBytes();
    return picked ? [picked] : [];
  }

  if (isTauri() && !isIOSTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({
      multiple: true,
      filters: [{ name: 'Fonts', extensions: FONT_FILE_EXTENSIONS }],
    });
    if (!selected) return [];
    const paths = Array.isArray(selected) ? selected : [selected as string];
    const out: PickedFontFile[] = [];
    for (const path of paths) {
      const name = path.split(/[/\\]/).pop() || 'font';
      out.push({ name, bytes: await readBinaryPath(path) });
    }
    return out;
  }

  return pickFontFilesBrowser(isIOSTauri());
}

function pickFontFilesBrowser(unfiltered: boolean): Promise<PickedFontFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (!unfiltered) input.accept = FONT_FILE_EXTENSIONS.map((e) => `.${e}`).join(',');
    input.onchange = async () => {
      const files = Array.from(input.files || []);
      try {
        resolve(await Promise.all(files.map(async (file) => ({
          name: file.name,
          bytes: await file.arrayBuffer(),
        }))));
      } catch {
        resolve([]);
      }
    };
    input.click();
  });
}

// ── Open in place ───────────────────────────────────────────────────────────

/**
 * A document being edited where it lives, rather than as an imported copy.
 *
 * `bookmark` is an opaque handle, never something to show a person — each
 * platform has its own idea of "a file I am still allowed to touch tomorrow":
 *
 *   iOS      a security-scoped bookmark. A picker path is readable only while
 *            its scope grant is held, and the grant dies with the process.
 *   Android  a `content://` URI with a persisted read/write grant taken via
 *            takePersistableUriPermission().
 *   Desktop  the path. There is no sandbox to satisfy, and a path is already
 *            durable, so the same model costs nothing here.
 *
 * All three survive a relaunch, which is what lets the same Dropbox file be
 * opened on Monday and saved on Tuesday (issue #62).
 */
export interface InPlaceDocument {
  name: string;
  /** Set for the text formats. */
  text: string | null;
  /** Set for the archive formats — .fadein is a zip. */
  bytes: ArrayBuffer | null;
  bookmark: string;
}

/**
 * What came back from the picker.
 *
 * `unsupported` is a real outcome rather than an error: the picker cannot
 * filter by extension on iOS (a .fdx has no system-declared type, so filtering
 * would hide exactly the files this is for), which means the check has to
 * happen after the choice — and it has to happen *before* the read, or an
 * unsupported file surfaces as "could not open the file", which reads as if it
 * were missing rather than simply not a screenplay.
 */
export type OpenInPlaceOutcome =
  | { status: 'cancelled' }
  | { status: 'unsupported'; name: string; extension: string }
  | { status: 'opened'; document: InPlaceDocument };

/**
 * What the desktop dialog offers. Mobile pickers cannot filter this way — iOS
 * matches on declared system types, and .fdx and .fountain have none — so this
 * is the one platform where the wrong file can be kept out of reach rather than
 * refused after the fact.
 */
const SCREENPLAY_IN_PLACE_FILTERS: FileFilter[] = [
  { name: 'Screenplay', extensions: ['odraft', 'fdx', 'fountain', 'fadein', 'osf', 'txt'] },
];

/** True where {@link openDocumentInPlace} can be used — everywhere but the web. */
export function supportsOpenInPlace(): boolean {
  return isTauri();
}

/** The picker runs as a separate view controller, so its result is polled. */
const PICK_POLL_INTERVAL_MS = 400;
const PICK_TIMEOUT_MS = 120_000;

interface PickResult {
  status: 'pending' | 'cancelled' | 'picked';
  bookmark?: string;
  name?: string;
}

/**
 * Present the platform's document picker and open the chosen file in place.
 *
 * The chosen file is validated before it is read: `editable` lists what the
 * caller can write back, `binary` says which of those are containers rather
 * than text. Throws with a user-facing message when a supported file could not
 * be read — a provider like Dropbox may be offline, or the document may have
 * been moved since.
 */
export async function openDocumentInPlace(
  editable: string[],
  binary: string[] = [],
): Promise<OpenInPlaceOutcome> {
  const picked = await pickInPlaceDocument();
  if (!picked) return { status: 'cancelled' };

  const extension = extensionOf(picked.name);
  if (!editable.includes(extension)) {
    return { status: 'unsupported', name: picked.name, extension };
  }

  const document = await readInPlaceDocument(picked, binary.includes(extension));
  return { status: 'opened', document };
}

interface PickedFile {
  name: string;
  bookmark: string;
}

/** The picker, per platform. Returns null when the writer cancelled. */
async function pickInPlaceDocument(): Promise<PickedFile | null> {
  if (isAndroidTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('android_pick_file');
    const uri = await waitForAndroidPickResult(invoke);
    if (!uri) return null;
    // The display name only arrives with the content, so it is read here and
    // the bytes are read again below — cheap next to a round trip through the
    // picker, and it keeps the validation in one place.
    const result = await readContentUriBytes(uri);
    return { name: result.name, bookmark: uri };
  }

  if (isIOSTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('ios_start_document_pick');
    const picked = await pollForPick(invoke);
    return picked ? { name: picked.name, bookmark: picked.bookmark } : null;
  }

  if (isTauri()) {
    // Desktop: the path is the handle, and the native dialog can filter by
    // extension properly, so an unsupported file is hard to pick in the first
    // place — the check still runs, for a path typed by hand.
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({ multiple: false, filters: SCREENPLAY_IN_PLACE_FILTERS });
    if (!selected) return null;
    const path = selected as string;
    return { name: path.split(/[/\\]/).pop() || 'Untitled', bookmark: path };
  }

  throw new Error(t('messages:file.openBrowser'));
}

/** Read a picked file, as bytes for the archive formats and text otherwise. */
async function readInPlaceDocument(
  picked: PickedFile,
  asBytes: boolean,
): Promise<InPlaceDocument> {
  const { invoke } = await import('@tauri-apps/api/core');

  if (isAndroidTauri()) {
    const { bytes: buffer } = await readContentUriBytes(picked.bookmark);
    return asBytes
      ? { name: picked.name, text: null, bytes: buffer, bookmark: picked.bookmark }
      : {
          name: picked.name,
          text: new TextDecoder('utf-8').decode(buffer),
          bytes: null,
          bookmark: picked.bookmark,
        };
  }

  if (isIOSTauri()) {
    if (asBytes) {
      const data = await invoke<number[]>('ios_read_in_place_bytes', {
        bookmark: picked.bookmark,
      });
      return {
        name: picked.name,
        text: null,
        bytes: new Uint8Array(data).buffer,
        bookmark: picked.bookmark,
      };
    }
    const text = await invoke<string>('ios_read_in_place', { bookmark: picked.bookmark });
    return { name: picked.name, text, bytes: null, bookmark: picked.bookmark };
  }

  // Desktop
  if (asBytes) {
    return {
      name: picked.name,
      text: null,
      bytes: await readBinaryPath(picked.bookmark),
      bookmark: picked.bookmark,
    };
  }
  const text = await invoke<string>('read_text_file', { path: picked.bookmark });
  return { name: picked.name, text, bytes: null, bookmark: picked.bookmark };
}

function pollForPick(
  invoke: <T>(cmd: string) => Promise<T>,
): Promise<{ bookmark: string; name: string } | null> {
  return new Promise((resolve, reject) => {
    const started = Date.now();

    const timer = setInterval(async () => {
      try {
        const result = await invoke<PickResult>('ios_poll_document_pick');
        if (result.status === 'pending') {
          if (Date.now() - started > PICK_TIMEOUT_MS) {
            clearInterval(timer);
            resolve(null);
          }
          return;
        }
        clearInterval(timer);
        if (result.status === 'cancelled' || !result.bookmark) {
          resolve(null);
        } else {
          resolve({ bookmark: result.bookmark, name: result.name || 'Untitled' });
        }
      } catch (err) {
        clearInterval(timer);
        reject(err);
      }
    }, PICK_POLL_INTERVAL_MS);
  });
}

/**
 * Write text back over the document the user opened.
 *
 * Throws with a user-facing message on failure. Callers must treat that as
 * "not saved" and keep the editor dirty — silently swallowing it would tell
 * the writer their work is safe on a file that never received it.
 */
export async function saveDocumentInPlace(
  bookmark: string,
  contents: string | Uint8Array,
  options: {
    name?: string;
    warnings?: string[];
    /** The writer has just agreed to overwrite this file. */
    approved?: boolean;
    /** An automatic save: never asks a question; one that would need asking is skipped. */
    background?: boolean;
  } = {},
): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  const name = options.name ?? bookmark;
  const external = externalScreenplay(name);
  // Back up another application's file before replacing it, except when it
  // already holds OpenDraft's own last save from this session.
  let backup = true;
  if (external && !options.approved) {
    if (await holdsOwnLastWrite(bookmark, invoke)) {
      backup = false;
    } else {
      if (options.background) throw new ExternalSaveCancelled();
      return guardedExternalSave({ name, warnings: options.warnings, contents,
        write: () => saveDocumentInPlace(bookmark, contents, { ...options, approved: true }),
        saveCopy: () => saveFile(contents, name.split(/[\\/]/).pop()!.replace(/(\.[^.]+)$/, '-copy$1'), undefined, { preserveOriginal: bookmark }),
      });
    }
  }
  // Tauri's IPC carries a byte array as a plain number array.
  const bytes = typeof contents === 'string' ? null : Array.from(contents);
  const write = (command: string, args: Record<string, unknown>) => withFileDiagnostics({
    operation: 'save-in-place', format: fileFormat(name), stage: 'native-write', command,
  }, () => invoke<void>(command, args));

  if (isAndroidTauri()) {
    // On Android the bookmark is the content:// URI the picker returned.
    if (bytes) {
      await write('write_content_uri_bytes', { uri: bookmark, contents: bytes, sourceName: name, backup });
    } else {
      await write('write_content_uri', { uri: bookmark, contents, sourceName: name, backup });
    }
    // A provider's file has no modification time to read back; 0 stands for
    // "written by OpenDraft in this session".
    if (external) recordOwnWrite(bookmark, 0);
    return;
  }
  if (isIOSTauri()) {
    if (bytes) {
      await write('ios_write_in_place_bytes', { bookmark, contents: bytes, sourceName: name, backup });
    } else {
      await write('ios_write_in_place', { bookmark, contents, sourceName: name, backup });
    }
    if (external) recordOwnWrite(bookmark, 0);
    return;
  }
  if (!isTauri()) {
    throw new Error(t('messages:file.saveBrowser'));
  }

  // Desktop: the bookmark is the path. save_text_atomic writes through a
  // temporary file, which is what keeps a half-written screenplay from
  // replacing a whole one if the machine gives up mid-save.
  if (bytes) {
    await write('save_binary_to_path', { path: bookmark, contents: bytes, backup });
  } else {
    await write('save_text_atomic', { path: bookmark, contents, backup });
  }
  if (external) {
    try {
      const stat = await invoke<{ exists: boolean; modified_ms: number }>('stat_path', { path: bookmark });
      if (stat.exists) recordOwnWrite(bookmark, stat.modified_ms);
      else forgetOwnWrite(bookmark);
    } catch (err) {
      // Without the time, the next save cannot tell OpenDraft's output from a
      // change made elsewhere, so it asks again — the safe direction.
      console.warn('[save in place] could not read back the saved file\'s time:', err);
      forgetOwnWrite(bookmark);
    }
  }
}

/**
 * Whether the file still holds what OpenDraft itself last wrote to it in this
 * session. On the desktop that is checked against the file's modification
 * time; mobile document providers cannot report one, so there the session's
 * own record is taken as it stands.
 */
async function holdsOwnLastWrite(
  bookmark: string,
  invoke: typeof import('@tauri-apps/api/core').invoke,
): Promise<boolean> {
  const recorded = ownWriteTime(bookmark);
  if (recorded === undefined) return false;
  if (isMobileTauri()) return true;
  try {
    const stat = await invoke<{ exists: boolean; modified_ms: number }>('stat_path', { path: bookmark });
    return stat.exists && stat.modified_ms === recorded;
  } catch (err) {
    console.warn('[save in place] could not check whether the file changed since the last save:', err);
    return false;
  }
}

// ── Open (binary) ───────────────────────────────────────────────────────────

/**
 * Open a binary file.
 * Desktop Tauri → native "Open" dialog.
 * Mobile Tauri (iOS/Android) → browser-style file input (no filters).
 * Web → <input type="file"> picker.
 * Returns { name, content: ArrayBuffer } or null if user cancelled.
 */
export async function openBinaryFile(
  filters?: FileFilter[],
): Promise<{ name: string; content: ArrayBuffer } | null> {
  // Android: native picker doesn't support binary reads yet — fall through
  // to browser-style input which handles ArrayBuffer natively.
  if (isMobileTauri()) {
    return openBinaryFileBrowser();
  }
  if (isTauri()) {
    return openBinaryFileTauri(filters);
  }
  return openBinaryFileBrowser(filters);
}

/**
 * Open one file of any kind and read its bytes, the way File → Import does on
 * each platform: on Android that is the native document picker read through
 * ContentResolver (the WebView's file input is unreliable there); everywhere
 * else it is openBinaryFile(). Plugins reach this as `pickFile` in
 * plugins/host.ts.
 */
export async function openFileBytes(
  filters?: FileFilter[],
): Promise<{ name: string; content: ArrayBuffer } | null> {
  if (isAndroidTauri()) {
    const picked = await pickAndroidFileBytes();
    return picked ? { name: picked.name, content: picked.bytes } : null;
  }
  return openBinaryFile(filters);
}

async function openBinaryFileTauri(
  filters?: FileFilter[],
): Promise<{ name: string; content: ArrayBuffer } | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');

  const selected = await open({ multiple: false, filters });
  if (!selected) return null;

  const path = selected as string;
  const name = path.split(/[/\\]/).pop() || 'file';
  return { name, content: await readBinaryPath(path) };
}

/** How long after the page gets focus back a picker with no file counts as
 *  cancelled, on engines without the input's `cancel` event. `change` can land
 *  a little after `focus`, so this must not be zero. */
export const PICKER_CANCEL_GRACE_MS = 1000;

/**
 * The web (and iOS web view) file input, read as bytes.
 *
 * Settles exactly once: with the file, with null when the writer closes the
 * picker without choosing (the input's `cancel` event, or the page getting
 * focus back with no file on engines that lack it), or by rejecting when the
 * chosen file cannot be read. Without the cancel handling, a caller waiting on
 * this — a plugin's spinner, say — waited forever.
 */
function openBinaryFileBrowser(
  filters?: FileFilter[],
): Promise<{ name: string; content: ArrayBuffer } | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (filters) {
      input.accept = filters
        .flatMap((f) => f.extensions.map((e) => `.${e}`))
        .join(',');
    }
    let settled = false;
    let focusTimer: ReturnType<typeof setTimeout> | undefined;
    const hasCancelEvent = 'oncancel' in input;
    const onFocus = () => {
      clearTimeout(focusTimer);
      focusTimer = setTimeout(() => {
        if (!input.files?.length) settle(() => resolve(null));
      }, PICKER_CANCEL_GRACE_MS);
    };
    const settle = (done: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(focusTimer);
      window.removeEventListener('focus', onFocus);
      done();
    };
    input.addEventListener('cancel', () => settle(() => resolve(null)));
    if (!hasCancelEvent) window.addEventListener('focus', onFocus);
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        settle(() => resolve(null));
        return;
      }
      // Chosen: from here only the read decides, so a late focus timer must
      // not report a cancel while a large file is still loading.
      clearTimeout(focusTimer);
      window.removeEventListener('focus', onFocus);
      const reader = new FileReader();
      reader.onload = () =>
        settle(() => resolve({ name: file.name, content: reader.result as ArrayBuffer }));
      reader.onerror = () => {
        console.error('[fileOps] could not read the chosen file:', file.name, reader.error);
        settle(() => reject(reader.error ?? new Error(`Could not read ${file.name}`)));
      };
      reader.readAsArrayBuffer(file);
    };
    input.click();
  });
}
