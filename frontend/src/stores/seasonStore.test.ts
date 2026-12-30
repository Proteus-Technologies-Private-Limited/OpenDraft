import { beforeEach, expect, it, vi } from 'vitest';
import type { SeasonItem } from '../utils/seasonBoard';

const server = vi.hoisted(() => ({ properties: {} as Record<string, unknown>, supported: true, down: false }));
vi.mock('../services/deviceProjectSync', () => ({ wakeDeviceProjectSync: vi.fn(), forgetDeviceSyncStatus: vi.fn() }));
vi.mock('../services/cloudApi', () => ({
  cloudApi: {
    getProject: async (id: string) => {
      if (server.down) throw new Error('offline');
      return { id, properties: structuredClone(server.properties) };
    },
    updateProject: async (id: string, data: { properties: Record<string, unknown> }) => {
      await new Promise((r) => setTimeout(r, 5));
      server.properties = structuredClone({ ...server.properties, ...data.properties });
      if (!server.supported) delete server.properties.season_board;
      return { id, properties: structuredClone(server.properties) };
    },
  },
}));
vi.mock('../services/offlineCloud', () => ({
  offlineCloud: { getProject: async (id: string) => ({ id, properties: structuredClone(server.properties) }) },
}));
const { useSeasonStore } = await import('./seasonStore');
const { useProjectStore } = await import('./projectStore');
const { addItem, setBeat } = await import('../utils/seasonBoard');

const episode = (id: string): SeasonItem => ({ id, kind: 'episode', title: id, stage: 'story', script_id: '' });
const ids = (list: unknown) => (list as SeasonItem[]).map((i) => i.id);
const store = () => useSeasonStore.getState();
let project = 'p0';

beforeEach(async () => {
  Object.assign(server, { properties: { logline: 'x', ideas: ['kept'], season_board: [episode('one')] }, supported: true, down: false });
  useProjectStore.setState({ isCloudProject: () => true });
  // Each test has a project of its own: what one could not save waits for it.
  project = `p${Number(project.slice(1)) + 1}`;
  await store().load(project);
});

it('shows a change at once and keeps what another device added meanwhile', async () => {
  server.properties.season_board = [episode('one'), episode('phone')];
  const saving = store().change(project, setBeat('one', 'a', 'Maya comes home'));
  expect(ids(store().items)).toEqual(['one', 'one:a']);
  await saving;
  expect(ids(server.properties.season_board)).toEqual(['one', 'phone', 'one:a']);
  expect(store().items).toEqual(server.properties.season_board);
  expect(server.properties).toMatchObject({ logline: 'x', ideas: ['kept'] });
});

it('keeps two changes made one after the other', async () => {
  await Promise.all([store().change(project, addItem(episode('two'))), store().change(project, addItem(episode('three')))]);
  expect(ids(server.properties.season_board)).toEqual(['one', 'two', 'three']);
  expect(ids(store().items)).toEqual(['one', 'two', 'three']);
});

it('keeps a change that could not be saved, through a reload, and saves it with the next', async () => {
  server.down = true;
  await store().change(project, setBeat('one', 'a', 'typed offline'));
  expect(store().error).toBe('offline');
  await store().load(project);
  expect(ids(store().items)).toEqual(['one', 'one:a']);
  expect(store().error).toBe('offline');
  server.down = false;
  await store().change(project, addItem(episode('two')));
  expect(store().error).toBeNull();
  expect(ids(server.properties.season_board)).toEqual(['one', 'two', 'one:a']);
});

it('saves what is waiting when the writer tries again', async () => {
  server.down = true;
  await store().change(project, addItem(episode('two')));
  server.down = false;
  await store().save(project);
  expect(store().error).toBeNull();
  expect(ids(server.properties.season_board)).toEqual(['one', 'two']);
});

it('saves what is waiting when the board is opened again, and says so again if it still cannot', async () => {
  server.down = true;
  await store().change(project, addItem(episode('two')));
  await store().load('another');
  server.down = false;
  server.supported = false;
  await store().load(project);
  expect(store().error).toContain('newer version');
  server.supported = true;
  await store().load('another');
  server.properties.season_board = [episode('one')];
  await store().load(project);
  expect(store().error).toBeNull();
  expect(ids(store().items)).toEqual(['one', 'two']);
  expect(ids(server.properties.season_board)).toEqual(['one', 'two']);
});

it('says so when the server is too old to keep a board', async () => {
  server.supported = false;
  await store().change(project, addItem(episode('two')));
  expect(store().error).toContain('newer version');
});
