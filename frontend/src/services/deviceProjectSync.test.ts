import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { outdatedMergeCopies } from '../utils/scriptMerge';

type Content = Record<string, unknown>;

const mocks = vi.hoisted(() => {
  class ApiError extends Error {
    status: number;
    body: unknown;
    constructor(status: number, body?: unknown, message?: string) {
      super(message ?? String(status));
      this.status = status;
      this.body = body;
    }
  }
  return {
    ApiError,
    settings: { autoMergeEdits: true, collabAuth: {} },
    // The device's SQLite copy, the cloud's copy and the stored merge base.
    device: { content: null as Content | null, updated_at: 'd1' },
    cloud: { content: null as Content | null, revision: 'r0', updated_at: 'c1' },
    base: null as Content | null,
    showingNow: vi.fn(() => false),
    openAnywhere: vi.fn(async () => false),
    windowWith: vi.fn(async () => null),
    getScript: vi.fn(),
    upload: vi.fn(),
    pull: vi.fn(),
    remember: vi.fn(async () => {}),
    attempts: new Map<string, unknown>(),
    scopeKey: 'scope',
    subscribe: vi.fn(),
  };
});

const binding = {
  project_id: 'project', scope: 'scope', binding_id: 'binding', enabled: 1, generation: 'g1', published: 1, last_synced: 0,
};
const meta = (updated: string) => ({
  id: 'script', title: 'Pilot', author: '', format: 'screenplay', created_at: '', updated_at: updated,
  page_count: 0, size_bytes: 0, color: '', pinned: false, sort_order: 0, preview: '',
});

vi.mock('../i18n', () => ({ t: (key: string) => key }));
vi.mock('../stores/settingsStore', () => ({
  useSettingsStore: { getState: () => mocks.settings, subscribe: mocks.subscribe },
}));
vi.mock('../stores/storageStatusStore', () => ({ useStorageStatusStore: { getState: () => ({ mode: 'sqlite' }) } }));
vi.mock('./platform', () => ({ isTauri: () => true }));
vi.mock('./offlineCloud', () => ({
  scopeForCloud: () => ({ key: mocks.scopeKey, base: 'https://cloud.example.invalid', isCurrent: () => true }),
}));
vi.mock('./deviceProjectExtras', () => ({ syncProjectExtras: vi.fn(async () => ({ pending: [], synced: ['details', 'locations', 'assets'] })) }));
vi.mock('./openDocuments', () => ({
  documentKey: (projectId: string, scriptId: string) => `script:${projectId}/${scriptId}`,
  findWindowWithDocument: mocks.windowWith,
  scriptOpenAnywhere: mocks.openAnywhere,
  scriptShowingNow: mocks.showingNow,
}));
vi.mock('./api', () => ({
  ApiError: mocks.ApiError,
  quotaKind: (error: { status?: number; body?: { detail?: { kind?: string } } }) => (error?.status !== 402 ? null
    : error.body?.detail?.kind === 'storage' || error.body?.detail?.kind === 'upload' ? error.body.detail.kind : 'files'),
  api: {
    getProject: vi.fn(async () => ({ id: 'project', name: 'Film', properties: { folder_path: '' } })),
    listScripts: vi.fn(async () => [meta(mocks.device.updated_at)]),
    createScript: vi.fn(async () => ({})),
    saveScript: vi.fn(async () => ({})),
  },
}));
vi.mock('./cloudApi', () => ({
  CloudUnreachable: class extends Error {},
  cloudApi: {
    listScripts: vi.fn(async () => [meta(mocks.cloud.updated_at)]),
    getScript: mocks.getScript,
    uploadOfflineScript: mocks.upload,
    ensureDeviceProject: vi.fn(),
    ensureDeviceScript: vi.fn(),
    saveScript: vi.fn(),
  },
}));
vi.mock('./deviceSyncStore', () => ({
  activeBindings: vi.fn(async () => [binding]),
  readBinding: vi.fn(async () => binding),
  updateBinding: vi.fn(async () => {}),
  projectHasLinkedScripts: vi.fn(async () => false),
  // A real base: this device and the cloud have both moved on from it.
  readScriptBases: vi.fn(async () => [{
    script_id: 'script', content_hash: 'base-hash', cloud_revision: 'r0', device_updated: 'd0', cloud_updated: 'c0',
    deleted: '', sending_hash: '', base_title: 'Pilot',
  }]),
  readScriptBaseContent: vi.fn(async () => mocks.base),
  readDeviceContent: vi.fn(async () => mocks.device.content && {
    raw: JSON.stringify(mocks.device.content), updated_at: mocks.device.updated_at, content: mocks.device.content,
  }),
  pullDeviceContent: mocks.pull,
  noteUploadHash: vi.fn(async () => {}),
  rememberScriptBase: mocks.remember,
  rememberBaseTitle: vi.fn(async () => {}),
  forgetScriptBase: vi.fn(async () => {}),
  tombstoneScript: vi.fn(async () => {}),
  enableBinding: vi.fn(), disableBinding: vi.fn(), restartBinding: vi.fn(),
  // Failure counts, kept across passes as the database would.
  readSyncAttempts: vi.fn(async () => [...mocks.attempts.values()]),
  writeSyncAttempt: vi.fn(async (_project: string, record: { item: string }) => { mocks.attempts.set(record.item, record); }),
  clearSyncAttempt: vi.fn(async (_project: string, item: string) => { mocks.attempts.delete(item); }),
}));

const doc = (...lines: string[]): Content => ({
  type: 'doc', content: lines.map(text => ({ type: 'action', content: [{ type: 'text', text }] })),
});
const lines = (content: unknown) => ((content as { content?: Array<{ content?: Array<{ text?: string }> }> })?.content ?? [])
  .map(block => block.content?.[0]?.text ?? '');
const remote = () => ({ meta: meta(mocks.cloud.updated_at), content: mocks.cloud.content, content_revision: mocks.cloud.revision });

let sync: typeof import('./deviceProjectSync');

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('window', { addEventListener: vi.fn() });
  mocks.settings.autoMergeEdits = true;
  mocks.base = doc('one', 'two');
  mocks.device.content = doc('ONE', 'two');
  mocks.device.updated_at = 'd1';
  mocks.cloud.content = doc('one', 'TWO');
  mocks.cloud.revision = 'r1';
  mocks.cloud.updated_at = 'c1';
  mocks.showingNow.mockReset().mockReturnValue(false);
  mocks.openAnywhere.mockReset().mockResolvedValue(false);
  mocks.windowWith.mockReset().mockResolvedValue(null);
  mocks.remember.mockClear();
  mocks.attempts.clear();
  mocks.scopeKey = 'scope';
  mocks.getScript.mockReset().mockImplementation(async () => remote());
  mocks.upload.mockReset().mockImplementation(async (_project: string, _id: string, content: Content, revision: string) => {
    if (revision !== mocks.cloud.revision) throw new mocks.ApiError(412);
    mocks.cloud.content = content;
    mocks.cloud.revision = `${revision}+`;
    mocks.cloud.updated_at = 'c2';
    return remote();
  });
  // Writes only over the exact body read, and only while no editor shows it.
  mocks.pull.mockReset().mockImplementation(async (_binding: unknown, _meta: unknown, content: Content,
    original: { raw: string } | undefined, stillOpening: () => boolean = () => true) => {
    if (!stillOpening()) return false;
    if (original && original.raw !== JSON.stringify(mocks.device.content)) return false;
    mocks.device.content = content;
    mocks.device.updated_at = 'd2';
    return true;
  });
  vi.resetModules();
  sync = await import('./deviceProjectSync');
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** One background pass over the project. */
async function pass() {
  sync.wakeDeviceProjectSync();
  await vi.advanceTimersByTimeAsync(800);
}

describe('merging both sides in the background', () => {
  it('merges changes to different lines, writes the merge here and uploads it on the cloud revision', async () => {
    await pass();
    expect(lines(mocks.device.content)).toEqual(['ONE', 'TWO']);
    expect(mocks.upload).toHaveBeenCalledOnce();
    expect(mocks.upload.mock.calls[0][3]).toBe('r1');
    expect(lines(mocks.cloud.content)).toEqual(['ONE', 'TWO']);
    expect(mocks.remember).toHaveBeenCalledWith(binding, expect.objectContaining({ cloud_revision: 'r1+' }), mocks.cloud.content);
    expect(sync.deviceSyncStatus('project')).toMatchObject({ state: 'synced', issues: [] });
  });

  it('leaves the screenplay for the writer when an editor opens it during the merge', async () => {
    mocks.openAnywhere.mockResolvedValue(false);
    mocks.showingNow.mockReturnValue(true); // opened after the first check
    await pass();
    expect(lines(mocks.device.content)).toEqual(['ONE', 'two']);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(sync.deviceSyncStatus('project')).toMatchObject({ state: 'conflict', issues: [{ id: 'script', kind: 'conflict' }] });
  });

  it('asks the writer about overlapping changes, and about any change when merging automatically is off', async () => {
    mocks.cloud.content = doc('one!', 'two');
    await pass();
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(sync.deviceSyncStatus('project')?.state).toBe('conflict');

    vi.resetModules();
    sync = await import('./deviceProjectSync');
    mocks.cloud.content = doc('one', 'TWO');
    mocks.settings.autoMergeEdits = false;
    await pass();
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(lines(mocks.device.content)).toEqual(['ONE', 'two']);
  });
});

describe('a merge built in the dialog', () => {
  it('is not saved when the cloud changed while the dialog was open, and comes back rebuilt', async () => {
    const opened = await sync.readDeviceSyncMerge('project', 'script');
    expect(opened.cloudRevision).toBe('r1');

    // Another device saves while the writer is choosing.
    mocks.cloud.content = doc('one', 'TWO', 'THREE');
    mocks.cloud.revision = 'r2';
    const failure = await sync.resolveDeviceSyncIssue('project', 'script', 'merged', doc('ONE', 'TWO'), opened.cloudRevision)
      .catch(error => error);
    expect(failure).toBeInstanceOf(sync.DeviceSyncMessage);
    expect(failure.message).toBe('toolbar:status.save.cloudChangedDuringMerge');
    expect(outdatedMergeCopies(failure)).toMatchObject({
      cloud: doc('one', 'TWO', 'THREE'), device: doc('ONE', 'two'), base: doc('one', 'two'), cloudRevision: 'r2',
    });
    expect(mocks.pull).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();

    // Saved once rebuilt on r2, and on r2.
    await sync.resolveDeviceSyncIssue('project', 'script', 'merged', doc('ONE', 'TWO', 'THREE'), 'r2');
    expect(mocks.upload.mock.calls[0][3]).toBe('r2');
    expect(lines(mocks.device.content)).toEqual(['ONE', 'TWO', 'THREE']);
    expect(lines(mocks.cloud.content)).toEqual(['ONE', 'TWO', 'THREE']);
  });

  it('is not saved over an edit made on this device while the dialog was open', async () => {
    const opened = await sync.readDeviceSyncMerge('project', 'script');
    mocks.device.content = doc('ONE', 'two', 'typed meanwhile');
    const failure = await sync.resolveDeviceSyncIssue('project', 'script', 'merged', doc('ONE', 'TWO'), opened.cloudRevision)
      .catch(error => error);
    expect(outdatedMergeCopies(failure)?.device).toEqual(doc('ONE', 'two', 'typed meanwhile'));
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(lines(mocks.device.content)).toEqual(['ONE', 'two', 'typed meanwhile']);
  });

  it('comes back rebuilt when the cloud moves between the check and the upload', async () => {
    const opened = await sync.readDeviceSyncMerge('project', 'script');
    mocks.upload.mockImplementationOnce(async () => {
      mocks.cloud.content = doc('one', 'TWO', 'late');
      mocks.cloud.revision = 'r2';
      throw new mocks.ApiError(412);
    });
    const failure = await sync.resolveDeviceSyncIssue('project', 'script', 'merged', doc('ONE', 'TWO'), opened.cloudRevision)
      .catch(error => error);
    expect(outdatedMergeCopies(failure)).toMatchObject({
      cloud: doc('one', 'TWO', 'late'), device: doc('ONE', 'TWO'), cloudRevision: 'r2',
    });
    // The merge stays on this device; nothing else is lost.
    expect(lines(mocks.device.content)).toEqual(['ONE', 'TWO']);
  });

  it('is saved on the revision it was built on when nothing moved', async () => {
    const opened = await sync.readDeviceSyncMerge('project', 'script');
    await sync.resolveDeviceSyncIssue('project', 'script', 'merged', doc('ONE', 'TWO'), opened.cloudRevision);
    expect(mocks.upload.mock.calls[0][3]).toBe('r1');
    expect(lines(mocks.cloud.content)).toEqual(['ONE', 'TWO']);
  });
});

describe('project sync status', () => {
  it('forgets the base of a screenplay deleted from both sides', async () => {
    const { api } = await import('./api');
    const { cloudApi } = await import('./cloudApi');
    const { forgetScriptBase } = await import('./deviceSyncStore');
    vi.mocked(api.listScripts).mockResolvedValueOnce([]);
    vi.mocked(cloudApi.listScripts).mockResolvedValueOnce([]);

    await pass();

    expect(forgetScriptBase).toHaveBeenCalledWith(binding, 'script');
    expect(sync.deviceSyncStatus('project')?.state).toBe('synced');
  });

  it('keeps the last successful timestamp and retries pending extras on the next pass', async () => {
    const { syncProjectExtras } = await import('./deviceProjectExtras');
    const { updateBinding } = await import('./deviceSyncStore');
    vi.mocked(updateBinding).mockClear();
    vi.mocked(syncProjectExtras).mockClear().mockResolvedValueOnce({ pending: ['assets'], synced: ['details', 'locations'] });

    await pass();
    expect(sync.deviceSyncStatus('project')).toMatchObject({ state: 'pending', pendingExtras: ['assets'], lastSynced: 0 });
    expect(updateBinding).not.toHaveBeenCalled();

    await pass();
    expect(sync.deviceSyncStatus('project')).toMatchObject({ state: 'synced', pendingExtras: [] });
    expect(updateBinding).toHaveBeenCalledWith(binding, expect.any(Number));
    // Each part that synced is fresh for two minutes, so the next pass skips it.
    await pass();
    const fresh = vi.mocked(syncProjectExtras).mock.calls.at(-1)![4]!;
    expect((['details', 'locations', 'assets'] as const).map(part => fresh(part))).toEqual([true, true, true]);
  });

  it.each(['device', 'cloud'] as const)('retries a rename made on the %s after a failed write', async side => {
    const { api } = await import('./api');
    const { cloudApi } = await import('./cloudApi');
    const { rememberBaseTitle, updateBinding } = await import('./deviceSyncStore');
    // The screenplay body already matches the stored base on both sides.
    mocks.device.updated_at = 'd0';
    mocks.cloud.updated_at = 'c0';
    const renamed = { ...meta(side === 'device' ? 'd0' : 'c0'), title: 'New title' };
    const destination = side === 'device' ? cloudApi : api;
    const listRenamed = vi.mocked(side === 'device' ? api.listScripts : cloudApi.listScripts);
    listRenamed.mockResolvedValueOnce([renamed]);
    const write = vi.mocked(destination.saveScript);
    write.mockClear().mockRejectedValueOnce(new Error('offline'));
    vi.mocked(rememberBaseTitle).mockClear();
    vi.mocked(updateBinding).mockClear();

    await pass();
    expect(write).toHaveBeenCalledTimes(1);
    expect(sync.deviceSyncStatus('project')).toMatchObject({ state: 'pending', lastSynced: 0, issues: [] });
    expect(rememberBaseTitle).not.toHaveBeenCalled();
    expect(updateBinding).not.toHaveBeenCalled();

    // Not before its back-off is over: a write that just failed waits 30 seconds.
    listRenamed.mockResolvedValueOnce([renamed]);
    await pass();
    expect(write).toHaveBeenCalledTimes(1);
    expect(sync.deviceSyncStatus('project')?.items).toMatchObject([{ item: 'title:script', attempts: 1 }]);

    await vi.advanceTimersByTimeAsync(30_000);
    listRenamed.mockResolvedValueOnce([renamed]);
    await pass();
    expect(write).toHaveBeenCalledTimes(2);
    expect(rememberBaseTitle).toHaveBeenCalledWith(binding, 'script', 'New title');
    expect(sync.deviceSyncStatus('project')?.state).toBe('synced');
  });

  it('keeps screenplay conflicts visible alongside pending project data', async () => {
    const { syncProjectExtras } = await import('./deviceProjectExtras');
    vi.mocked(syncProjectExtras).mockResolvedValueOnce({ pending: ['locations'], synced: ['details', 'assets'] });
    mocks.cloud.content = doc('one!', 'two');
    await pass();
    expect(sync.deviceSyncStatus('project')).toMatchObject({
      state: 'conflict', issues: [{ id: 'script', kind: 'conflict' }], pendingExtras: ['locations'],
    });
  });
});

describe('items that keep failing', () => {
  it('stops retrying a screenplay the cloud refuses for good, and lists it for a decision', async () => {
    mocks.upload.mockReset().mockRejectedValue(new mocks.ApiError(402));
    mocks.cloud.revision = 'r0'; // the cloud has not moved: this device's change is uploaded
    mocks.cloud.content = mocks.base;
    await pass();
    expect(sync.deviceSyncStatus('project')).toMatchObject({
      state: 'problem', issues: [], items: [{ item: 'script:script', kind: 'script', label: 'Pilot', attempts: 5, problem: 'fileLimit' }],
    });
    expect(sync.syncItemsNeedingDecision()).toMatchObject([{ projectId: 'project', projectName: 'Film', record: { item: 'script:script' } }]);

    await vi.advanceTimersByTimeAsync(3_600_000);
    await pass();
    expect(mocks.upload).toHaveBeenCalledTimes(1);
  });

  it('keeps counting across a restart, and starts over when the writer retries', async () => {
    mocks.upload.mockReset().mockRejectedValue(new mocks.ApiError(503));
    mocks.cloud.revision = 'r0';
    mocks.cloud.content = mocks.base;
    await pass();
    expect(mocks.attempts.get('script:script')).toMatchObject({ attempts: 1 });
    // A new session reads the count back rather than starting at zero.
    vi.resetModules();
    sync = await import('./deviceProjectSync');
    await vi.advanceTimersByTimeAsync(30_000);
    await pass();
    expect(mocks.attempts.get('script:script')).toMatchObject({ attempts: 2 });

    await sync.retrySyncItem('project', 'script:script');
    expect(mocks.attempts.has('script:script')).toBe(false);
    mocks.upload.mockReset().mockImplementation(async (_p: string, _i: string, content: Content) => {
      mocks.cloud.content = content;
      mocks.cloud.revision = 'r1';
      return remote();
    });
    await pass();
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(sync.deviceSyncStatus('project')).toMatchObject({ state: 'synced', items: [] });
  });

  it.each(['device', 'cloud'] as const)('settles a title by keeping the %s name', async side => {
    const { api } = await import('./api');
    const { cloudApi } = await import('./cloudApi');
    vi.mocked(cloudApi.listScripts).mockResolvedValueOnce([{ ...meta('c1'), title: 'Cloud title' }]);
    vi.mocked(api.saveScript).mockClear();
    vi.mocked(cloudApi.saveScript).mockClear();
    mocks.attempts.set('title:script', { item: 'title:script', kind: 'title', label: 'Pilot', attempts: 5, last_try: 0, next_try: 0, problem: 'refused', kept: 0 });
    await sync.keepSyncItemSide('project', 'title:script', side);
    if (side === 'device') expect(cloudApi.saveScript).toHaveBeenCalledWith('sync-binding', 'script', { title: 'Pilot' }, expect.anything());
    else expect(api.saveScript).toHaveBeenCalledWith('project', 'script', { title: 'Cloud title', skipFileSync: true });
    expect(mocks.attempts.has('title:script')).toBe(false);
  });

  const stuck = (item: string, extra: Record<string, unknown> = {}) => mocks.attempts.set(item, {
    item, kind: item.split(':')[0], label: 'Pilot', attempts: 5, last_try: 0, next_try: 0, problem: 'quota', kept: 0, ...extra,
  });

  it('leaves a screenplay kept on this device alone, and the project reads as synced', async () => {
    stuck('script:script', { kept: 1 });
    await pass();
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(sync.deviceSyncStatus('project')).toMatchObject({ state: 'synced' });
    expect(sync.syncItemsNeedingDecision()).toEqual([]);
    // Syncing it again clears the choice.
    await sync.retrySyncItem('project', 'script:script');
    expect(mocks.attempts.has('script:script')).toBe(false);
  });

  it('drops the issue of a screenplay deleted from both sides', async () => {
    stuck('script:gone');
    stuck('title:gone');
    await pass();
    expect(mocks.attempts.has('script:gone')).toBe(false);
    expect(mocks.attempts.has('title:gone')).toBe(false);
  });

  it('counts only the signed-in account\'s items, and forgets a deleted project\'s', async () => {
    mocks.upload.mockReset().mockRejectedValue(new mocks.ApiError(402));
    mocks.cloud.revision = 'r0';
    mocks.cloud.content = mocks.base;
    await pass();
    expect(sync.syncItemsNeedingDecision()).toHaveLength(1);
    mocks.scopeKey = 'another-account';
    expect(sync.syncItemsNeedingDecision()).toEqual([]);
    mocks.scopeKey = 'scope';
    sync.forgetDeviceSyncStatus('project');
    expect(sync.syncItemsNeedingDecision()).toEqual([]);
    expect(sync.deviceSyncStatus('project')).toBeNull();
  });

  it('saves no cloud copy when keeping this device\'s screenplay fails to upload', async () => {
    const { api } = await import('./api');
    vi.mocked(api.createScript).mockClear();
    mocks.upload.mockReset().mockRejectedValue(new mocks.ApiError(402));
    await expect(sync.resolveDeviceSyncIssue('project', 'script', 'device')).rejects.toThrow();
    await expect(sync.resolveDeviceSyncIssue('project', 'script', 'device')).rejects.toThrow();
    expect(api.createScript).not.toHaveBeenCalled();
    // Once the upload goes through, the cloud's text is kept as a screenplay of its own.
    mocks.upload.mockReset().mockImplementation(async (_p: string, _i: string, content: Content) => {
      mocks.cloud.content = content;
      return remote();
    });
    await sync.resolveDeviceSyncIssue('project', 'script', 'device');
    expect(api.createScript).toHaveBeenCalledTimes(1);
  });

  it('says so when the item to leave out is already settled', async () => {
    await expect(sync.leaveOutSyncItem('project', 'upload:none')).rejects.toBeInstanceOf(sync.DeviceSyncMessage);
  });

  it('drops a title issue once either copy of the screenplay is gone, and a body issue once this device\'s is', async () => {
    const { api } = await import('./api');
    stuck('title:script', { attempts: 4, next_try: Number.MAX_SAFE_INTEGER, problem: 'network' });
    stuck('script:script', { kept: 1 });
    vi.mocked(api.listScripts).mockResolvedValueOnce([]); // deleted on this device, still in the cloud
    await pass();
    expect(mocks.attempts.has('title:script')).toBe(false);
    expect(mocks.attempts.has('script:script')).toBe(false);
  });

  it.each([{ kept: 1 }, { kept: 0 }])('does not sync a screenplay on opening it while it is kept or waits for a decision (%o)', async extra => {
    stuck('script:script', extra);
    await sync.refreshDeviceScript('project', 'script');
    expect(mocks.getScript).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.pull).not.toHaveBeenCalled();
  });

  it('does not keep another account\'s item on this device', async () => {
    stuck('upload:pic');
    mocks.scopeKey = 'another-account';
    await expect(sync.leaveOutSyncItem('project', 'upload:pic')).rejects.toBeInstanceOf(sync.DeviceSyncMessage);
    expect(mocks.attempts.get('upload:pic')).toMatchObject({ kept: 0 });
  });

  describe('a screenplay only in the cloud that cannot be brought onto this device', () => {
    let restore: () => void = () => {};
    beforeEach(async () => {
      const { api } = await import('./api');
      const store = await import('./deviceSyncStore');
      const bases = vi.mocked(store.readScriptBases).getMockImplementation();
      const scripts = vi.mocked(api.listScripts).getMockImplementation();
      restore = () => {
        vi.mocked(store.readScriptBases).mockImplementation(bases!);
        vi.mocked(api.listScripts).mockImplementation(scripts!);
      };
      vi.mocked(store.readScriptBases).mockResolvedValue([]); // never synced here
      vi.mocked(api.listScripts).mockResolvedValue([]);
      mocks.device.content = null;
    });
    afterEach(() => restore());

    it('keeps counting a refused pull until it needs a decision, rather than trying every pass', async () => {
      mocks.getScript.mockReset().mockRejectedValue(new mocks.ApiError(403));
      for (let pass_ = 0; pass_ < 6; pass_++) {
        await pass();
        await vi.advanceTimersByTimeAsync(600_000);
      }
      expect(mocks.getScript).toHaveBeenCalledTimes(5);
      expect(mocks.attempts.get('script:script')).toMatchObject({ attempts: 5, problem: 'refused', next_try: 0 });
      expect(sync.deviceSyncStatus('project')).toMatchObject({ state: 'problem', items: [{ item: 'script:script' }] });
    });

    it('counts a pull that fails on this device (a full disk) as a local failure', async () => {
      mocks.pull.mockReset().mockRejectedValue(new Error('No space left on device'));
      await pass();
      expect(mocks.attempts.get('script:script')).toMatchObject({ attempts: 1, problem: 'local' });
    });
  });

  it('drops the count of a screenplay deleted on this device that was synced before', async () => {
    const { api } = await import('./api');
    stuck('script:script', { attempts: 2, next_try: Number.MAX_SAFE_INTEGER, problem: 'refused' });
    vi.mocked(api.listScripts).mockResolvedValueOnce([]); // the base says it was here
    await pass();
    expect(mocks.attempts.has('script:script')).toBe(false);
  });

  it('lists a screenplay refused because the cloud storage is full as an item, never as an issue', async () => {
    mocks.upload.mockReset().mockRejectedValue(new mocks.ApiError(402, { detail: { error: 'quota_exceeded', kind: 'storage' } }));
    mocks.cloud.revision = 'r0';
    mocks.cloud.content = mocks.base;
    await pass();
    expect(sync.deviceSyncStatus('project')).toMatchObject({
      state: 'problem', issues: [], items: [{ item: 'script:script', attempts: 5, problem: 'quota' }],
    });
  });

  it('asks at once about a screenplay whose cloud copy is edited in a live session', async () => {
    mocks.upload.mockReset().mockRejectedValue(new mocks.ApiError(409, { detail: { error: 'script_is_live' } }));
    mocks.cloud.revision = 'r0';
    mocks.cloud.content = mocks.base;
    await pass();
    expect(sync.deviceSyncStatus('project')).toMatchObject({
      state: 'problem', issues: [], items: [{ item: 'script:script', attempts: 5, problem: 'live', next_try: 0 }],
    });
  });

  describe('while the account\'s email is not verified', () => {
    const unverified = () => new mocks.ApiError(403, { detail: { error: 'email_not_verified' } });
    const uploads = () => mocks.upload.mockReset().mockImplementation(async (_p: string, _i: string, content: Content) => {
      mocks.cloud.content = content;
      mocks.cloud.revision = 'r1';
      return remote();
    });

    it('waits, and never asks the writer to decide', async () => {
      mocks.upload.mockReset().mockRejectedValue(unverified());
      mocks.cloud.revision = 'r0';
      mocks.cloud.content = mocks.base;
      for (let i = 0; i < 8; i += 1) {
        await vi.advanceTimersByTimeAsync(600_000);
        await pass();
      }
      expect(mocks.attempts.get('script:script')).toMatchObject({ attempts: 4, problem: 'unverified' });
      // The project says what it waits for, so the writer verifies rather than checks the network.
      expect(sync.deviceSyncStatus('project')).toMatchObject({ state: 'pending', attention: 'unverified' });
      expect(sync.syncItemsNeedingDecision()).toEqual([]);

      uploads();
      await vi.advanceTimersByTimeAsync(600_000);
      await pass();
      expect(sync.deviceSyncStatus('project')).toMatchObject({ state: 'synced', attention: null });
    });

    it('waits when the project itself cannot be created in the cloud yet', async () => {
      const { cloudApi } = await import('./cloudApi');
      const { readBinding, activeBindings } = await import('./deviceSyncStore');
      const unpublished = { ...binding, published: 0 };
      vi.mocked(activeBindings).mockResolvedValueOnce([unpublished]);
      vi.mocked(readBinding).mockResolvedValue(unpublished);
      vi.mocked(cloudApi.ensureDeviceProject).mockRejectedValueOnce(unverified());
      await pass();
      expect(sync.deviceSyncStatus('project')).toMatchObject({ state: 'pending', attention: 'unverified' });
      vi.mocked(readBinding).mockResolvedValue(binding);
    });

    it('tries again at once, from zero, when the email is verified', async () => {
      // Stopped before this fix, or waiting out a retry: both go now. A kept item stays kept.
      mocks.attempts.set('script:script', {
        item: 'script:script', kind: 'script', label: 'Pilot', attempts: 5, last_try: 0, next_try: 0, problem: 'refused', kept: 0,
      });
      mocks.attempts.set('upload:a1', {
        item: 'upload:a1', kind: 'upload', label: 'a1.png', attempts: 4, last_try: Date.now(), next_try: Date.now() + 480_000, problem: 'unverified', kept: 0,
      });
      mocks.attempts.set('upload:a2', {
        item: 'upload:a2', kind: 'upload', label: 'a2.png', attempts: 5, last_try: 0, next_try: 0, problem: 'refused', kept: 1,
      });
      mocks.cloud.revision = 'r0';
      mocks.cloud.content = mocks.base;
      uploads();
      sync.startDeviceProjectSync();
      const listener = mocks.subscribe.mock.calls.at(-1)![0] as (state: unknown, previous: unknown) => void;
      const user = { id: 'u1', email: 'writer@example.invalid', displayName: 'Writer' };
      listener(
        { collabAuth: { accessToken: 't', user: { ...user, emailVerified: true } } },
        { collabAuth: { accessToken: 't', user: { ...user, emailVerified: false } } },
      );
      await vi.advanceTimersByTimeAsync(800);
      expect(mocks.attempts.has('script:script')).toBe(false);
      expect(mocks.attempts.has('upload:a1')).toBe(false);
      expect(mocks.attempts.get('upload:a2')).toMatchObject({ kept: 1 });
      expect(mocks.upload).toHaveBeenCalledTimes(1);
    });
  });

  it('keeps retrying while the cloud cannot say whether the screenplay is live', async () => {
    mocks.upload.mockReset().mockRejectedValue(new mocks.ApiError(503, { detail: { error: 'sharing_unavailable' } }));
    mocks.cloud.revision = 'r0';
    mocks.cloud.content = mocks.base;
    await pass();
    expect(mocks.attempts.get('script:script')).toMatchObject({ attempts: 1, problem: 'network' });
    expect(sync.deviceSyncStatus('project')).toMatchObject({ state: 'pending' });
  });
});
