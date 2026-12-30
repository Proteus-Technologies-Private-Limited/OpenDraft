import { beforeEach, describe, expect, it, vi } from 'vitest';
import { changedSeriesPages, SERIES_PAGE_PROPERTY, withoutSeriesPitch } from '../utils/seriesPitch';

const PAGES = Object.values(SERIES_PAGE_PROPERTY);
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
const { saveWritersGuide } = await import('./writersGuideSave');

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

  it('keeps what is written in the Writers’ Guide, and only that', async () => {
    const kept: string[][] = [];
    server.properties.series_dos = 'Be kind.';
    await saveWritersGuide('p', { logline: 'New.', world: 'A lab.', formula: 'A leap.' }, (_stored, fields) => kept.push(fields));
    expect(server.properties).toMatchObject({ logline: 'New.', series_world: 'A lab.', series_formula: 'A leap.', series_tone: 'Warm.', series_dos: 'Be kind.' });
    expect(kept).toEqual([['logline'], ['world', 'formula']]);
  });

  it('leaves the guide’s pages alone when a tab opened before them saves', async () => {
    Object.assign(server.properties, { series_format: 'An hour.', series_formula: 'A leap.', series_dos: 'Be kind.', series_donts: 'No dogs die.' });
    await projectApi.updateProject('p', { properties: { logline: 'y', series_format: '', series_formula: 'Old.', series_dos: '', series_donts: '' } });
    await projectApi.changeSeasonBoard('p', () => []).catch(() => {});
    expect(server.properties).toMatchObject({ logline: 'y', series_format: 'An hour.', series_formula: 'A leap.', series_dos: 'Be kind.', series_donts: 'No dogs die.' });
  });

  it('counts the premise as kept when the server drops the guide’s pages', async () => {
    server.supported = false;
    const kept: string[][] = [];
    await expect(saveWritersGuide('p', { logline: 'New.', donts: 'x' }, (_stored, fields) => kept.push(fields))).rejects.toThrow();
    expect(kept).toEqual([['logline']]);
  });

  it('sends from Project Properties only the pages changed there', () => {
    const before = { logline: 'x', series_world: 'City.', series_tone: 'Warm.' };
    expect(changedSeriesPages(before, { ...before, logline: 'y', series_tone: '' })).toEqual({ series_tone: '' });
    expect(changedSeriesPages(before, before)).toEqual({});
    expect(withoutSeriesPitch(before)).toEqual({ logline: 'x' });
  });
});
