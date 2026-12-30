/** The other scripts' setups and payoffs: read once per save, and honest about what could not be read. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({
  scripts: [] as Array<{ id: string; title: string; format: string; sort_order: number; created_at: string; updated_at: string }>,
  notes: {} as Record<string, unknown[]>, broken: new Set<string>(), listFails: false, reads: [] as string[],
  opened: [] as string[], hold: null as Promise<void> | null,
}));
vi.mock('../services/projectApi', () => ({ projectApi: { listScripts: async () => {
  if (server.listFails) throw new Error('offline');
  return structuredClone(server.scripts);
} } }));
vi.mock('../services/scriptApi', () => ({ scriptApi: { getScript: async (_p: string, id: string, options?: { checkLive?: boolean }) => {
  server.reads.push(id);
  if (options?.checkLive !== false) server.opened.push(id);
  const notes = server.notes[id];
  await server.hold;
  if (server.broken.has(id)) throw new Error('damaged');
  return { content: { _notes: notes } };
} } }));
const { allRead, storySeriesOf, useStorySeriesStore } = await import('./storySeriesStore');

const meta = (id: string, order: number, format = 'screenplay') =>
  ({ id, title: id, format, sort_order: order, created_at: '2026-01-01', updated_at: '1' });
const setup = { id: 'gun', content: '', storyRole: 'setup' };
const load = (openId: string, project = 'p') => useStorySeriesStore.getState().load(project, openId);
const series = (openId: string, project: { id: string; shared?: unknown } = { id: 'p' }) => storySeriesOf(useStorySeriesStore.getState(), project, openId);
let n = 0;
let project = '';

beforeEach(() => {
  project = `p${n++}`;
  Object.assign(server, {
    scripts: [meta('two', 2), meta('one', 1), meta('idea', 0, 'treatment')],
    notes: { one: [setup], two: [] }, broken: new Set(), listFails: false, reads: [], opened: [], hold: null,
  });
});

describe('reading a project’s setups and payoffs', () => {
  it('reads the other scripts in project order, leaving the open one to the editor', async () => {
    const done = load('two', project);
    expect(series('two', { id: project })).toBeNull();
    await done;
    expect(series('two', { id: project })).toMatchObject({ openId: 'two', incomplete: false, scripts: [{ id: 'one', notes: [setup] }, { id: 'two', notes: [] }] });
    expect(server.reads).toEqual(['one']);
  });

  it('reads a script again only once it has been saved', async () => {
    await load('two', project);
    await load('two', project);
    expect(server.reads).toEqual(['one']);
    server.scripts[1].updated_at = '2';
    server.notes.one = [];
    await load('two', project);
    expect(server.reads).toEqual(['one', 'one']);
    expect(series('two', { id: project })?.scripts[0].notes).toEqual([]);
  });

  it('shares one reading between those that ask at once', async () => {
    await Promise.all([load('two', project), load('two', project)]);
    expect(server.reads).toEqual(['one']);
  });

  it('is incomplete when a script or the list cannot be read, or the project is someone else’s', async () => {
    server.broken.add('one');
    await load('two', project);
    expect(series('two', { id: project })).toMatchObject({ incomplete: true, scripts: [{ notes: null }, {}] });
    expect(allRead(useStorySeriesStore.getState())).toBe(false);
    server.broken.clear();
    await load('two', project);
    expect(series('two', { id: project })?.incomplete).toBe(false);
    expect(series('two', { id: project, shared: {} })?.incomplete).toBe(true);
    server.listFails = true;
    await load('two', project);
    expect(series('two', { id: project })).toMatchObject({ incomplete: true, scripts: [] });
  });

  it('reads a script again after it was open here, though its listed save time has not moved', async () => {
    const shot = { id: 'shot', content: '', storyRole: 'payoff', setupId: 'gun', setupScriptId: 'one' };
    await load('one', project);
    await load('two', project);
    server.notes.two = [shot]; // saved on this device, not uploaded yet
    await load('one', project);
    expect(series('one', { id: project })?.scripts[1].notes).toEqual([shot]);
  });

  it('only reads the other scripts, without opening them', async () => {
    await load('two', project);
    expect([server.reads, server.opened]).toEqual([['one'], []]);
  });

  it('stops the old reading when another script is opened, and keeps nothing it finds late', async () => {
    server.scripts.push(meta('three', 3));
    let release = () => {};
    server.hold = new Promise((r) => { release = r; });
    const old = load('one', project);
    await vi.waitFor(() => expect(server.reads).toEqual(['two']));
    server.hold = null;
    await load('two', project);
    server.notes.two = [setup]; // edited while open
    await load('one', project);
    release();
    await old;
    expect(series('one', { id: project })?.scripts.map((s) => s.notes)).toEqual([[], [setup], []]);
    expect(server.reads).toEqual(['two', 'one', 'three', 'two']);
    await load('three', project);
    expect(series('three', { id: project })?.scripts[1].notes).toEqual([setup]);
  });

  it('has no series for a script that is not an episode', async () => {
    await load('idea', project);
    expect(series('idea', { id: project })).toBeUndefined();
  });

  it('keeps the newer script’s answer when the writer moves on while one is being read', async () => {
    await Promise.all([load('two', project), load('one', project)]);
    expect(series('one', { id: project })?.openId).toBe('one');
    expect(series('two', { id: project })).toBeNull();
  });
});
