/**
 * Importing several files into a project: what each file is queued as, how it
 * is read, and the script it becomes.
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { batchCounts, batchFailure, batchItems, fallbackTitle, importBatchItem, importData, type BatchItem } from './batchImport';
import { ApiError } from '../services/api';
import { projectImportExtensions } from './importScreenplay';

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
let next = 0;
const newId = () => `i${++next}`;
const EXTENSIONS = projectImportExtensions();

const FOUNTAIN = 'Title: Night Swim\n\nINT. POOL - NIGHT\n\nMaya dives.\n';
const RTF = '{\\rtf1\\ansi INT. POOL - NIGHT\\par Maya dives.\\par}';

describe('queueing', () => {
  it('reads each file’s format, holds PDF and RTF for review, and skips what is not a script', () => {
    const items = batchItems([
      { name: 'Night Swim.fountain', bytes: bytes(FOUNTAIN) },
      { name: 'Pilot.PDF', bytes: bytes('%PDF') },
      { name: 'Treatment.docx', bytes: bytes('PK') },
      { name: 'Old draft.rtf', bytes: bytes(RTF) },
      { name: 'poster.jpg', bytes: null },
    ], EXTENSIONS, [], newId);
    expect(items.map((i) => [i.name, i.format, i.status])).toEqual([
      ['Night Swim.fountain', 'Fountain (.fountain)', 'waiting'],
      ['Pilot.PDF', 'PDF (.pdf)', 'review'],
      ['Treatment.docx', 'Microsoft Word (.docx)', 'waiting'],
      ['Old draft.rtf', 'Rich Text Format (.rtf)', 'review'],
      ['poster.jpg', '', 'skipped'],
    ]);
  });

  it('does not queue the same file twice, unless the first try failed', () => {
    const first = batchItems([{ name: 'a.fdx', bytes: bytes('x') }], EXTENSIONS, [], newId);
    expect(batchItems([{ name: 'a.fdx', bytes: bytes('x') }], EXTENSIONS, first, newId)).toEqual([]);
    expect(batchItems([{ name: 'a.fdx', bytes: bytes('xy') }], EXTENSIONS, first, newId)).toHaveLength(1);
    const failed: BatchItem[] = [{ ...first[0], status: 'failed' }];
    expect(batchItems([{ name: 'a.fdx', bytes: bytes('x') }], EXTENSIONS, failed, newId)).toHaveLength(1);
  });

  it('reads text formats as text and archives as bytes', () => {
    const [fountain, pdf] = batchItems([
      { name: 'a.fountain', bytes: bytes('INT. A') },
      { name: 'b.pdf', bytes: bytes('%PDF') },
    ], EXTENSIONS, [], newId);
    expect(importData(fountain)).toBe('INT. A');
    expect(importData(pdf)).toBeInstanceOf(ArrayBuffer);
  });

  it('names a script after its file when the file has no title', () => {
    expect(fallbackTitle('Episode 3.fdx')).toBe('Episode 3');
    expect(fallbackTitle('.fdx')).toBe('Untitled');
  });

  it('counts the queue', () => {
    const items = batchItems([
      { name: 'a.fountain', bytes: bytes('x') },
      { name: 'b.pdf', bytes: bytes('x') },
      { name: 'c.png', bytes: null },
    ], EXTENSIONS, [], newId);
    expect(batchCounts([...items, { ...items[0], id: 'z', status: 'imported' }])).toEqual({
      imported: 1, failed: 0, review: 1, pending: 1, skipped: 1,
    });
  });
});

describe('importing', () => {
  const created: Array<{ projectId: string; title: string; content: JSONContent }> = [];
  const createScript = async (projectId: string, data: { title: string; content: unknown }) => {
    created.push({ projectId, title: data.title, content: data.content as JSONContent });
    return { meta: { id: `s${created.length}` } };
  };

  it('makes a script in the project, titled by the file', async () => {
    const [item] = batchItems([{ name: 'Night Swim.fountain', bytes: bytes(FOUNTAIN) }], EXTENSIONS, [], newId);
    const result = await importBatchItem(item, 'p1', createScript, true);
    expect(result.scriptId).toBe(`s${created.length}`);
    const script = created.at(-1)!;
    expect(script).toMatchObject({ projectId: 'p1', title: 'Night Swim' });
    expect(script.content.content?.some((n) => n.type === 'sceneHeading')).toBe(true);
  });

  it('takes an RTF as read when the writer skips the review', async () => {
    const [item] = batchItems([{ name: 'Old draft.rtf', bytes: bytes(RTF) }], EXTENSIONS, [], newId);
    await importBatchItem(item, 'p1', createScript, false);
    expect(created.at(-1)!.title).toBe('Old draft');
  });

  it('fails with the importer’s own message', async () => {
    const [item] = batchItems([{ name: 'broken.fadein', bytes: bytes('not a zip') }], EXTENSIONS, [], newId);
    await expect(importBatchItem(item, 'p1', createScript, true)).rejects.toThrow();
  });
});

describe('failures', () => {
  it('says a full cloud in the server’s words, and stops the rest of the queue', () => {
    const body = { detail: { error: 'quota_exceeded', kind: 'files', message: 'You’ve reached the Free plan limit of 5 files.', limit: 5, current: 5 } };
    const err = new ApiError(402, body, 'Cloud API error 402: {"detail":…}', true);
    expect(batchFailure(err)).toEqual({ message: 'You’ve reached the Free plan limit of 5 files.', stopsQueue: true });
  });

  it('keeps any other failure to its own file', () => {
    expect(batchFailure(new Error('Not a valid .fadein archive'))).toEqual({ message: 'Not a valid .fadein archive', stopsQueue: false });
    expect(batchFailure(new ApiError(500, null, 'Server error')).stopsQueue).toBe(false);
  });
});

