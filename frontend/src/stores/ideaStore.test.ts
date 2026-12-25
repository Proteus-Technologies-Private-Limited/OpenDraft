import { beforeEach, expect, it, vi } from 'vitest';
import type { IdeaEntry } from '../services/api';
import { newIdea } from '../utils/ideaInbox';

const server = vi.hoisted(() => ({ properties: {} as Record<string, unknown>, supported: true, readFails: false }));
vi.mock('../services/deviceProjectSync', () => ({ wakeDeviceProjectSync: vi.fn(), forgetDeviceSyncStatus: vi.fn() }));
vi.mock('../services/cloudApi', () => ({
  cloudApi: {
    getProject: async (id: string) => {
      if (server.readFails) throw new Error('offline');
      return { id, properties: structuredClone(server.properties) };
    },
    updateProject: async (id: string, data: { properties: Record<string, unknown> }) => {
      await new Promise((r) => setTimeout(r, 5));
      // Written whole, keeping the lists that were not sent, as the server does.
      const { story_bible, ideas } = server.properties;
      server.properties = structuredClone({ story_bible, ideas, ...data.properties });
      if (!server.supported) delete server.properties.ideas;
      return { id, properties: structuredClone(server.properties) };
    },
  },
}));
// The offline copy, from before anything here was saved.
vi.mock('../services/offlineCloud', () => ({
  offlineCloud: { getProject: async (id: string) => ({ id, properties: server.readFails ? { ideas: [] } : structuredClone(server.properties) }) },
}));
const { useIdeaStore } = await import('./ideaStore');
const { useProjectStore } = await import('./projectStore');
const { projectApi } = await import('../services/projectApi');

const idea = (id: string): IdeaEntry => newIdea(id, id, new Date(0));
const ids = (list: unknown) => (list as IdeaEntry[]).map((i) => i.id);
const add = (id: string) => useIdeaStore.getState().change('p', (list) => [...list, idea(id)]);

const draft = () => useIdeaStore.getState().drafts.p;
const type = (text: string) => useIdeaStore.getState().setDraft('p', () => text);

beforeEach(() => {
  Object.assign(server, { properties: { logline: 'x', ideas: [idea('a')] }, supported: true, readFails: false });
  useProjectStore.setState({ isCloudProject: () => true });
  localStorage.clear();
  useIdeaStore.setState({ drafts: {} });
});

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

it('fails the save when the ideas cannot be read, rather than writing over them from the offline copy', async () => {
  server.readFails = true;
  type('b');
  await expect(useIdeaStore.getState().addDraft('p')).rejects.toThrow('offline');
  expect(ids(server.properties.ideas)).toEqual(['a']);
  expect(server.properties.logline).toBe('x');
  expect(draft()).toEqual({ text: 'b', sending: '' });
  expect(localStorage.getItem('opendraft:ideaDraft:p')).toBe('b');
});

it('keeps what is written while an idea is saved, and adds the idea once', async () => {
  type('first');
  const saving = useIdeaStore.getState().addDraft('p');
  // Kept on the device until it is stored, in case the app closes now.
  expect(localStorage.getItem('opendraft:ideaDraft:p')).toBe('first');
  type('second');
  await useIdeaStore.getState().addDraft('p');
  await saving;
  expect((server.properties.ideas as IdeaEntry[]).map((i) => i.text)).toEqual(['a', 'first']);
  expect(draft()).toEqual({ text: 'second', sending: '' });
  expect(localStorage.getItem('opendraft:ideaDraft:p')).toBe('second');
});

it('clears the stored text once the idea is saved, with nothing on screen to do it', async () => {
  type('first');
  await useIdeaStore.getState().addDraft('p');
  expect(localStorage.getItem('opendraft:ideaDraft:p')).toBeNull();
});

it('puts a failed idea back in front of what was written since', async () => {
  server.readFails = true;
  type('first');
  const saving = useIdeaStore.getState().addDraft('p');
  type('second');
  await expect(saving).rejects.toThrow();
  expect(draft().text).toBe('first\nsecond');
});

it('leaves the ideas and the Story Bible alone in each other’s saves, and in every other', async () => {
  server.properties.story_bible = [{ id: 'k', name: 'Key', kind: 'item' }];
  await Promise.all([add('b'), projectApi.changeStoryBible('p', (list) => [...list, { ...list[0], id: 'm' }])]);
  await projectApi.updateProject('p', { properties: { logline: 'y', ideas: [], story_bible: [] } });
  expect(ids(server.properties.ideas)).toEqual(['a', 'b']);
  expect(ids(server.properties.story_bible)).toEqual(['k', 'm']);
});
