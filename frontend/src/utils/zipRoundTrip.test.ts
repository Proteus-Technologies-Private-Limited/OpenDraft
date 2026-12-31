/**
 * Project zip export → import round trip.
 *
 * The bug that started this: importing an exported project produced each
 * screenplay twice, because the meta file `X.meta.json` was read as the
 * content of a second script named "X.meta". The rest guards everything else
 * the round trip used to drop — properties, colour, pin, order, images.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import JSZip from 'jszip';

const apiEvents = vi.hoisted(() => [] as Array<{ name: string; detail: unknown }>);
vi.mock('../services/api', () => {
  class ApiError extends Error {
    status: number;
    body: unknown;
    handled: boolean;
    constructor(status: number, body: unknown, message = '', handled = false) {
      super(typeof body === 'string' ? body : message);
      this.status = status; this.body = body; this.handled = handled;
    }
  }
  return {
    ApiError,
    api: {},
    dispatchApiEvent: (name: string, detail?: unknown) => { apiEvents.push({ name, detail }); },
  };
});
vi.mock('../services/scratchAssets', () => ({
  getScratchBytes: async () => null,
  getScratchMeta: async () => null,
  putScratchAssetWithId: async () => {},
}));

const cloud = vi.hoisted(() => ({
  base: 'https://cloud.example',
  calls: [] as Array<{ name: string; args: unknown[] }>,
  /** Make the named call reject with this. */
  fail: {} as Record<string, unknown>,
}));
vi.mock('../services/cloudApi', () => {
  const record = (name: string) => async (...args: unknown[]) => {
    cloud.calls.push({ name, args });
    if (cloud.fail[name]) throw cloud.fail[name];
    if (name === 'createProject') return { id: 'cloud-proj', name: args[0] };
    if (name === 'createScript') return { meta: { id: `cloud-script-${cloud.calls.length}` } };
    return {};
  };
  return {
    cloudApi: Object.fromEntries(
      ['createProject', 'updateProject', 'deleteProject', 'createScript', 'saveScript', 'putDeviceAsset', 'updateAssetTags', 'checkAdditions']
        .map((n) => [n, record(n)]),
    ),
  };
});
vi.mock('../config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../config')>()),
  getApiBase: () => cloud.base,
}));

const { ApiError, api } = await import('../services/api');
type LocationEntry = import('../services/api').LocationEntry;
const { buildProjectZip: writeArchive, scanProject, dedup } = await import('./zipExport');
const { importProjectArchive, openProjectArchive, groupScriptFiles, remapAssets, cloudZipImportClient, deviceZipImportClient, measureArchive } = await import('./zipImport');

type ExportClient = Parameters<typeof scanProject>[1];
type ImportClient = Parameters<typeof importProjectArchive>[1];
/** Read the project and write its archive, as the Export Project dialog does. */
const buildProjectZip = async (pid: string, client: ExportClient, options: { history?: boolean } = {}) =>
  writeArchive(await scanProject(pid, client), options, client);
/** Open an archive and import it, as the Import Project dialog does. */
const importProjectFromZip = async (data: ArrayBuffer, name: string, client: ImportClient) =>
  importProjectArchive(await openProjectArchive(data, name), client);
const { useSettingsStore } = await import('../stores/settingsStore');

type Script = {
  meta: {
    id: string; title: string; author: string; format: string; created_at: string; updated_at: string;
    page_count: number; size_bytes: number; color: string; pinned: boolean; sort_order: number; preview: string;
  };
  content: Record<string, unknown>;
};

/** An in-memory stand-in for local storage — just the calls the zip uses. */
function makeBackend(opts: { withAssets?: boolean } = {}) {
  const projects = new Map<string, { id: string; name: string; properties: Record<string, unknown>; color: string; pinned: boolean; sort_order: number; created_at: string; updated_at: string }>();
  const scripts = new Map<string, Script[]>();
  const assets = new Map<string, Map<string, { filename: string; bytes: Uint8Array; original_name?: string; tags?: string[] }>>();
  const locations = new Map<string, LocationEntry[]>();
  type Version = { hash: string; message: string; date: string; scripts: Array<{ script_id: string; title: string; content: Record<string, unknown> | null }> };
  const versions = new Map<string, Version[]>();
  let seq = 0;
  const id = (p: string) => `${p}-${++seq}`;

  const backend = {
    projects, scripts, assets, locations, versions,
    failRead: new Set<string>(),
    async createProject(name: string) {
      const p = { id: id('proj'), name, properties: {}, color: '', pinned: false, sort_order: 0, created_at: '', updated_at: '' };
      projects.set(p.id, p);
      scripts.set(p.id, []);
      assets.set(p.id, new Map());
      return p as never;
    },
    async getProject(pid: string) {
      const p = projects.get(pid);
      if (!p) throw new Error('no project');
      return p as never;
    },
    async updateProject(pid: string, data: { properties?: Record<string, unknown> }) {
      const p = projects.get(pid)!;
      p.properties = { ...p.properties, ...data.properties };
      return p as never;
    },
    async listAssets(pid: string) {
      return [...(assets.get(pid) ?? new Map()).entries()].map(([aid, a]) => ({ id: aid, filename: a.filename, original_name: a.original_name, tags: a.tags }));
    },
    async listLocations(pid: string) {
      return structuredClone(locations.get(pid) ?? []);
    },
    async restoreLocations(pid: string, list: LocationEntry[]) {
      locations.set(pid, structuredClone(list));
    },
    async getVersions(pid: string) {
      return [...(versions.get(pid) ?? [])].reverse().map(({ hash, message, date }) => ({ hash, short_hash: hash, message, date }));
    },
    async getVersionScripts(pid: string, hash: string) {
      return structuredClone(versions.get(pid)!.find((v) => v.hash === hash)!.scripts);
    },
    async importVersion(pid: string, v: Omit<Version, 'hash'>) {
      if (!versions.has(pid)) versions.set(pid, []);
      versions.get(pid)!.push({ hash: id('v'), ...structuredClone(v) });
    },
    async deleteProject(pid: string) {
      projects.delete(pid);
      scripts.delete(pid);
    },
    async listScripts(pid: string) {
      return scripts.get(pid)!.map((s) => s.meta) as never;
    },
    async getScript(pid: string, sid: string) {
      if (backend.failRead.has(sid)) throw new Error('disk error');
      const s = scripts.get(pid)!.find((x) => x.meta.id === sid);
      if (!s) throw new Error('no script');
      return structuredClone(s) as never;
    },
    async createScript(pid: string, data: { title: string; content?: unknown; format?: string }) {
      const s: Script = {
        meta: {
          id: id('script'), title: data.title, author: '', format: data.format ?? 'screenplay',
          created_at: '', updated_at: '', page_count: 1, size_bytes: 0, color: '', pinned: false, sort_order: 0, preview: '',
        },
        content: (data.content as Record<string, unknown>) ?? {},
      };
      scripts.get(pid)!.push(s);
      return structuredClone(s) as never;
    },
    async saveScript(pid: string, sid: string, data: { color?: string; pinned?: boolean; sort_order?: number }) {
      const s = scripts.get(pid)!.find((x) => x.meta.id === sid)!;
      Object.assign(s.meta, data);
      return structuredClone(s) as never;
    },
    ...(opts.withAssets === false ? {} : {
      async getAssetBytes(pid: string, aid: string) {
        const a = assets.get(pid)?.get(aid);
        if (!a) throw new Error(`Asset not found: ${aid}`);
        return a.bytes;
      },
      async importAsset(pid: string, a: { id: string; filename: string; mime_type: string; bytes: Uint8Array; original_name?: string; tags?: string[] }) {
        // Like SQLite's assets table: an id is unique across every project.
        for (const [otherPid, map] of assets) {
          if (otherPid !== pid && map.has(a.id)) throw new Error('UNIQUE constraint failed: assets.id');
        }
        // Like local storage: the file is named by its id, not the name it came with.
        const stored = `${a.id}${/\.[A-Za-z0-9]+$/.exec(a.filename)?.[0] ?? ''}`;
        assets.get(pid)!.set(a.id, { filename: stored, bytes: a.bytes, original_name: a.original_name ?? a.filename, tags: a.tags });
        return stored;
      },
    }),
  };
  return backend;
}

const doc = (text: string, extra: Record<string, unknown>[] = []) => ({
  type: 'doc',
  content: [{ type: 'action', content: [{ type: 'text', text }] }, ...extra],
  _notes: [{ id: 'n1', text: `note for ${text}` }],
});

async function seedProject(backend: ReturnType<typeof makeBackend>) {
  const p = await backend.createProject('My Feature');
  await backend.updateProject((p as { id: string }).id, { properties: { logline: 'A writer fights a zip file.', dictionary_words: ['Zorg'] } });
  const pid = (p as { id: string }).id;
  const imageNode = { type: 'image', attrs: { assetId: 'asset-1', projectId: pid, filename: 'poster.png' } };
  backend.assets.get(pid)!.set('asset-1', { filename: 'poster.png', bytes: new Uint8Array([137, 80, 78, 71]) });

  const add = async (title: string, color: string, pinned: boolean, sort_order: number, extra: Record<string, unknown>[] = []) => {
    const s = await backend.createScript(pid, { title, content: doc(title, extra) }) as unknown as Script;
    await backend.saveScript(pid, s.meta.id, { color, pinned, sort_order });
    return s.meta.id;
  };
  // Created out of order on purpose: sort_order, not creation order, is the list order.
  await add('Act Two', '#00f', false, 1);
  await add('Act One', '#f00', true, 0, [imageNode]);
  await add('Act Three', '', false, 2);
  return pid;
}

async function roundTrip(source: ReturnType<typeof makeBackend>, pid: string, target = makeBackend()) {
  const { data } = await buildProjectZip(pid, source);
  const result = await importProjectFromZip(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, 'fallback.zip', target);
  return { result, target, data };
}

describe('project zip round trip', () => {
  let source: ReturnType<typeof makeBackend>;
  let pid: string;
  beforeEach(async () => {
    source = makeBackend();
    pid = await seedProject(source);
  });

  it('imports each script once — no "X.meta" duplicates', async () => {
    const { result, target } = await roundTrip(source, pid);
    const titles = target.scripts.get(result.projectId)!.map((s) => s.meta.title);
    expect(titles).toHaveLength(3);
    expect(titles.some((t) => t.endsWith('.meta'))).toBe(false);
    expect(result.imported).toBe(3);
    expect(result.failed).toEqual([]);
  });

  it('brings back a script called "X.meta" beside one called "X"', async () => {
    await source.createScript(pid, { title: 'Act One.meta', content: doc('Act One.meta') });
    const { result, target } = await roundTrip(source, pid);
    const scripts = target.scripts.get(result.projectId)!;
    expect(scripts.map((s) => s.meta.title).sort()).toEqual(['Act One', 'Act One.meta', 'Act Three', 'Act Two']);
    const text = (title: string) => JSON.stringify(scripts.find((s) => s.meta.title === title)!.content);
    expect(text('Act One')).toContain('"text":"Act One"');
    expect(text('Act One.meta')).toContain('"text":"Act One.meta"');
    const actOne = scripts.find((s) => s.meta.title === 'Act One')!.meta;
    expect([actOne.color, actOne.pinned]).toEqual(['#f00', true]);
  });

  it('keeps content, order, colour and pin', async () => {
    const { result, target } = await roundTrip(source, pid);
    const list = [...target.scripts.get(result.projectId)!].sort((a, b) => a.meta.sort_order - b.meta.sort_order);
    expect(list.map((s) => s.meta.title)).toEqual(['Act One', 'Act Two', 'Act Three']);
    expect(list.map((s) => s.meta.color)).toEqual(['#f00', '#00f', '']);
    expect(list.map((s) => s.meta.pinned)).toEqual([true, false, false]);
    expect(list[1].content).toMatchObject({ type: 'doc', _notes: [{ text: 'note for Act Two' }] });
  });

  it('restores project name and properties', async () => {
    const { result, target } = await roundTrip(source, pid);
    const p = target.projects.get(result.projectId)!;
    expect(p.name).toBe('My Feature');
    expect(p.properties).toMatchObject({ logline: 'A writer fights a zip file.', dictionary_words: ['Zorg'] });
    expect(result.propertiesRestored).toBe(true);
  });

  it('keeps ideas filed under their script, which has a new id', async () => {
    const actOne = source.scripts.get(pid)!.find((s) => s.meta.title === 'Act One')!.meta.id;
    await source.updateProject(pid, { properties: { ideas: [{ id: 'i', text: 'Fog', script_id: actOne, scene_heading: 'EXT. QUAY' }] } });
    const { result, target } = await roundTrip(source, pid);
    const imported = target.scripts.get(result.projectId)!.find((s) => s.meta.title === 'Act One')!.meta.id;
    expect(imported).not.toBe(actOne);
    expect(target.projects.get(result.projectId)!.properties).toMatchObject({
      logline: 'A writer fights a zip file.',
      ideas: [{ id: 'i', script_id: imported, scene_heading: 'EXT. QUAY' }],
    });
  });

  it('keeps room notes linked to their episode, which has a new id', async () => {
    const actOne = source.scripts.get(pid)!.find((s) => s.meta.title === 'Act One')!.meta.id;
    await source.updateProject(pid, { properties: { room_notes: [{ id: 'r', script_ids: [actOne], steps: [{ id: 's', text: 'Outline', script_id: actOne }] }] } });
    const { result, target } = await roundTrip(source, pid);
    const imported = target.scripts.get(result.projectId)!.find((s) => s.meta.title === 'Act One')!.meta.id;
    expect(target.projects.get(result.projectId)!.properties).toMatchObject({
      room_notes: [{ id: 'r', script_ids: [imported], steps: [{ text: 'Outline', script_id: imported }] }],
    });
  });

  it('keeps the season board, its episodes given their scripts’ new ids', async () => {
    const actOne = source.scripts.get(pid)!.find((s) => s.meta.title === 'Act One')!.meta.id;
    const episode = { id: 'e', kind: 'episode' as const, title: '', stage: 'prep' as const, script_id: actOne };
    await source.updateProject(pid, { properties: { season_board: [episode, { id: 'e:a', kind: 'beat', text: 'Fog' }] } });
    const { result, target } = await roundTrip(source, pid);
    const imported = target.scripts.get(result.projectId)!.find((s) => s.meta.title === 'Act One')!.meta.id;
    expect(target.projects.get(result.projectId)!.properties).toMatchObject({
      logline: 'A writer fights a zip file.',
      season_board: [{ ...episode, script_id: imported }, { id: 'e:a', kind: 'beat', text: 'Fog' }],
    });
  });

  const imageIn = (b: ReturnType<typeof makeBackend>, projectId: string) => {
    const actOne = b.scripts.get(projectId)!.find((s) => s.meta.title === 'Act One')!;
    return (actOne.content.content as Array<{ type: string; attrs?: Record<string, unknown> }>).find((n) => n.type === 'image')!;
  };

  it('carries images and points them at the new project', async () => {
    const { result, target } = await roundTrip(source, pid);
    expect(result.assetsRestored).toBe(1);
    const image = imageIn(target, result.projectId);
    expect(image.attrs).toMatchObject({ projectId: result.projectId });
    const stored = target.assets.get(result.projectId)!.get(image.attrs!.assetId as string)!;
    expect(stored.bytes).toEqual(new Uint8Array([137, 80, 78, 71]));
    // The picture is looked up by the name its file is stored under here, so
    // the node has to carry that name, not the one from the other library.
    expect(image.attrs!.filename).toBe(stored.filename);
    expect(stored.filename).not.toBe('poster.png');
  });

  it('imports back into the library it was exported from', async () => {
    // The original project still holds asset-1; reusing that id would collide.
    const { result } = await roundTrip(source, pid, source);
    expect(result.assetsRestored).toBe(1);
    expect(result.assetsFailed).toEqual([]);
    const image = imageIn(source, result.projectId);
    expect(image.attrs!.assetId).not.toBe('asset-1');
    expect(source.assets.get(result.projectId)!.has(image.attrs!.assetId as string)).toBe(true);
    // The original is untouched.
    expect(imageIn(source, pid).attrs).toMatchObject({ assetId: 'asset-1', projectId: pid });
    expect(source.projects.size).toBe(2);
  });

  it('flags archives made where image bytes cannot be read', async () => {
    const webSource = makeBackend({ withAssets: false });
    const webPid = await seedProject(webSource);
    expect((await scanProject(webPid, webSource)).assetsOmitted).toBe(true);
    const { data } = await buildProjectZip(webPid, webSource);
    const result = await importProjectFromZip(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, '', makeBackend());
    expect(result.assetsOmitted).toBe(true);
    expect(result.assetsRestored).toBe(0);
  });

  it('names a script it cannot read, before saving and again on import', async () => {
    const victim = source.scripts.get(pid)!.find((s) => s.meta.title === 'Act Two')!;
    source.failRead.add(victim.meta.id);
    expect((await scanProject(pid, source)).leftOut).toEqual([{ kind: 'script', name: 'Act Two' }]);
    const { result, target } = await roundTrip(source, pid);
    expect(target.scripts.get(result.projectId)!.map((s) => s.meta.title).sort()).toEqual(['Act One', 'Act Three']);
    expect(result.leftOutAtExport).toEqual([{ kind: 'script', name: 'Act Two' }]);
  });

  it('retries with a new name only on a name clash', async () => {
    const target = makeBackend();
    const real = target.createProject.bind(target);
    let calls = 0;
    target.createProject = async (name: string) => {
      calls++;
      if (calls === 1) throw new (ApiError as unknown as new (s: number, m: string) => Error)(409, 'exists');
      return real(name);
    };
    const { result } = await roundTrip(source, pid, target);
    expect(target.projects.get(result.projectId)!.name).toMatch(/^My Feature \(/);

    const broken = makeBackend();
    broken.createProject = async () => { throw new Error('disk full'); };
    await expect(roundTrip(source, pid, broken)).rejects.toThrow('disk full');
  });

  it('removes the new project when no script can be created', async () => {
    const target = makeBackend();
    target.createScript = async () => { throw new Error('quota'); };
    await expect(roundTrip(source, pid, target)).rejects.toThrow(/None of the 3 scripts/);
    expect(target.projects.size).toBe(0);
  });
});

describe('a complete project archive', () => {
  const location = (name: string, imageAssetIds: string[]) => ({
    id: `loc-${name}`, name, fullName: '', description: '', type: 'interior', address: '', notes: 'Bring torches.', contact: '',
    availability: '', tags: [], imageAssetIds, aliases: [], looks: [{ id: 'look-1', name: 'Night', imageAssetId: imageAssetIds[0] }],
    created_at: '', updated_at: '',
  }) as LocationEntry;
  const titles = (b: ReturnType<typeof makeBackend>, projectId: string) => new Map(b.scripts.get(projectId)!.map((s) => [s.meta.id, s.meta.title]));

  it('carries the whole library, not just the pictures scripts show, with names and tags', async () => {
    const source = makeBackend();
    const pid = await seedProject(source);
    source.assets.get(pid)!.set('research', { filename: 'research.pdf', bytes: new Uint8Array([37, 80, 68, 70]), original_name: 'Harbour history.pdf', tags: ['research'] });
    const { result, target } = await roundTrip(source, pid);
    expect(result.assetsRestored).toBe(2);
    const files = [...target.assets.get(result.projectId)!.values()];
    expect(files.find((f) => f.original_name === 'Harbour history.pdf')).toMatchObject({ original_name: 'Harbour history.pdf', tags: ['research'], bytes: new Uint8Array([37, 80, 68, 70]) });
  });

  it('names a file it cannot read, and still writes the rest', async () => {
    const source = makeBackend();
    const pid = await seedProject(source);
    source.assets.get(pid)!.set('lost', { filename: 'lost.png', bytes: new Uint8Array(), original_name: 'Storyboard.png' });
    const getAssetBytes = source.getAssetBytes!.bind(source);
    let reads = 0;
    source.getAssetBytes = async (p: string, a: string) => { reads++; if (a === 'lost') throw new Error('gone'); return getAssetBytes(p, a); };
    const scan = await scanProject(pid, source);
    // Nothing is read until the archive is written.
    expect(reads).toBe(0);
    expect(scan.assets).toHaveLength(2);
    const { data, leftOut } = await writeArchive(scan, {}, source);
    expect(leftOut).toEqual([{ kind: 'asset', name: 'Storyboard.png' }]);
    const manifest = JSON.parse(await (await JSZip.loadAsync(data)).file('manifest.json')!.async('string'));
    expect(manifest.assets.map((a: { id: string }) => a.id)).toEqual(['asset-1']);
    expect(manifest.left_out).toEqual(leftOut);
  });

  it('carries the Location Database, its pictures pointed at the new files', async () => {
    const source = makeBackend();
    const pid = await seedProject(source);
    source.locations.set(pid, [location('HARBOUR', ['asset-1'])]);
    const { result, target } = await roundTrip(source, pid);
    expect(result.locationsRestored).toBe(1);
    const [restored] = target.locations.get(result.projectId)!;
    const newId = [...target.assets.get(result.projectId)!.keys()][0];
    expect(restored).toMatchObject({ name: 'HARBOUR', notes: 'Bring torches.', imageAssetIds: [newId], looks: [{ name: 'Night', imageAssetId: newId }] });
  });

  it('carries a location\'s map, its picture and pins pointed at the new records', async () => {
    const source = makeBackend();
    const pid = await seedProject(source);
    const map = { imageAssetId: 'asset-1', pins: [{ locationId: 'loc-LIGHTHOUSE', x: 0.2, y: 0.4 }] };
    source.locations.set(pid, [{ ...location('HARBOUR', []), map }, location('LIGHTHOUSE', [])]);
    // On the device each location is made anew, under an id of its own.
    const stored: LocationEntry[] = [];
    Object.assign(api, {
      createLocation: async (_: string, data: LocationEntry) => { stored.push({ ...data, id: `new-${data.name}` }); return stored[stored.length - 1]; },
      updateLocation: async (_: string, id: string, patch: Partial<LocationEntry>) => Object.assign(stored.find((l) => l.id === id)!, patch),
    });
    const target = makeBackend();
    target.restoreLocations = deviceZipImportClient().restoreLocations!;
    const { result } = await roundTrip(source, pid, target);
    const newId = [...target.assets.get(result.projectId)!.keys()][0];
    expect(stored[0].map).toEqual({ imageAssetId: newId, pins: [{ locationId: 'new-LIGHTHOUSE', x: 0.2, y: 0.4 }] });
  });

  it('says when this storage cannot hold the locations', async () => {
    const source = makeBackend();
    const pid = await seedProject(source);
    source.locations.set(pid, [location('HARBOUR', [])]);
    const target = makeBackend() as Partial<ReturnType<typeof makeBackend>>;
    delete target.restoreLocations;
    const { result } = await roundTrip(source, pid, target as ReturnType<typeof makeBackend>);
    expect(result.locationsFailed).toBe(true);
  });

  async function withHistory() {
    const source = makeBackend();
    const pid = await seedProject(source);
    const [two, one] = source.scripts.get(pid)!.map((s) => s.meta.id);
    // A second script titled like the first: the history must tell them apart.
    const twin = (await source.createScript(pid, { title: 'Act One', content: doc('the twin') }) as unknown as Script).meta.id;
    const at = (text: string) => doc(text) as Record<string, unknown>;
    source.versions.set(pid, [
      { hash: 'h1', message: 'First draft', date: '2026-01-01T10:00:00Z', scripts: [
        { script_id: one, title: 'Act One', content: at('one v1') },
        { script_id: twin, title: 'Act One', content: at('twin v1') },
        { script_id: 'cut', title: 'Cut Scene', content: at('cut v1') },
      ] },
      { hash: 'h2', message: 'Second draft', date: '2026-02-01T10:00:00Z', scripts: [
        { script_id: one, title: 'Act One', content: at('one v2') },
        { script_id: twin, title: 'Act One', content: at('twin v1') },
        { script_id: two, title: 'Act Two', content: at('two v1') },
      ] },
    ]);
    return { source, pid, one, twin };
  }
  const textOf = (content: Record<string, unknown> | null) => ((content?.content as Array<{ content: Array<{ text: string }> }>)[0].content[0].text);

  it('carries the version history when asked, each check-in on the right script', async () => {
    const { source, pid, one, twin } = await withHistory();
    const target = makeBackend();
    const { data } = await buildProjectZip(pid, source, { history: true });
    const result = await importProjectFromZip(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, '', target);
    expect(result.historyRestored).toBe(2);
    const history = target.versions.get(result.projectId)!;
    expect(history.map((v) => [v.message, v.date])).toEqual([['First draft', '2026-01-01T10:00:00Z'], ['Second draft', '2026-02-01T10:00:00Z']]);

    // Each check-in names the scripts by their new ids, and the twins stay apart.
    const here = titles(target, result.projectId);
    const newIdOf = (text: string) => target.scripts.get(result.projectId)!.find((s) => textOf(s.content) === text)!.meta.id;
    const second = new Map(history[1].scripts.map((s) => [s.script_id, textOf(s.content)]));
    expect(second.get(newIdOf('Act One'))).toBe('one v2');
    expect(second.get(newIdOf('the twin'))).toBe('twin v1');
    expect(here.get(newIdOf('the twin'))).toBe('Act One');
    // A script deleted before the export keeps its check-in, under an id of its own.
    const cut = history[0].scripts.find((s) => s.title === 'Cut Scene')!;
    expect(here.has(cut.script_id)).toBe(false);
    expect([one, twin]).not.toContain(cut.script_id);
  });

  it('keeps a private budget out of the scripts and their check-ins', async () => {
    const { source, pid } = await withHistory();
    const [script, open] = source.scripts.get(pid)!;
    script.content = { ...script.content, _budget: { accounts: [], leaveOut: true } };
    open.content = { ...open.content, _budget: { accounts: [] } };
    // Checked in before the writer decided to leave it out.
    const old = source.versions.get(pid)![1].scripts.find((s) => s.script_id === script.meta.id)!;
    old.content = { ...old.content, _budget: { accounts: [] } };

    const { data } = await buildProjectZip(pid, source, { history: true });
    const zip = await JSZip.loadAsync(data);
    const holding = [];
    for (const f of Object.values(zip.files)) if (!f.dir && (await f.async('string')).includes('_budget')) holding.push(f.name);
    expect(holding).toHaveLength(1);
    expect(holding[0]).toMatch(/^scripts\//);
  });

  it('keeps the distribution list out of the scripts and their check-ins unless it is included', async () => {
    const holding = async (includeInExports: boolean) => {
      const { source, pid } = await withHistory();
      const [script] = source.scripts.get(pid)!;
      const people = [{ id: 'a', name: 'Ana', email: 'ana@example.com', group: '' }];
      script.content = { ...script.content, _distribution: { people, sends: [], includeInExports } };
      const old = source.versions.get(pid)![1].scripts.find((s) => s.script_id === script.meta.id)!;
      old.content = { ...old.content, _distribution: { people, sends: [] } };
      const zip = await JSZip.loadAsync((await buildProjectZip(pid, source, { history: true })).data);
      const found = [];
      for (const f of Object.values(zip.files)) if (!f.dir && (await f.async('string')).includes('ana@example.com')) found.push(f.name);
      return found;
    };
    expect(await holding(false)).toEqual([]);
    expect(await holding(true)).toHaveLength(2);
  });

  it('keeps the self-check out of the scripts and their check-ins', async () => {
    const { source, pid } = await withHistory();
    const [script] = source.scripts.get(pid)!;
    const _selfCheck = [{ id: 'd1', name: 'Draft 1', entries: { hook: { note: 'secret' } } }];
    script.content = { ...script.content, _selfCheck };
    const old = source.versions.get(pid)![1].scripts.find((s) => s.script_id === script.meta.id)!;
    old.content = { ...old.content, _selfCheck };
    const zip = await JSZip.loadAsync((await buildProjectZip(pid, source, { history: true })).data);
    for (const f of Object.values(zip.files)) if (!f.dir) expect(await f.async('string')).not.toContain('secret');
  });

  it('leaves the history out unless asked, and says when it cannot be kept here', async () => {
    const { source, pid } = await withHistory();
    const { target, result } = await roundTrip(source, pid);
    expect(result.historyRestored).toBe(0);
    expect(target.versions.get(result.projectId)).toBeUndefined();

    const noHistory = makeBackend() as Partial<ReturnType<typeof makeBackend>>;
    delete noHistory.importVersion;
    const { data } = await buildProjectZip(pid, source, { history: true });
    const elsewhere = await importProjectFromZip(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, '', noHistory as ReturnType<typeof makeBackend>);
    expect(elsewhere.historyRestored).toBe(0);
    expect(elsewhere.historyFailed).toBe(2);
  });

  it('counts check-ins from 1, and says when a check-in could not be read in full', async () => {
    const { source, pid } = await withHistory();
    // Asked script by script: a 404 is a script added later, anything else loses text.
    const client = { ...source, getVersionScripts: undefined, getScriptAtVersion: async (p: string, hash: string, scriptId: string) => {
      const found = (await source.getVersionScripts(p, hash)).find((s) => s.script_id === scriptId);
      if (!found) throw Object.assign(new Error('not found'), { status: 404 });
      if (hash === 'h1') throw Object.assign(new Error('server error'), { status: 500 });
      return { meta: { id: scriptId, title: found.title }, content: found.content } as never;
    } } as ExportClient;
    const scan = await scanProject(pid, client);
    expect(scan.historyUnread).toBe(false);
    const progress: number[] = [];
    const { leftOut } = await writeArchive(scan, { history: true, onHistory: (done) => progress.push(done) }, client);
    expect(progress).toEqual([1, 2]);
    expect(leftOut).toEqual([{ kind: 'history', name: 'First draft' }]);
  });

  it('tells a storage without history apart from a project with none', async () => {
    const { source, pid } = await withHistory();
    const scan = await scanProject(pid, { ...source, getVersions: undefined } as ExportClient);
    expect(scan.versions).toEqual([]);
    expect(scan.historyUnread).toBe(true);
  });

  it('shows what an archive holds before anything is created', async () => {
    const { source, pid } = await withHistory();
    source.locations.set(pid, [location('HARBOUR', [])]);
    const { data } = await buildProjectZip(pid, source, { history: true });
    const target = makeBackend();
    const opened = await openProjectArchive(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, 'x.zip');
    expect(opened).toMatchObject({ name: 'My Feature', assets: 1, locations: 1, history: 2, leftOut: [] });
    expect([...opened.scripts].sort()).toEqual(['Act One', 'Act One', 'Act Three', 'Act Two']);
    expect(target.projects.size).toBe(0);
  });

  it('writes an archive older OpenDraft versions still open', async () => {
    const source = makeBackend();
    const pid = await seedProject(source);
    const { data } = await buildProjectZip(pid, source);
    const zip = await JSZip.loadAsync(data);
    zip.remove('manifest.json');
    const result = await importProjectFromZip(await zip.generateAsync({ type: 'arraybuffer' }), '', makeBackend());
    expect(result.imported).toBe(3);
    expect(result.assetsRestored).toBe(1);
  });
});

describe('importing into the cloud', () => {
  const signIn = (id: string) => useSettingsStore.setState({
    collabAuth: { ...useSettingsStore.getState().collabAuth, user: { ...(useSettingsStore.getState().collabAuth.user ?? {}), id } as never },
  });

  beforeEach(() => {
    cloud.calls.length = 0;
    cloud.fail = {};
    apiEvents.length = 0;
    cloud.base = 'https://cloud.example';
    signIn('writer-1');
  });

  const exported = async () => {
    const source = makeBackend();
    const { data } = await buildProjectZip(await seedProject(source), source);
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  };
  const quotaError = (kind: string) => new (ApiError as unknown as new (s: number, b: unknown, m: string, h?: boolean) => Error)(
    402, { detail: { error: 'quota_exceeded', kind, message: `over ${kind}`, current_plan: 'free', limit: 1, current: 1 } }, `over ${kind}`,
  );

  it('asks whether the whole archive fits before creating anything', async () => {
    await importProjectFromZip(await exported(), '', cloudZipImportClient());
    expect(cloud.calls[0].name).toBe('checkAdditions');
    const plan = cloud.calls[0].args[0] as { files: number; bytes: number; largest_upload_bytes: number };
    expect(plan.files).toBe(3);
    expect(plan.largest_upload_bytes).toBe(4);
    expect(plan.bytes).toBeGreaterThan(4);
  });

  it('creates nothing when the account has no room for the archive', async () => {
    cloud.fail.checkAdditions = quotaError('files');
    await expect(importProjectFromZip(await exported(), '', cloudZipImportClient())).rejects.toThrow(/over files/);
    expect(cloud.calls.map((c) => c.name)).toEqual(['checkAdditions']);
  });

  it('leaves imports onto this device alone: no cloud check, no limit', async () => {
    // A cloud that would refuse everything: the device import must never ask it.
    cloud.fail.checkAdditions = quotaError('files');
    cloud.fail.createScript = quotaError('files');
    cloud.fail.putDeviceAsset = quotaError('storage');
    const zip = new JSZip();
    zip.file('project.json', JSON.stringify({ name: 'Big Local', properties: {} }));
    const titles = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
    titles.forEach((title, i) => {
      zip.file(`scripts/${title}.meta.json`, JSON.stringify({ title, sort_order: i }));
      zip.file(`scripts/${title}.json`, JSON.stringify(doc(title)));
    });
    zip.file('assets/index.json', JSON.stringify([{ id: 'a', filename: 'a.png', mime_type: 'image/png', path: 'assets/a__a.png' }]));
    zip.file('assets/a__a.png', new Uint8Array([1, 2, 3]));
    const local = makeBackend();
    const result = await importProjectFromZip(await zip.generateAsync({ type: 'arraybuffer' }), '', local);
    expect(result.imported).toBe(titles.length);
    expect(result.assetsRestored).toBe(1);
    expect(local.scripts.get(result.projectId)!.map((s) => s.meta.title)).toEqual(titles);
    expect(cloud.calls).toEqual([]);
    expect(apiEvents).toEqual([]);
  });

  it('still imports from a server that predates the up-front check', async () => {
    cloud.fail.checkAdditions = new (ApiError as unknown as new (s: number, b: unknown, m: string) => Error)(404, null, 'Not Found');
    const result = await importProjectFromZip(await exported(), '', cloudZipImportClient());
    expect(result.imported).toBe(3);
    expect(cloud.calls.map((c) => c.name)).toContain('createProject');
  });

  it('stops and removes the project when an image is refused for storage, showing the quota dialog', async () => {
    cloud.fail.putDeviceAsset = quotaError('storage');
    const err = await importProjectFromZip(await exported(), '', cloudZipImportClient()).catch((e) => e);
    expect(err).toMatchObject({ status: 402, handled: true });
    expect(apiEvents).toEqual([{ name: 'opendraft:quota-exceeded', detail: expect.objectContaining({ kind: 'storage' }) }]);
    const names = cloud.calls.map((c) => c.name);
    expect(names).not.toContain('createScript');
    expect(names[names.length - 1]).toBe('deleteProject');
  });

  it('writes the project, its scripts and its images to the cloud account', async () => {
    const source = makeBackend();
    const pid = await seedProject(source);
    const { data } = await buildProjectZip(pid, source);
    const result = await importProjectFromZip(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, '', cloudZipImportClient(),
    );
    expect(result.projectId).toBe('cloud-proj');
    expect(result.imported).toBe(3);
    expect(result.assetsRestored).toBe(1);
    expect(result.assetsFailed).toEqual([]);

    const upload = cloud.calls.find((c) => c.name === 'putDeviceAsset')!;
    const [projectId, assetId, bytes, filename, mime] = upload.args as [string, string, Uint8Array, string, string];
    expect(projectId).toBe('cloud-proj');
    expect(Array.from(bytes)).toEqual([137, 80, 78, 71]);
    expect([filename, mime]).toEqual(['poster.png', 'image/png']);

    // The script with the image points at the id the image was uploaded under.
    const actOne = cloud.calls.find((c) => c.name === 'createScript' && (c.args[1] as { title: string }).title === 'Act One')!;
    const image = ((actOne.args[1] as { content: { content: Array<{ type: string; attrs?: Record<string, unknown> }> } })
      .content.content).find((n) => n.type === 'image')!;
    expect(image.attrs).toMatchObject({ assetId, projectId: 'cloud-proj' });
  });

  it('gives an image its tags in the cloud too', async () => {
    const source = makeBackend();
    const pid = await seedProject(source);
    source.assets.get(pid)!.set('research', { filename: 'research.pdf', bytes: new Uint8Array([37, 80, 68, 70]), original_name: 'Harbour history.pdf', tags: ['research', 7 as unknown as string] });
    const { data } = await buildProjectZip(pid, source);
    await importProjectFromZip(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, '', cloudZipImportClient());
    const tagged = cloud.calls.filter((c) => c.name === 'updateAssetTags');
    expect(tagged.map((c) => c.args[2])).toEqual([['research']]);
  });

  it('keeps a stored picture when its tags cannot follow it', async () => {
    const source = makeBackend();
    const pid = await seedProject(source);
    source.assets.get(pid)!.set('research', { filename: 'research.pdf', bytes: new Uint8Array([37, 80, 68, 70]), tags: ['research'] });
    cloud.fail.updateAssetTags = new Error('tags refused');
    const { data } = await buildProjectZip(pid, source);
    const result = await importProjectFromZip(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, '', cloudZipImportClient());
    expect(result.assetsFailed).toEqual([]);
    expect(cloud.calls.filter((c) => c.name === 'putDeviceAsset')).toHaveLength(2);
  });

  it('ties every request to the account the import started in', async () => {
    const client = cloudZipImportClient();
    await client.createScript('p', { title: 'T' });
    const scope = cloud.calls[0].args[2] as { base: string; isCurrent: () => boolean };
    expect(scope.base).toBe('https://cloud.example');
    expect(scope.isCurrent()).toBe(true);
    signIn('writer-2');
    expect(scope.isCurrent()).toBe(false);
    signIn('writer-1');
    cloud.base = 'https://other.example';
    expect(scope.isCurrent()).toBe(false);
  });
});

describe('measureArchive', () => {
  it('counts scripts, bytes and the biggest image', async () => {
    const zip = new JSZip();
    zip.file('project.json', '{}');
    zip.file('scripts/A.meta.json', '{"title":"A"}');
    zip.file('scripts/A.json', '{"type":"doc"}');
    zip.file('scripts/B.json', '{}');
    zip.file('assets/index.json', JSON.stringify([
      { id: 'x', filename: 'x.png', mime_type: 'image/png', path: 'assets/x__x.png' },
      { id: 'y', filename: 'y.png', mime_type: 'image/png', path: 'assets/y__y.png' },
    ]));
    zip.file('assets/x__x.png', new Uint8Array(10));
    zip.file('assets/y__y.png', new Uint8Array(25));
    const loaded = await JSZip.loadAsync(await zip.generateAsync({ type: 'arraybuffer' }));
    const paths: string[] = [];
    loaded.forEach((p, e) => { if (!e.dir) paths.push(p); });
    expect(await measureArchive(loaded, paths)).toEqual({
      files: 2, bytes: 13 + 14 + 2 + 10 + 25, largestUpload: 25,
    });
  });
});

describe('quota', () => {
  it('stops at a quota refusal and removes the half-imported project', async () => {
    const source = makeBackend();
    const pid = await seedProject(source);
    const target = makeBackend();
    let created = 0;
    const realCreate = target.createScript;
    target.createScript = async (...args: Parameters<typeof realCreate>) => {
      if (++created > 1) throw new (ApiError as unknown as new (s: number, m: string) => Error)(402, 'quota_exceeded');
      return realCreate(...args);
    };
    await expect(roundTrip(source, pid, target)).rejects.toThrow(/quota_exceeded/);
    expect(created).toBe(2);
    expect(target.projects.size).toBe(0);
  });
});

describe('older and foreign archives', () => {
  it('imports a version 1 archive without duplicating scripts, in archive order', async () => {
    const zip = new JSZip();
    zip.file('project.json', JSON.stringify({ id: 'old', name: 'Legacy', properties: {} }));
    // v1 stripped sort_order, colour and pin from the meta files.
    zip.file('scripts/Pilot.meta.json', JSON.stringify({ title: 'Pilot', format: 'screenplay' }));
    zip.file('scripts/Pilot.json', JSON.stringify(doc('Pilot')));
    zip.file('scripts/Episode 2.meta.json', JSON.stringify({ title: 'Episode 2', format: 'screenplay' }));
    zip.file('scripts/Episode 2.json', JSON.stringify(doc('Episode 2')));
    const data = await zip.generateAsync({ type: 'arraybuffer' });

    const target = makeBackend();
    const result = await importProjectFromZip(data, 'Legacy.zip', target);
    const list = target.scripts.get(result.projectId)!;
    expect(list.map((s) => s.meta.title)).toEqual(['Pilot', 'Episode 2']);
    expect(list.map((s) => s.meta.sort_order)).toEqual([0, 1]);
  });

  it('explains a single-script archive instead of failing obscurely', async () => {
    const zip = new JSZip();
    zip.file('Pilot.meta.json', JSON.stringify({ title: 'Pilot' }));
    zip.file('Pilot.json', JSON.stringify(doc('Pilot')));
    const data = await zip.generateAsync({ type: 'arraybuffer' });
    await expect(importProjectFromZip(data, '', makeBackend())).rejects.toThrow(/single script/);
  });

  it('rejects a file that is not a zip', async () => {
    const data = new TextEncoder().encode('not a zip').buffer as ArrayBuffer;
    await expect(importProjectFromZip(data, '', makeBackend())).rejects.toThrow(/not a valid zip/);
  });
});

describe('groupScriptFiles', () => {
  it('pairs X.meta.json with X.json, including titles that contain dots', () => {
    const groups = groupScriptFiles([
      'scripts/My Script.meta.json',
      'scripts/My Script.json',
      'scripts/Dr. No v2.0.meta.json',
      'scripts/Dr. No v2.0.json',
      'scripts/nested/ignored.json',
      'project.json',
    ], 'scripts/');
    expect(groups.map((g) => [g.name, !!g.metaPath, !!g.contentPath])).toEqual([
      ['My Script', true, true],
      ['Dr. No v2.0', true, true],
    ]);
  });
});

describe('remapAssets', () => {
  it('moves only the images that came across, and their portraits', () => {
    const content = {
      type: 'doc',
      content: [
        { type: 'image', attrs: { assetId: 'a', projectId: 'old' } },
        { type: 'image', attrs: { assetId: 'b', projectId: 'old' } },
      ],
      _characterProfiles: [{ name: 'SARAH', images: ['a', { assetId: 'a', caption: 'x' }, 'b'] }],
    };
    const out = remapAssets(content, new Map([['a', 'a2']]), 'new');
    expect(out.content.map((n) => n.attrs)).toEqual([
      { assetId: 'a2', projectId: 'new' },
      { assetId: 'b', projectId: 'old' },
    ]);
    expect(out._characterProfiles[0].images).toEqual(['a2', { assetId: 'a2', caption: 'x' }, 'b']);
    expect(content.content[0].attrs.assetId).toBe('a'); // input untouched
  });

  it('renames the file an image points at, and moves costume pictures', () => {
    const content = {
      type: 'doc',
      content: [{ type: 'image', attrs: { assetId: 'a', projectId: 'old', filename: 'a.png' } }],
      _characterProfiles: [{ name: 'SARAH', costumes: [{ id: 'c1', name: 'Coat', imageAssetId: 'a', notes: '' }] }],
    };
    const out = remapAssets(content, new Map([['a', 'a2']]), 'new', new Map([['a2', 'a2.png']]));
    expect(out.content[0].attrs).toEqual({ assetId: 'a2', projectId: 'new', filename: 'a2.png' });
    expect(out._characterProfiles[0].costumes[0].imageAssetId).toBe('a2');
  });
});

describe('dedup', () => {
  it('never gives the same file name twice, whatever the scripts are called', () => {
    expect(dedup(['Pilot', 'Pilot', 'Pilot (2)'])).toEqual(['Pilot', 'Pilot (2)', 'Pilot (2) (2)']);
    expect(dedup(['Pilot (2)', 'pilot', 'Pilot'])).toEqual(['Pilot (2)', 'pilot', 'Pilot (3)']);
  });

  it('never lets one script\'s content file be another\'s metadata file', () => {
    // "Pilot.meta" would write scripts/Pilot.meta.json, which is Pilot's metadata.
    expect(dedup(['Pilot', 'Pilot.meta'])).toEqual(['Pilot', 'Pilot.meta (2)']);
    expect(dedup(['pilot.META', 'Pilot'])).toEqual(['pilot.META (2)', 'Pilot']);
  });

  it('never writes a body that older versions would read as metadata, even with no other script', () => {
    expect(dedup(['Pilot.meta'])).toEqual(['Pilot.meta (2)']);
    expect(dedup(['Pilot.meta', 'Pilot.meta (2)'])).toEqual(['Pilot.meta (2)', 'Pilot.meta (2) (2)']);
  });
});
