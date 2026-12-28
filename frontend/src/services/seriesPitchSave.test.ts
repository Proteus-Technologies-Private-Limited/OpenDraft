import { beforeEach, describe, expect, it, vi } from 'vitest';
import { changedSeriesPages, withoutSeriesPitch } from '../utils/seriesPitch';

const PAGES = ['series_world', 'series_tone', 'series_season_one', 'series_later_seasons'];
const server = vi.hoisted(() => ({ properties: {} as Record<string, unknown>, supported: true }));
vi.mock('./deviceProjectSync', () => ({ wakeDeviceProjectSync: vi.fn(), forgetDeviceSyncStatus: vi.fn() }));
vi.mock('./cloudApi', () => ({
  cloudApi: {
    getProject: async (id: string) => ({ id, properties: structuredClone(server.properties) }),
    updateProject: async (id: string, data: { properties: Record<string, unknown> }) => {
      // Written whole, keeping the pages that were not sent, as the server does.
      const kept = Object.fromEntries(PAGES.map((key) => [key, server.properties[key] ?? '']));
      server.properties = structuredClone({ ...kept, ...data.properties });
      if (!server.supported) for (const key of PAGES) delete server.properties[key];
      return { id, properties: structuredClone(server.properties) };
    },
  },
}));
vi.mock('./offlineCloud', () => ({ offlineCloud: { getProject: async (id: string) => ({ id, properties: {} }) } }));
const { useProjectStore } = await import('../stores/projectStore');
const { projectApi } = await import('./projectApi');

beforeEach(() => {
  Object.assign(server, { properties: { logline: 'x', series_world: 'A drowned city.', series_tone: 'Warm.' }, supported: true });
  useProjectStore.setState({ isCloudProject: () => true });
});

describe('saving the series pitch', () => {
  it('is left alone by a save from a tab opened before the pages were written', async () => {
    const stale = { logline: 'x', series_world: '', series_tone: 'Old.', dictionary_words: ['tideward'] };
    await projectApi.updateProject('p', { properties: stale });
    expect(server.properties).toMatchObject({ series_world: 'A drowned city.', series_tone: 'Warm.', dictionary_words: ['tideward'] });
  });

  it('writes only the pages given, so one written elsewhere meanwhile stays', async () => {
    await projectApi.changeSeriesPitch('p', { tone: '', seasonOne: 'The tide is late.' });
    expect(server.properties).toMatchObject({ logline: 'x', series_world: 'A drowned city.', series_tone: '', series_season_one: 'The tide is late.' });
  });

  it('says so when the server drops the pages', async () => {
    server.supported = false;
    await expect(projectApi.changeSeriesPitch('p', { world: 'New.' })).rejects.toThrow('series pitch');
  });

  it('sends from Project Properties only the pages changed there', () => {
    const before = { logline: 'x', series_world: 'City.', series_tone: 'Warm.' };
    expect(changedSeriesPages(before, { ...before, logline: 'y', series_tone: '' })).toEqual({ series_tone: '' });
    expect(changedSeriesPages(before, before)).toEqual({});
    expect(withoutSeriesPitch(before)).toEqual({ logline: 'x' });
  });
});
