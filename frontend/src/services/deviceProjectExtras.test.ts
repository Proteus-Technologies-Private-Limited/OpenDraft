import { describe, expect, it, vi } from 'vitest';

vi.mock('./api', () => ({
  api: {},
  quotaKind: (error: { status?: number; body?: { detail?: { kind?: string } } }) => (error?.status !== 402 ? null
    : error.body?.detail?.kind === 'storage' || error.body?.detail?.kind === 'upload' ? error.body.detail.kind : 'files'),
  ApiError: class extends Error {
    status: number;
    constructor(status: number) { super(String(status)); this.status = status; }
  },
}));
vi.mock('./cloudApi', () => ({ cloudApi: {}, CloudUnreachable: class extends Error {} }));
vi.mock('./deviceSyncStore', () => ({}));

const { heldBy, mergeDetails, keepProjectPart, mergeLocationLists, projectDetails, syncProjectExtras } = await import('./deviceProjectExtras');
const { ApiError } = await import('./api') as unknown as { ApiError: new (status: number) => Error };
const { MAX_SYNC_ATTEMPTS, SyncAttempts } = await import('./syncAttempts');
const { sanitizeLocations } = await import('../utils/locationData');
const { CloudUnreachable } = await import('./cloudApi');

/** A pass's failure counts, held in memory, on a clock the test moves. */
function tracker(clock = { now: 1_000_000 }) {
  const saved = new Map<string, import('./syncAttempts').SyncAttempt>();
  const attempts = new SyncAttempts([], async record => { saved.set(record.item, record); },
    async item => { saved.delete(item); }, () => clock.now);
  return { attempts, saved, clock };
}

const loc = (id: string, notes = '') => ({ id, name: id.toUpperCase(), notes }) as never;

describe('project details', () => {
  it('leaves device-only properties out', () => {
    const details = projectDetails({ name: 'A', color: '', properties: { logline: 'x', folder_path: '/tmp' } as never });
    expect(details).toEqual({ name: 'A', color: '', 'p.logline': 'x' });
  });

  it('takes a change from either side, and this device on a clash', () => {
    const base = { name: 'Film', 'p.logline': 'old', 'p.genre': 'drama' };
    const device = { name: 'Film', 'p.logline': 'mine', 'p.genre': 'comedy' };
    const cloud = { name: 'Film 2', 'p.logline': 'theirs', 'p.genre': 'drama' };
    expect(mergeDetails(base, device, cloud)).toEqual({ name: 'Film 2', 'p.logline': 'mine', 'p.genre': 'comedy' });
  });

  it('fills blanks from the cloud on the first pass', () => {
    expect(mergeDetails(null, { name: 'Film', 'p.logline': '' }, { name: 'Film', 'p.logline': 'from cloud' }))
      .toEqual({ name: 'Film', 'p.logline': 'from cloud' });
  });

  const ideas = (...ids: string[]) => ids.map(id => ({ id, text: id }));
  const ids = (details: Record<string, unknown>) => (details['p.ideas'] as Array<{ id: string }>).map(i => i.id).sort();

  it('keeps the ideas added on each side, and a deletion', () => {
    const merged = mergeDetails({ 'p.ideas': ideas('a', 'b') }, { 'p.ideas': ideas('a', 'b', 'phone') }, { 'p.ideas': ideas('b', 'desk') });
    expect(ids(merged)).toEqual(['b', 'desk', 'phone']);
  });

  it('keeps every idea on the first pass', () => {
    expect(ids(mergeDetails(null, { 'p.ideas': ideas('a') }, { 'p.ideas': ideas('b') }))).toEqual(['a', 'b']);
    const room = mergeDetails(null, { 'p.room_notes': ideas('a') }, { 'p.room_notes': ideas('b') });
    expect(room['p.room_notes']).toHaveLength(2);
  });

  it('keeps both sides of a room session changed on both', () => {
    const step = (id: string, more = {}) => ({ id, text: id, who: '', due: '', script_id: '', done: false, ...more });
    const session = (more = {}) => ({ id: 'r', date: '2027-01-04', title: '', present: 'Ana', script_ids: ['e1'], notes: 'Cold open', steps: [step('a'), step('b')], ...more });
    const merge = (base: object | null, device: object[], cloud: object[]) =>
      mergeDetails(base && { 'p.room_notes': [base] }, { 'p.room_notes': device }, { 'p.room_notes': cloud })['p.room_notes'];
    const here = session({ title: 'Break ep 2', notes: 'Cold open\n\nFrom here', script_ids: ['e1', 'e2'], steps: [step('a', { done: true }), step('here')] });
    const there = session({ present: 'Ana, Ben', notes: 'Cold open, from there', script_ids: [], steps: [step('a', { who: 'Ben' }), step('b'), step('there')] });
    expect(merge(session(), [here], [there])).toEqual([session({
      title: 'Break ep 2', present: 'Ana, Ben', script_ids: ['e2'], notes: 'Cold open, from there\n\nFrom here',
      steps: [step('a', { done: true, who: 'Ben' }), step('here'), step('there')],
    })]);
    // The first pass has nothing to compare with, and keeps everything.
    expect(merge(null, [here], [there])).toMatchObject([{ title: 'Break ep 2', script_ids: ['e1', 'e2'], notes: 'Cold open, from there\n\nCold open\n\nFrom here' }]);
    // Deleted on one side while the other wrote in it.
    expect(merge(session(), [], [there])).toEqual([there]);
    expect(merge(session(), [here], [])).toEqual([here]);
    expect(merge(session(), [], [session()])).toEqual([]);
  });

  it('leaves the ideas out for a server that keeps none, and sends them once it can', () => {
    const device = { name: 'Film', 'p.ideas': ideas('a') };
    expect(heldBy({ name: 'Film' }, device)).toEqual({ name: 'Film' });
    expect(ids(mergeDetails({ name: 'Film' }, device, { 'p.ideas': [] }))).toEqual(['a']);
  });
});

describe('the shared Story Bible', () => {
  const bible = (...entries: Array<[string, string]>) => ({ 'p.story_bible': entries.map(([id, name]) => ({ id, name })) });

  it('merges entry by entry', () => {
    const merged = mergeDetails(bible(['a', 'Ring'], ['b', 'Quay']), bible(['a', 'The Ring'], ['b', 'Quay']), bible(['a', 'Ring'], ['b', 'Quay'], ['c', 'Guild']));
    expect(merged).toEqual(bible(['a', 'The Ring'], ['b', 'Quay'], ['c', 'Guild']));
  });

  it('is left out of the merge with a server that does not keep one, so its silence deletes nothing', () => {
    const device = { name: 'Film', ...bible(['a', 'Ring']) };
    expect(heldBy({ name: 'Film' }, device)).toEqual({ name: 'Film' });
    expect(heldBy({ name: 'Film', 'p.story_bible': [] }, device)).toEqual(device);
  });
});

describe('the series pitch', () => {
  const device = { name: 'Show', 'p.series_world': 'A drowned city.', 'p.series_tone': 'Warm.', 'p.series_season_one': 'The tide is late.', 'p.series_later_seasons': 'The coast.' };
  const empty = { name: 'Show', 'p.series_world': '', 'p.series_tone': '', 'p.series_season_one': '', 'p.series_later_seasons': '' };

  it('survives a server too old to keep it, and goes up once that server is upgraded', () => {
    const old = { name: 'Show' };
    const agreed = mergeDetails(null, heldBy(old, device), old);
    expect(agreed).toEqual(old);
    expect(heldBy(empty, device)).toEqual(device);
    expect(mergeDetails(agreed, heldBy(empty, device), empty)).toEqual(device);
  });

  it('still takes a page cleared in the cloud', () => {
    expect(mergeDetails(device, device, { ...device, 'p.series_tone': '' })['p.series_tone']).toBe('');
  });
});

describe('the Season Board', () => {
  const board = (...cells: Array<[string, string]>) => ({ 'p.season_board': cells.map(([id, text]) => ({ id, kind: 'beat', text })) });

  it('keeps cells filled in on both sides, even in one episode', () => {
    expect(mergeDetails(board(['e1:a', 'old']), board(['e1:a', 'old'], ['e1:b', 'here']), board(['e1:a', 'cloud'])))
      .toEqual(board(['e1:a', 'cloud'], ['e1:b', 'here']));
    expect(mergeDetails(null, board(['e1:a', 'here']), board(['e2:a', 'cloud']))['p.season_board']).toHaveLength(2);
  });

  it('keeps an order changed in the cloud while a cell was filled in here', () => {
    const list = (...ids: string[]) => ids.map((id) => ({ id, kind: 'episode', title: id }));
    const cell = { id: 'one:a', kind: 'beat', text: 'Rain' };
    const merged = (base: unknown[], device: unknown[], cloud: unknown[]) =>
      (mergeDetails({ 'p.season_board': base }, { 'p.season_board': device }, { 'p.season_board': cloud })['p.season_board'] as { id: string }[]).map((i) => i.id);
    const old = list('one', 'two', 'three');
    expect(merged(old, [...old, cell], list('three', 'one', 'two'))).toEqual(['three', 'one:a', 'one', 'two']); // a cell's own place means nothing
    // An episode added or deleted here keeps its place, or stays deleted.
    expect(merged(old, list('one', 'new', 'two', 'three'), list('three', 'two', 'one'))).toEqual(['three', 'two', 'one', 'new']);
    expect(merged(old, list('one', 'three'), list('three', 'two', 'one'))).toEqual(['three', 'one']);
    // Reordered here, or on both sides: this device's order.
    expect(merged(old, list('two', 'one', 'three'), [...old, cell])).toEqual(['two', 'one', 'three', 'one:a']);
    expect(merged(old, list('two', 'one', 'three'), list('three', 'two', 'one'))).toEqual(['two', 'one', 'three']);
  });

  it('stays on the device while the server cannot keep it', () => {
    expect(heldBy({ name: 'Film' }, { name: 'Film', ...board(['e1:a', 'x']) })).toEqual({ name: 'Film' });
  });

  it('keeps the series pages when the cloud is too old to hold them', () => {
    const device = { name: 'Film', 'p.series_tone': 'Warm.', 'p.series_formula': 'A leap, a problem.' };
    expect(heldBy({ name: 'Film' }, device)).toEqual({ name: 'Film' });
    expect(heldBy({ name: 'Film', 'p.series_tone': '', 'p.series_formula': '' }, device)).toEqual(device);
  });
});

describe('location lists', () => {
  it('merges by id: additions from both, edits from either, a deletion kept', () => {
    const base = [loc('a'), loc('b')];
    const device = [loc('a', 'edited here'), loc('c')];
    const cloud = [loc('a'), loc('b'), loc('d')];
    expect(mergeLocationLists(base, device, cloud).map(l => [l.id, l.notes])).toEqual([
      // A record only the cloud has goes in after the one before it there.
      ['a', 'edited here'], ['d', ''], ['c', ''],
    ]);
  });

  it('unions both lists on the first pass', () => {
    expect(mergeLocationLists(null, [loc('a')], [loc('b')]).map(l => l.id)).toEqual(['a', 'b']);
  });
});

describe('syncing project details', () => {
  const project = (properties: Record<string, unknown>, name = 'Film') =>
    ({ id: 'project', name, color: '', properties: { folder_path: '/linked', ...properties } }) as never;

  it('keeps an edit made here while the pass ran, and merges the cloud\'s change over it', async () => {
    const { api } = await import('./api') as unknown as { api: Record<string, unknown> };
    const { cloudApi } = await import('./cloudApi') as unknown as { cloudApi: Record<string, unknown> };
    const store = await import('./deviceSyncStore') as unknown as Record<string, unknown>;
    const { syncProjectExtras } = await import('./deviceProjectExtras');
    const base = { name: 'Film', color: '', 'p.logline': 'old', 'p.genre': 'drama' };
    const reads = [project({ logline: 'old', genre: 'drama' }), project({ logline: 'old', genre: 'comedy' })];
    api.getProject = vi.fn(async () => reads.shift() ?? project({ logline: 'old', genre: 'comedy' }));
    api.updateProject = vi.fn(async () => ({}));
    api.listAssets = vi.fn(async () => []);
    const cloud = { id: 'sync-binding', name: 'Film', color: '', properties: { logline: 'from the cloud', genre: 'drama' } };
    cloudApi.getProject = vi.fn(async () => cloud);
    cloudApi.updateProject = vi.fn(async () => ({}));
    cloudApi.readLocationList = vi.fn(async () => { throw new Error('offline'); });
    store.readProjectSyncBases = vi.fn(async () => ({ details_base: JSON.stringify(base) }));
    store.rememberProjectSyncBases = vi.fn(async () => {});
    store.readDeviceLocationsRaw = vi.fn(async () => null);
    const binding = { project_id: 'project' } as never;
    const scope = { isCurrent: () => true } as never;

    expect((await syncProjectExtras(binding, scope, 'sync-binding', tracker().attempts)).pending).toEqual(['details', 'locations']);
    // Nothing to send: the cloud already holds the merge of what was read…
    expect(cloudApi.updateProject).not.toHaveBeenCalled();
    // …and this device keeps the genre changed during the pass, with the cloud's logline.
    expect(api.updateProject).toHaveBeenCalledWith('project', {
      name: 'Film', color: '', properties: { logline: 'from the cloud', genre: 'comedy', folder_path: '/linked' },
    });
    // The base is what the cloud holds, so the genre goes up on the next pass.
    expect(store.rememberProjectSyncBases).toHaveBeenCalledWith(binding, {
      details_base: JSON.stringify({ ...base, 'p.logline': 'from the cloud' }),
    });
  });

  it('writes nothing to the cloud when it changed since it was read', async () => {
    const { api } = await import('./api') as unknown as { api: Record<string, unknown> };
    const { cloudApi } = await import('./cloudApi') as unknown as { cloudApi: Record<string, unknown> };
    const store = await import('./deviceSyncStore') as unknown as Record<string, unknown>;
    const { syncProjectExtras } = await import('./deviceProjectExtras');
    api.getProject = vi.fn(async () => project({ logline: 'mine' }));
    api.updateProject = vi.fn(async () => ({}));
    const reads = [
      { id: 'sync-binding', name: 'Film', color: '', properties: { logline: 'old' } },
      { id: 'sync-binding', name: 'Film', color: '', properties: { logline: 'another device' } },
    ];
    cloudApi.getProject = vi.fn(async () => reads.shift());
    cloudApi.updateProject = vi.fn(async () => ({}));
    store.readProjectSyncBases = vi.fn(async () => ({
      details_base: JSON.stringify({ name: 'Film', color: '', 'p.logline': 'old' }),
    }));
    store.rememberProjectSyncBases = vi.fn(async () => {});
    const { pending } = await syncProjectExtras({ project_id: 'project' } as never, { isCurrent: () => true } as never,
      'sync-binding', tracker().attempts);
    expect(pending).toContain('details');
    expect(cloudApi.updateProject).not.toHaveBeenCalled();
    expect(api.updateProject).not.toHaveBeenCalled();
    expect(store.rememberProjectSyncBases).not.toHaveBeenCalledWith(expect.anything(),
      expect.objectContaining({ details_base: expect.any(String) }));
  });
});

describe('asset transfers', () => {
  it('remembers successful transfers while reporting a failed upload or download for retry', async () => {
    const { api } = await import('./api');
    const { cloudApi } = await import('./cloudApi');
    const store = await import('./deviceSyncStore');
    const { syncProjectExtras } = await import('./deviceProjectExtras');
    const asset = (id: string) => ({ id, filename: id, mime_type: 'image/png' });
    const project = { id: 'project', name: 'Film', properties: {} };
    Object.assign(api, {
      getProject: async () => project, listAssets: async () => [asset('first'), asset('second')],
      getAssetBytes: async () => new Uint8Array(), importAsset: vi.fn(),
    });
    Object.assign(cloudApi, {
      getProject: async () => project, readLocationList: async () => ({ locations: [], revision: 'r1' }),
      listAssets: async () => [asset('third')], putDeviceAsset: vi.fn().mockRejectedValueOnce(new CloudUnreachable('Failed to fetch')),
      downloadAsset: vi.fn().mockRejectedValueOnce(new CloudUnreachable('Failed to fetch')),
    });
    Object.assign(store, {
      readProjectSyncBases: async () => null, readDeviceLocationsRaw: async () => null, rememberProjectSyncBases: vi.fn(),
    });
    const binding = { project_id: 'project' } as never;
    const scope = { isCurrent: () => true } as never;
    const { attempts, saved, clock } = tracker();
    expect((await syncProjectExtras(binding, scope, 'remote', attempts)).pending).toEqual(['assets']);
    expect(store.rememberProjectSyncBases).toHaveBeenCalledWith(binding, { assets_synced: '["second"]' });
    expect(saved.get('upload:first')).toMatchObject({ attempts: 1, problem: 'network' });

    // Not tried again before the wait is over…
    vi.mocked(cloudApi.putDeviceAsset).mockClear();
    expect((await syncProjectExtras(binding, scope, 'remote', attempts)).pending).toEqual(['assets']);
    expect(cloudApi.putDeviceAsset).not.toHaveBeenCalledWith('remote', 'first', expect.anything(), expect.anything(),
      expect.anything(), expect.anything());
    expect(cloudApi.downloadAsset).toHaveBeenCalledTimes(1);
    // …and after it, the retry goes through and the count is cleared.
    clock.now += 30_000;
    expect((await syncProjectExtras(binding, scope, 'remote', attempts)).pending).toEqual([]);
    expect(saved.size).toBe(0);
  });
});

describe('failures that keep happening', () => {
  const setup = async (upload: () => Promise<unknown>, size = 10) => {
    const { api } = await import('./api');
    const { cloudApi } = await import('./cloudApi');
    const store = await import('./deviceSyncStore');
    const project = { id: 'project', name: 'Film', properties: {} };
    Object.assign(api, {
      getProject: async () => project, listAssets: async () => [{ id: 'still', filename: 'still.png', mime_type: 'image/png', size_bytes: size }],
      getAssetBytes: async () => new Uint8Array(), importAsset: vi.fn(),
    });
    Object.assign(cloudApi, {
      getProject: async () => project, readLocationList: async () => ({ locations: [], revision: 'r1' }),
      listAssets: async () => [], putDeviceAsset: vi.fn(upload), downloadAsset: vi.fn(),
    });
    Object.assign(store, {
      readProjectSyncBases: async () => null, readDeviceLocationsRaw: async () => null, rememberProjectSyncBases: vi.fn(),
    });
    const { syncProjectExtras } = await import('./deviceProjectExtras');
    return { cloudApi, run: (attempts: import('./syncAttempts').SyncAttempts) =>
      syncProjectExtras({ project_id: 'project' } as never, { isCurrent: () => true } as never, 'remote', attempts)
        .then(result => result.pending) };
  };
  it('backs off between tries and stops at the limit, asking the writer instead', async () => {
    const { cloudApi, run } = await setup(async () => { throw new ApiError(400); });
    const { attempts, saved, clock } = tracker();
    const waits = [30_000, 60_000, 120_000, 240_000];
    for (let n = 1; n <= MAX_SYNC_ATTEMPTS; n++) {
      expect(await run(attempts)).toEqual(n < MAX_SYNC_ATTEMPTS ? ['assets'] : []);
      expect(saved.get('upload:still')?.attempts).toBe(n);
      if (n < MAX_SYNC_ATTEMPTS) clock.now += waits[n - 1];
    }
    expect(cloudApi.putDeviceAsset).toHaveBeenCalledTimes(MAX_SYNC_ATTEMPTS);
    clock.now += 3_600_000;
    await run(attempts);
    expect(cloudApi.putDeviceAsset).toHaveBeenCalledTimes(MAX_SYNC_ATTEMPTS);
    expect(saved.get('upload:still')).toMatchObject({ next_try: 0, label: 'still.png' });
  });

  it.each([[402, 'fileLimit'], [413, 'tooLarge'], [415, 'fileType']] as const)(
    'goes straight to the limit when the cloud answers %i', async (status, problem) => {
      const { cloudApi, run } = await setup(async () => { throw new ApiError(status); });
      const { attempts, saved } = tracker();
      expect(await run(attempts)).toEqual([]);
      expect(saved.get('upload:still')).toMatchObject({ attempts: MAX_SYNC_ATTEMPTS, problem });
      await run(attempts);
      expect(cloudApi.putDeviceAsset).toHaveBeenCalledTimes(1);
    });

  it('does not try to send a file over the cloud limit', async () => {
    const { cloudApi, run } = await setup(async () => ({}), 60 * 1024 * 1024);
    const { attempts, saved } = tracker();
    await run(attempts);
    expect(cloudApi.putDeviceAsset).not.toHaveBeenCalled();
    expect(saved.get('upload:still')).toMatchObject({ problem: 'tooLarge', attempts: MAX_SYNC_ATTEMPTS });
  });

  it('leaves a file the writer kept on this device alone, without counting it as pending', async () => {
    const { cloudApi, run } = await setup(async () => ({}));
    const kept = { item: 'upload:still', kind: 'upload', label: 'still.png', attempts: 5, last_try: 0, next_try: 0, problem: 'quota', kept: 1 } as const;
    const attempts = new SyncAttempts([kept], async () => {}, async () => {});
    expect(await run(attempts)).toEqual([]);
    expect(cloudApi.putDeviceAsset).not.toHaveBeenCalled();
  });

  it('counts a failing part of the project on its own', async () => {
    const { api } = await import('./api');
    const { run } = await setup(async () => ({}));
    Object.assign(api, { getProject: async () => { throw new Error('offline'); } });
    const { attempts, saved } = tracker();
    expect(await run(attempts)).toEqual(['details']);
    expect(saved.get('details')).toMatchObject({ kind: 'details', attempts: 1 });
  });

  it('counts a failure to read the asset lists as one item', async () => {
    const { cloudApi, run } = await setup(async () => ({}));
    Object.assign(cloudApi, { listAssets: async () => { throw new ApiError(500); } });
    const { attempts, saved } = tracker();
    expect(await run(attempts)).toEqual(['assets']);
    expect(saved.get('assets')).toMatchObject({ kind: 'assets', attempts: 1, problem: 'network' });
  });

  it('does not list the assets again while they are fresh, unless a file retry is due', async () => {
    const { cloudApi } = await setup(async () => { throw new Error('offline'); });
    const listed = vi.fn(async () => []);
    Object.assign(cloudApi, { listAssets: listed });
    const { syncProjectExtras } = await import('./deviceProjectExtras');
    const { attempts, clock } = tracker();
    const synced = new Set<string>();
    const pass = async () => {
      const result = await syncProjectExtras({ project_id: 'project' } as never, { isCurrent: () => true } as never,
        'remote', attempts, part => synced.has(part));
      result.synced.forEach(part => synced.add(part));
      return result.pending;
    };
    expect(await pass()).toEqual(['assets']); // the upload failed and waits 30 s
    expect(listed).toHaveBeenCalledTimes(1);
    clock.now += 10_000;
    expect(await pass()).toEqual(['assets']); // still waiting: nothing is listed
    expect(listed).toHaveBeenCalledTimes(1);
    clock.now += 30_000;
    await pass(); // the retry is due
    expect(listed).toHaveBeenCalledTimes(2);
  });

  it('drops the issue of a file deleted since it failed', async () => {
    const { api } = await import('./api');
    const { run } = await setup(async () => ({}));
    Object.assign(api, { listAssets: async () => [] });
    const gone = { item: 'upload:still', kind: 'upload', label: 'still.png', attempts: 5, last_try: 0, next_try: 0, problem: 'quota', kept: 1 } as const;
    const removed: string[] = [];
    const attempts = new SyncAttempts([gone], async () => {}, async item => { removed.push(item); });
    await run(attempts);
    expect(removed).toEqual(['upload:still']);
    expect(attempts.get('upload:still')).toBeUndefined();
  });

  it('clears an upload whose reply was lost once the cloud lists the file, and stops listing every pass', async () => {
    const { cloudApi } = await setup(async () => { throw new CloudUnreachable('timed out'); });
    const inCloud: unknown[] = [];
    const listed = vi.fn(async () => inCloud);
    Object.assign(cloudApi, { listAssets: listed });
    const { syncProjectExtras } = await import('./deviceProjectExtras');
    const { attempts, saved, clock } = tracker();
    const synced = new Set<string>();
    const pass = async () => {
      const result = await syncProjectExtras({ project_id: 'project' } as never, { isCurrent: () => true } as never,
        'remote', attempts, part => synced.has(part));
      result.synced.forEach(part => synced.add(part));
      return result.pending;
    };
    await pass();
    expect(saved.get('upload:still')).toMatchObject({ attempts: 1, problem: 'network' });
    // The server had stored it after all.
    inCloud.push({ id: 'still', filename: 'still.png', mime_type: 'image/png' });
    clock.now += 30_000;
    expect(await pass()).toEqual([]);
    expect(saved.has('upload:still')).toBe(false);
    const after = listed.mock.calls.length;
    for (let n = 0; n < 5; n++) { clock.now += 30_000; await pass(); }
    // Nothing is waiting any more, so the fresh lists are not read again.
    expect(listed.mock.calls.length).toBe(after);
  });

  it('counts a failure on this device to the limit instead of holding it as the network', async () => {
    const { api } = await import('./api');
    const { run } = await setup(async () => ({}));
    Object.assign(api, { getAssetBytes: async () => { throw new Error('asset file missing'); } });
    const { attempts, saved, clock } = tracker();
    for (let n = 1; n <= MAX_SYNC_ATTEMPTS; n++) {
      await run(attempts);
      clock.now += 3_600_000;
    }
    expect(saved.get('upload:still')).toMatchObject({ problem: 'local', attempts: MAX_SYNC_ATTEMPTS });
  });

  it('keeps a location list another device wrote meanwhile as a retry, not a refusal', async () => {
    const { cloudApi, run } = await setup(async () => ({}));
    const store = await import('./deviceSyncStore');
    Object.assign(store, { readDeviceLocationsRaw: async () => JSON.stringify([loc('a')]) });
    Object.assign(cloudApi, { replaceLocationList: async () => { throw new ApiError(412); } });
    const { attempts, saved } = tracker();
    expect(await run(attempts)).toContain('locations');
    expect(saved.has('locations')).toBe(false);
  });
});


describe('action sequences and a server or an app that does not know them', () => {
  type Stored = import('./api').LocationEntry;
  type Sequences = NonNullable<Stored['map']>['sequences'];
  const fight: Sequences = [{ id: 'seq-1', name: 'Fight', events: [{ id: 'evt-1', text: 'Falls', x: 0.5, y: 0.5 }] }];
  const house = (sequences?: Sequences, notes = '', pinX = 0): Stored => sanitizeLocations([{
    id: 'loc-1', name: 'HOUSE', notes,
    map: { imageAssetId: 'a1', pins: [{ locationId: 'loc-2', x: pinX, y: 0 }], ...(sequences ? { sequences } : {}) },
  }])[0];
  const strip = (l: Stored): Stored => (l.map ? { ...l, map: { imageAssetId: l.map.imageAssetId, pins: l.map.pins } } : l);

  /** A device and a server, synced a pass at a time. */
  async function sync(first: { device: Stored[]; cloud: Stored[] }) {
    const state = { ...first, base: null as string | null, old: true, puts: 0 };
    const answer = () => ({
      // A server that knows sequences always says which there are.
      locations: state.old ? state.cloud.map(strip) : state.cloud.map(l => (l.map ? { ...l, map: { ...l.map, sequences: l.map.sequences ?? [] } } : l)),
      revision: `r${state.puts}`,
    });
    const { api } = await import('./api');
    const { cloudApi } = await import('./cloudApi');
    const project = { id: 'p', name: 'P', color: '', properties: {} };
    Object.assign(api, { getProject: async () => project, updateProject: async () => project });
    Object.assign(cloudApi, {
      getProject: async () => project, updateProject: async () => project,
      readLocationList: async () => answer(),
      replaceLocationList: async (_id: string, list: Stored[]) => {
        state.puts++;
        const before = new Map(state.cloud.map(l => [l.id, l.map?.sequences]));
        state.cloud = state.old ? list.map(strip)
          : list.map(l => (l.map ? { ...l, map: { ...l.map, sequences: l.map.sequences ?? before.get(l.id) } } : l));
        return answer();
      },
    });
    Object.assign(await import('./deviceSyncStore'), {
      readProjectSyncBases: async () => ({ locations_base: state.base }),
      readDeviceLocationsRaw: async () => JSON.stringify(state.device),
      writeDeviceLocations: async (_id: string, _raw: string, list: Stored[]) => { state.device = list; return true; },
      rememberProjectSyncBases: async (_b: unknown, bases: { locations_base?: string }) => { state.base = bases.locations_base ?? state.base; },
    });
    const binding = { project_id: 'p' } as never;
    const scope = { isCurrent: () => true } as never;
    return {
      state, binding, scope,
      pass: async () => { await syncProjectExtras(binding, scope, 'remote', tracker().attempts); },
      sequences: () => state.device[0].map?.sequences,
    };
  }

  it('keeps them on the device through repeated syncs, without sending them over and over', async () => {
    const { state, pass, sequences } = await sync({ device: [house(fight)], cloud: [] });
    for (let n = 0; n < 3; n++) { await pass(); expect(sequences()).toEqual(fight); }
    expect(state.puts).toBe(1);
  });

  it('still takes the pins and notes changed in the cloud', async () => {
    const { state, pass, sequences } = await sync({ device: [house(fight)], cloud: [house()] });
    await pass();
    state.cloud = [house(undefined, 'from the web', 0.7)];
    await pass();
    expect(state.device[0]).toMatchObject({ notes: 'from the web', map: { pins: [{ x: 0.7 }] } });
    expect(sequences()).toEqual(fight);
  });

  it('sends them up once the server can hold them', async () => {
    const { state, pass, sequences } = await sync({ device: [house(fight)], cloud: [] });
    await pass();
    state.old = false;
    await pass();
    expect(state.cloud[0].map?.sequences).toEqual(fight);
    expect(sequences()).toEqual(fight);
  });

  it('puts them back when an older version of the app wrote the list', async () => {
    const { state, pass, sequences } = await sync({ device: [house(fight)], cloud: [] });
    state.old = false;
    await pass();
    state.device = [house(undefined, 'edited in the older app')];
    await pass();
    expect(sequences()).toEqual(fight);
    expect(state.cloud[0]).toMatchObject({ notes: 'edited in the older app', map: { sequences: fight } });
  });

  it('copies the removal of the last one, either way', async () => {
    const { state, pass, sequences } = await sync({ device: [house(fight)], cloud: [] });
    state.old = false;
    await pass();
    state.device = [house([])];
    await pass();
    expect(state.cloud[0].map?.sequences).toEqual([]);
    state.device = [house(fight)];
    await pass();
    state.cloud = [house([])];
    await pass();
    expect(sequences()).toEqual([]);
  });

  it('keeps them when the writer settles a sync issue with the cloud copy', async () => {
    const { state, binding, scope, pass, sequences } = await sync({ device: [house(fight, 'here')], cloud: [house(undefined, 'there')] });
    await keepProjectPart(binding, scope, 'remote', 'locations', 'cloud');
    expect(state.device[0].notes).toBe('there');
    await pass();
    expect(sequences()).toEqual(fight);
  });
});
