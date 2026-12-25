import { beforeEach, expect, it, vi } from 'vitest';
import type { IdeaEntry } from '../services/api';
import { newIdea } from '../utils/ideaInbox';

const server = vi.hoisted(() => ({ properties: {} as Record<string, unknown>, supported: true }));
vi.mock('../services/deviceProjectSync', () => ({ wakeDeviceProjectSync: vi.fn() }));
vi.mock('../services/projectApi', () => ({
  projectApi: {
    getProject: async (id: string) => ({ id, properties: structuredClone(server.properties) }),
    updateProject: async (id: string, data: { properties: Record<string, unknown> }) => {
      await new Promise((r) => setTimeout(r, 5));
      server.properties = structuredClone(data.properties);
      if (!server.supported) delete server.properties.ideas;
      return { id, properties: structuredClone(server.properties) };
    },
  },
}));
const { useIdeaStore } = await import('./ideaStore');

const idea = (id: string): IdeaEntry => newIdea(id, id, new Date(0));
const ids = (list: unknown) => (list as IdeaEntry[]).map((i) => i.id);
const add = (id: string) => useIdeaStore.getState().change('p', (list) => [...list, idea(id)]);

beforeEach(() => { server.properties = { logline: 'x', ideas: [idea('a')] }; server.supported = true; });

it('keeps an idea another device added since the inbox was read', async () => {
  await useIdeaStore.getState().load('p');
  server.properties.ideas = [idea('a'), idea('phone')];
  await add('b');
  expect(ids(server.properties.ideas)).toEqual(['a', 'phone', 'b']);
  expect(ids(useIdeaStore.getState().ideas)).toEqual(['a', 'phone', 'b']);
  expect(server.properties.logline).toBe('x');
});

it('keeps both of two ideas added at once', async () => {
  await Promise.all([add('b'), add('c')]);
  expect(ids(server.properties.ideas)).toEqual(['a', 'b', 'c']);
});

it('says so when the server drops the ideas, and carries on afterwards', async () => {
  server.supported = false;
  await expect(add('b')).rejects.toThrow('Idea Inbox');
  server.supported = true;
  await add('c');
  expect(ids(server.properties.ideas)).toContain('c');
});
