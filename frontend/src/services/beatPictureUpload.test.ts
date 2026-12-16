/**
 * Beat Board photos moved out of the script into the project's files, one at a
 * time with their own status (#406).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const uploads: { projectId: string; file: File; tags: string[] }[] = [];
let failNext: unknown[] = [];

vi.mock('./api', () => {
  class ApiError extends Error {
    status: number;
    body: unknown;
    constructor(status: number, body?: unknown) { super(String(status)); this.status = status; this.body = body; }
  }
  return {
    ApiError,
    quotaKind: (error: { status: number; body?: { detail?: { kind?: string } } }) => (error.status !== 402 ? null
      : error.body?.detail?.kind === 'upload' ? 'upload' : 'storage'),
    api: {
      uploadAsset: async (projectId: string, file: File, tags: string[]) => {
        const failure = failNext.shift();
        if (failure) throw failure;
        uploads.push({ projectId, file, tags });
        return { id: `asset-${uploads.length}`, filename: file.name };
      },
    },
  };
});
vi.mock('./cloudApi', () => ({ CloudUnreachable: class extends Error {}, cloudApi: {} }));
vi.mock('../utils/compressPicture', () => ({
  compressPicture: async (file: File) => new File([new Uint8Array(10)], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' }),
}));

const { ApiError } = await import('./api') as unknown as { ApiError: new (status: number, body?: unknown) => Error };
const {
  chooseCompression, offerBeatPictures, pictureProgress, putOffChoice, resetPictureUploads, retryPicture, setPicturePanelOpen,
  usePictureUploadStore,
} = await import('./beatPictureUpload');
const { useEditorStore } = await import('../stores/editorStore');
const { useProjectStore } = await import('../stores/projectStore');
const { pendingBeatPictures, SUGGEST_COMPRESS_BYTES } = await import('../utils/beatPictures');

/** A PNG data: URL of about `bytes` decoded bytes. */
const picture = (bytes: number, fill = 'A') => `data:image/png;base64,${fill.repeat(Math.ceil((bytes * 4) / 3 / 4) * 4)}`;

function setBeats(...urls: string[]) {
  useEditorStore.setState({
    beats: urls.map((imageUrl, i) => ({
      id: `b${i + 1}`, title: i === 0 ? 'Opening' : '', description: '', columnId: 'c', position: i, color: '',
      imageUrl, cardWidth: 0, cardHeight: 0, x: 0, y: 0, imageHeight: 0,
    })),
  });
}

const pending = () => pendingBeatPictures(useEditorStore.getState().beats, n => `Beat ${n}`);
const offer = () => offerBeatPictures('p1', 's1', pending());
const jobs = () => usePictureUploadStore.getState().jobs;
const settled = () => vi.waitFor(() => {
  expect(usePictureUploadStore.getState().running).toBe(false);
  expect(jobs().every(job => job.status === 'done' || job.status === 'failed')).toBe(true);
});

beforeEach(() => {
  uploads.length = 0;
  failNext = [];
  resetPictureUploads();
  useProjectStore.setState({ currentProject: { id: 'p1' } as never, currentScriptId: 's1', cloudProjects: {} } as never);
});
afterEach(() => resetPictureUploads());

describe('Beat Board photos as project files', () => {
  it('uploads small photos without asking, and the beat then points at the file', async () => {
    setBeats(picture(50_000), '', picture(20_000, 'B'));
    offer();
    expect(usePictureUploadStore.getState().choice).toBeNull();
    await settled();
    expect(uploads.map(u => [u.projectId, u.tags[0]])).toEqual([['p1', 'beat-image'], ['p1', 'beat-image']]);
    const [first, empty, third] = useEditorStore.getState().beats;
    expect(first).toMatchObject({ imageUrl: '', imageAssetId: 'asset-1', imageFilename: 'Opening.png' });
    expect(empty.imageAssetId).toBeUndefined();
    expect(third).toMatchObject({ imageUrl: '', imageAssetId: 'asset-2', imageFilename: 'Beat 3.png' });
    // Nothing was asked, so nothing is left in the corner once they are done.
    expect(jobs()).toHaveLength(0);
  });

  it('counts only the new batch when photos are added after earlier ones finished', async () => {
    setBeats(picture(SUGGEST_COMPRESS_BYTES + 1000));
    offer();
    chooseCompression(true);
    await settled();
    expect(pictureProgress(jobs())).toMatchObject({ done: 1, total: 1 });
    setBeats(picture(SUGGEST_COMPRESS_BYTES + 2000, 'B'), picture(SUGGEST_COMPRESS_BYTES + 3000, 'C'));
    offer();
    chooseCompression(false);
    await settled();
    expect(pictureProgress(jobs())).toMatchObject({ done: 2, total: 2, fraction: 1 });
  });

  it('asks first when a photo is large, and compresses it when the writer chooses to', async () => {
    setBeats(picture(SUGGEST_COMPRESS_BYTES + 1000), picture(10_000, 'B'));
    offer();
    const choice = usePictureUploadStore.getState().choice!;
    expect(choice.pictures.map(p => p.label)).toEqual(['Opening', 'Beat 2']);
    expect(uploads).toHaveLength(0);
    chooseCompression(true);
    expect(usePictureUploadStore.getState().panelOpen).toBe(true);
    await settled();
    expect(uploads.map(u => [u.file.type, u.file.size])).toEqual([['image/jpeg', 10], ['image/jpeg', 10]]);
    expect(jobs()[0].uploadedBytes).toBe(10);
  });

  it('keeps the originals when the writer says so', async () => {
    setBeats(picture(SUGGEST_COMPRESS_BYTES + 1000));
    offer();
    chooseCompression(false);
    await settled();
    expect(uploads[0].file.type).toBe('image/png');
    expect(uploads[0].file.size).toBeGreaterThan(SUGGEST_COMPRESS_BYTES);
  });

  it('keeps a photo inside the script when its upload fails, says why, and retries it', async () => {
    setBeats(picture(40_000));
    failNext = [new ApiError(413)];
    offer();
    await settled();
    expect(jobs()[0]).toMatchObject({ status: 'failed', problem: 'tooLarge' });
    expect(useEditorStore.getState().beats[0].imageUrl).toMatch(/^data:image\/png/);
    // The failure stays (as the chip) until the writer opens the panel and retries.
    setPicturePanelOpen(true);
    retryPicture(jobs()[0], true);
    await settled();
    expect(jobs()[0].status).toBe('done');
    expect(useEditorStore.getState().beats[0]).toMatchObject({ imageUrl: '', imageAssetId: 'asset-1' });
  });

  it('leaves a beat alone whose photo the writer changed while it uploaded', async () => {
    setBeats(picture(40_000));
    const replaced = picture(30_000, 'C');
    offer();
    useEditorStore.setState({ beats: useEditorStore.getState().beats.map(b => ({ ...b, imageUrl: replaced })) });
    await settled();
    expect(useEditorStore.getState().beats[0].imageUrl).toBe(replaced);
    expect(useEditorStore.getState().beats[0].imageAssetId).toBeUndefined();
  });

  it('does not ask again in the session about photos the writer put off', () => {
    setBeats(picture(SUGGEST_COMPRESS_BYTES + 1000));
    offer();
    putOffChoice();
    offer();
    expect(usePictureUploadStore.getState().choice).toBeNull();
    expect(jobs()).toHaveLength(0);
  });

  it('waits for the next open when the writer switches to another script', async () => {
    setBeats(picture(40_000), picture(40_000, 'B'));
    useProjectStore.setState({ currentScriptId: 's2' } as never);
    offer();
    await vi.waitFor(() => expect(usePictureUploadStore.getState().running).toBe(false));
    expect(uploads).toHaveLength(0);
    expect(jobs()).toHaveLength(0);
  });
});
