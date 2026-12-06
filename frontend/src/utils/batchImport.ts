/**
 * Importing several files into a project at once: a project's Import, with
 * files or a folder chosen together.
 *
 * Each file is one item in a queue. Files read without help go in one after
 * another on their own. A PDF or RTF waits for the writer, who either reviews
 * it in the import preview — correcting the elements its layout was misread
 * as — or takes it as read; the rest of the queue carries on meanwhile. A file
 * that fails keeps its error and can be tried again on its own. A file that is
 * not a script (in a chosen folder, say) is listed as skipped.
 */
import type { JSONContent } from '@tiptap/react';
import type { PickedImportFile } from './fileOps';
import { extensionOf, importFormatLabel, isBinaryImportExtension, parseScreenplayImport } from './importScreenplay';
import { ApiError, quotaKind } from '../services/api';

export type BatchStatus = 'waiting' | 'importing' | 'imported' | 'review' | 'failed' | 'skipped';

export interface BatchItem {
  id: string;
  name: string;
  ext: string;
  /** The format the file is read as, or '' for a file that is not a script. */
  format: string;
  status: BatchStatus;
  bytes: ArrayBuffer | null;
  /** Why it failed, when it did. */
  error?: string;
  /** What the importer noted about the file (elements it guessed, parts it left out). */
  notes: string[];
  /** The script it became. */
  scriptId?: string;
}

/** PDF and RTF keep only where each line sits, so the writer checks how they were read. */
export function needsReview(ext: string): boolean {
  return ext === 'pdf' || ext === 'rtf';
}

/**
 * A file the writer decides on before it goes in: a PDF or RTF to check, or a
 * plain-text file found in a folder, which may as well be a README or notes as
 * a Fountain script.
 */
function waitsForWriter(ext: string, fromFolder: boolean): boolean {
  return needsReview(ext) || (fromFolder && ext === 'txt');
}

/**
 * New queue items for picked files. A file already queued (same name and
 * size, not failed) is not added twice.
 */
export function batchItems(
  files: PickedImportFile[],
  extensions: string[],
  queued: BatchItem[],
  newId: () => string,
  fromFolder = false,
): BatchItem[] {
  const key = (name: string, size: number | undefined) => `${name}\u0000${size ?? -1}`;
  const seen = new Set(queued.filter((i) => i.status !== 'failed').map((i) => key(i.name, i.bytes?.byteLength)));
  const out: BatchItem[] = [];
  for (const file of files) {
    const k = key(file.name, file.bytes?.byteLength);
    if (seen.has(k)) continue;
    seen.add(k);
    const ext = extensionOf(file.name);
    const known = extensions.includes(ext);
    const importable = !!file.bytes && known;
    out.push({
      id: newId(),
      name: file.name,
      ext,
      format: known ? importFormatLabel(ext) : '',
      // A file that could not be read is listed with why, not dropped.
      status: file.error ? 'failed' : !importable ? 'skipped' : waitsForWriter(ext, fromFolder || !!file.fromFolder) ? 'review' : 'waiting',
      bytes: importable ? file.bytes : null,
      ...(file.error ? { error: file.error } : {}),
      notes: [],
    });
  }
  return out;
}

/**
 * One file chosen on its own goes straight in and opens, as Import always did:
 * the queue is for several. A PDF or RTF still shows its import preview.
 * Null when the file needs the queue to say what went wrong (it could not be
 * read, or is not a script).
 */
export function singleImport(files: PickedImportFile[], extensions: string[]): BatchItem | null {
  if (files.length !== 1) return null;
  const [item] = batchItems(files, extensions, [], () => 'single');
  return item && (item.status === 'waiting' || item.status === 'review') ? item : null;
}

/**
 * The queue with newly picked files added. A file that failed and is picked
 * again takes its failed row's place rather than being listed twice.
 */
export function addToQueue(queue: BatchItem[], added: BatchItem[]): BatchItem[] {
  const names = new Set(added.map((item) => item.name));
  return [...queue.filter((item) => !(item.status === 'failed' && names.has(item.name))), ...added];
}

/** The file as the importer reads it: bytes for an archive, text otherwise. */
export function importData(item: BatchItem): ArrayBuffer | string {
  if (!item.bytes) throw new Error(`${item.name} was not read`);
  return isBinaryImportExtension(item.ext) ? item.bytes : new TextDecoder('utf-8').decode(item.bytes);
}

/** A script's title when the file carries none: its name without the extension. */
export function fallbackTitle(name: string): string {
  // i18n-ignore: stored as the script's title, as the single-file import names it
  return name.replace(/\.\w+$/, '') || 'Untitled';
}

export interface CreateScript {
  (projectId: string, data: { title: string; content: unknown }): Promise<{ meta: { id: string } }>;
}

/**
 * Import one item into the project. With `review`, a PDF or RTF opens the
 * import preview first; cancelling it rejects with ImportCancelledError.
 */
export async function importBatchItem(
  item: BatchItem,
  projectId: string,
  createScript: CreateScript,
  review: boolean,
): Promise<{ scriptId: string; notes: string[] }> {
  // The script goes into the project, not into the open editor, so the file's
  // notes and beats must not overwrite the editor's.
  const imported = await parseScreenplayImport(item.name, importData(item), { hydrateStores: false, review });
  const response = await createScript(projectId, {
    title: imported.title || fallbackTitle(item.name),
    // The file's revisions, numbering and formatting travel with it.
    content: { ...(imported.doc as JSONContent & Record<string, unknown>), ...(imported.metadata ?? {}) },
  });
  return { scriptId: response.meta.id, notes: imported.warnings };
}

export interface BatchCounts {
  imported: number;
  failed: number;
  review: number;
  pending: number;
  skipped: number;
}

export function batchCounts(items: BatchItem[]): BatchCounts {
  const count = (...statuses: BatchStatus[]) => items.filter((i) => statuses.includes(i.status)).length;
  return {
    imported: count('imported'),
    failed: count('failed'),
    review: count('review'),
    pending: count('waiting', 'importing'),
    skipped: count('skipped'),
  };
}

/**
 * Why an item failed, in words for the writer, and whether the rest of the
 * queue should stop too. A full cloud (402: files or storage) refuses every
 * file after it the same way, so they are not sent; the client has already
 * shown its dialog, and the server's own sentence says which limit was reached.
 */
export function batchFailure(err: unknown): { message: string; stopsQueue: boolean } {
  const kind = quotaKind(err);
  if (kind) {
    const detail = ((err as ApiError).body as { detail?: { message?: unknown } } | null)?.detail;
    return {
      message: typeof detail?.message === 'string' ? detail.message : (err as Error).message,
      // The account's file count or storage refuses every file after this one;
      // an upload-size limit refuses only this file.
      stopsQueue: kind !== 'upload',
    };
  }
  return { message: err instanceof Error ? err.message : String(err), stopsQueue: false };
}

