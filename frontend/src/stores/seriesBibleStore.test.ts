/** The shared Story Bible's saves: onto what is stored, in turn, and taken back when they fail. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BibleEntry } from '../utils/storyBible';

const server = vi.hoisted(() => ({
  properties: {} as Record<string, unknown>, fail: false, keeps: true, writes: [] as Array<Record<string, unknown>>,
}));
vi.mock('../services/api', async (orig) => ({
  ...(await orig<object>()),
  api: {
    getProject: async () => ({ id: 'p', properties: structuredClone(server.properties) }),
    updateProject: async (_id: string, data: { properties: Record<string, unknown> }) => {
      if (server.fail) throw new Error('offline');
      server.writes.push(data.properties);
      server.properties = { ...server.properties, ...data.properties };
      if (!server.keeps) delete server.properties.story_bible;
      return { id: 'p', properties: structuredClone(server.properties) };
    },
  },
}));
const { useSeriesBibleStore } = await import('./seriesBibleStore');
const { projectApi, StoryBibleUnsupportedError } = await import('../services/projectApi');

const entry = (id: string): BibleEntry => ({ id, name: id, kind: 'item', description: '', links: [], characters: [] });
const add = (id: string) => (list: BibleEntry[]) => [...list, entry(id)];
const ids = () => useSeriesBibleStore.getState().entries.map((e) => e.id);
const stored = () => (server.properties.story_bible as BibleEntry[]).map((e) => e.id);

beforeEach(async () => {
  Object.assign(server, { properties: { logline: 'x', story_bible: [entry('a')] }, fail: false, keeps: true, writes: [] });
  await useSeriesBibleStore.getState().load('p');
});

describe('changing the shared entries', () => {
  it('shows at once, and keeps an entry added elsewhere since they were read', async () => {
    server.properties.story_bible = [entry('a'), entry('elsewhere')];
    const saving = useSeriesBibleStore.getState().change('p', add('b'));
    expect(ids()).toEqual(['a', 'b']);
    await saving;
    expect(stored()).toEqual(['a', 'elsewhere', 'b']);
    expect(ids()).toEqual(stored());
  });

  it('saves two quick changes in turn, losing neither', async () => {
    const { change } = useSeriesBibleStore.getState();
    await Promise.all([change('p', add('b')), change('p', add('c'))]);
    expect(stored()).toEqual(['a', 'b', 'c']);
  });

  it('takes back a change that could not be saved, and saves the next one', async () => {
    server.fail = true;
    await expect(useSeriesBibleStore.getState().change('p', add('b'))).rejects.toThrow('offline');
    expect(ids()).toEqual(['a']);
    server.fail = false;
    await useSeriesBibleStore.getState().change('p', add('c'));
    expect(stored()).toEqual(['a', 'c']);
  });

  it('says so when the server drops them', async () => {
    server.keeps = false;
    await expect(useSeriesBibleStore.getState().change('p', add('b'))).rejects.toBeInstanceOf(StoryBibleUnsupportedError);
  });

  it('saves nothing when nothing changes, so an old server is not asked to keep it', async () => {
    server.keeps = false;
    delete server.properties.story_bible;
    await expect(projectApi.changeStoryBible('p', (list) => list.map((e) => ({ ...e })))).resolves.toEqual([]);
    expect(server.writes).toEqual([]);
  });
});

it('saving other project properties never sends an older copy of the bible', async () => {
  await projectApi.updateProject('p', { properties: { logline: 'new', story_bible: [] } });
  expect(server.writes).toEqual([{ logline: 'new' }]);
  expect(stored()).toEqual(['a']);
});
