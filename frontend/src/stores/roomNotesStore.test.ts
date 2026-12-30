import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newSession, type RoomSession } from '../utils/roomNotes';

const server = vi.hoisted(() => ({ properties: {} as Record<string, unknown>, supported: true, offline: false, loseReply: false }));
vi.mock('../services/deviceProjectSync', () => ({ wakeDeviceProjectSync: vi.fn(), forgetDeviceSyncStatus: vi.fn() }));
vi.mock('../services/cloudApi', () => ({
  cloudApi: {
    getProject: async (id: string) => {
      if (server.offline) throw new Error('offline');
      return { id, properties: structuredClone(server.properties) };
    },
    updateProject: async (id: string, data: { properties: Record<string, unknown> }) => {
      await Promise.resolve();
      // Written whole, keeping the lists that were not sent, as the server does.
      const { story_bible, ideas, room_notes } = server.properties;
      server.properties = structuredClone({ story_bible, ideas, room_notes, ...data.properties });
      if (!server.supported) delete server.properties.room_notes;
      if (server.loseReply) throw new Error('timed out');
      return { id, properties: structuredClone(server.properties) };
    },
  },
}));
vi.mock('../services/offlineCloud', () => ({
  offlineCloud: { getProject: async (id: string) => ({ id, properties: structuredClone(server.properties) }) },
}));
const { useRoomNotesStore } = await import('./roomNotesStore');
const { useProjectStore } = await import('./projectStore');
const { projectApi } = await import('../services/projectApi');

const session = (id: string, notes = ''): RoomSession => ({ ...newSession(id, new Date(2027, 0, 4)), notes });
const stored = () => (server.properties.room_notes as RoomSession[]).map((s) => [s.id, s.notes]);
const room = () => useRoomNotesStore.getState();
const type = (id: string, text: string) => room().typeNotes('p', room().sessions.find((s) => s.id === id)!, text);

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  Object.assign(server, { properties: { logline: 'x', ideas: [{ id: 'i' }], room_notes: [session('a', 'Cold open')] }, supported: true, offline: false, loseReply: false });
  useProjectStore.setState({ isCloudProject: () => true });
  localStorage.clear();
  useRoomNotesStore.setState({ projectId: null, drafts: {}, unsaved: null });
  await room().load('p');
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('saves typed notes at a pause, without the writer leaving the box', async () => {
  type('a', 'Cold open on');
  type('a', 'Cold open on the quay');
  expect(stored()).toEqual([['a', 'Cold open']]);
  await vi.advanceTimersByTimeAsync(2000);
  expect(stored()).toEqual([['a', 'Cold open on the quay']]);
  expect(room().drafts).toEqual({});
  expect(localStorage.length).toBe(0);
  expect(server.properties).toMatchObject({ logline: 'x', ideas: [{ id: 'i' }] });
});

it('keeps what was typed while a save was on its way', async () => {
  type('a', 'one');
  const saving = room().saveNotes('p');
  type('a', 'one two');
  await saving;
  await vi.advanceTimersByTimeAsync(2000);
  expect(stored()).toEqual([['a', 'one two']]);
});

it('keeps the notes on the device when they cannot be stored, and stores them the next time', async () => {
  server.offline = true;
  type('a', 'typed on the train');
  await room().saveNotes('p');
  expect(room().unsaved).toBe('offline');
  // The app is closed and opened again.
  useRoomNotesStore.setState({ projectId: null, drafts: {}, unsaved: null });
  server.offline = false;
  await room().load('p');
  expect(room().drafts.a.text).toBe('typed on the train');
  await vi.advanceTimersByTimeAsync(0);
  expect(stored()).toEqual([['a', 'typed on the train']]);
});

it('keeps both when another device wrote in the same session', async () => {
  type('a', 'Cold open, from here');
  server.properties.room_notes = [session('a', 'Cold open, from there'), session('b')];
  await room().saveNotes('p');
  expect(stored()).toEqual([['a', 'Cold open, from there\n\nCold open, from here'], ['b', '']]);
});

it('puts a session back that was deleted elsewhere while it was being written in', async () => {
  type('a', 'still typing');
  server.properties.room_notes = [];
  await room().saveNotes('p');
  expect(stored()).toEqual([['a', 'still typing']]);
});

it('deletes a session with what was typed in it, and gives both back for Undo', async () => {
  type('a', 'unsaved line');
  const gone = await room().remove('p', room().sessions[0]);
  await vi.advanceTimersByTimeAsync(2000);
  expect(stored()).toEqual([]);
  expect(gone.notes).toBe('unsaved line');
});

it('gives back notes saved a moment before the session was deleted', async () => {
  const shown = room().sessions[0];
  type('a', 'the last line');
  // Clicking Delete leaves the box, which saves; the button still holds the session as it was shown.
  const saving = room().saveNotes('p');
  const gone = await room().remove('p', shown);
  await saving;
  expect(gone.notes).toBe('the last line');
  expect(stored()).toEqual([]);
});

it('does not write the notes twice when a save was stored but its reply was lost', async () => {
  server.properties.room_notes = [session('a', 'From there')];
  server.loseReply = true;
  type('a', 'one');
  await room().saveNotes('p');
  type('a', 'one two');
  await room().saveNotes('p');
  server.loseReply = false;
  type('a', 'one two three');
  await room().saveNotes('p');
  expect(stored()).toEqual([['a', 'From there\n\none two three']]);
  expect(room().drafts).toEqual({});
});

it('says so when the server is too old to keep them', async () => {
  server.supported = false;
  await expect(room().change('p', (list) => [...list, session('b')])).rejects.toThrow('newer version');
});

it('leaves the room notes alone when ideas or other properties are saved from an older copy', async () => {
  const older = { logline: 'new', room_notes: [] } as never;
  await projectApi.updateProject('p', { properties: older });
  await projectApi.changeIdeas('p', (list) => list);
  expect(stored()).toEqual([['a', 'Cold open']]);
  expect(server.properties.logline).toBe('new');
});
