import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type LocationEntry } from '../services/api';
import { useLocationStore } from '../stores/locationStore';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { useProjectStore } from '../stores/projectStore';
import { useSeriesBibleStore } from '../stores/seriesBibleStore';
import { useStoryLinksStore } from '../stores/storyLinksStore';
import { currentStoryNames, loadStoryNames } from './storyNames';
import { findStoryNames } from './storyLinks';
import { STORY_BIBLE_KEY, newBibleEntry, storyBibleValue } from './storyBible';

const cabin = { id: 'l1', name: 'OLD CABIN', type: 'INT', aliases: ['The Hideout'], description: '' } as unknown as LocationEntry;
const found = (names: ReturnType<typeof currentStoryNames>) => findStoryNames('They reach The Hideout.', names).length;

describe('names with Story Links off', () => {
  beforeEach(() => {
    useLocationStore.setState({ projectId: null, locations: [], loading: false, loaded: false, error: null });
    useProjectStore.setState({ currentProject: { id: 'p1', name: 'P' } as never });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    useProjectStore.setState({ currentProject: null });
  });

  it('reads the locations before looking a name up', async () => {
    vi.spyOn(api, 'listLocations').mockResolvedValue([cabin]);
    expect(found(currentStoryNames())).toBe(0);
    expect(found(await loadStoryNames())).toBe(1);
  });

  it('waits for a read another screen started', async () => {
    let answer: (list: LocationEntry[]) => void = () => {};
    const list = vi.spyOn(api, 'listLocations').mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    void useLocationStore.getState().load('p1');
    const names = loadStoryNames();
    answer([cabin]);
    expect(found(await names)).toBe(1);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('answers with the other names when the locations cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(api, 'listLocations').mockRejectedValue(new Error('offline'));
    expect(found(await loadStoryNames())).toBe(0);
  });
});

describe('entries the project\'s scripts share', () => {
  const sword = { ...newBibleEntry('The Glass Sword', 'item'), id: 'sword' };
  const swords = (names: ReturnType<typeof currentStoryNames>) => findStoryNames('She lifts The Glass Sword.', names).length;

  beforeEach(() => {
    useLocationStore.setState({ projectId: 'p1', locations: [], loading: false, loaded: true, error: null });
    useProjectStore.setState({ currentProject: { id: 'p1', name: 'P' } as never });
    useSeriesBibleStore.setState({ projectId: null, entries: [], status: 'loading' });
    vi.spyOn(api, 'listLocations').mockResolvedValue([]);
    vi.spyOn(api, 'getProject').mockResolvedValue({ id: 'p1', properties: { story_bible: [sword] } } as never);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    useStoryLinksStore.setState({ guest: false });
    useProjectStore.setState({ currentProject: null });
    useSeriesBibleStore.setState({ projectId: null, entries: [], status: 'loading' });
    usePluginDataStore.getState().setAll({});
  });

  it('are read once and named, before the Story Bible is opened', async () => {
    expect(swords(currentStoryNames())).toBe(0);
    expect(swords(await loadStoryNames())).toBe(1);
    await loadStoryNames();
    expect(api.getProject).toHaveBeenCalledTimes(1);
  });

  it('are found once when the script still has its own copy', async () => {
    usePluginDataStore.getState().setAll({ [STORY_BIBLE_KEY]: storyBibleValue([sword]) });
    const [hit] = findStoryNames('She lifts The Glass Sword.', await loadStoryNames());
    expect(hit.element.refs).toHaveLength(1);
  });

  it('stay out of the names of another project', async () => {
    await loadStoryNames();
    useProjectStore.setState({ currentProject: { id: 'p2', name: 'Q' } as never });
    expect(swords(currentStoryNames())).toBe(0);
  });

  it('are neither read nor named for a guest in someone else\'s script', async () => {
    useStoryLinksStore.setState({ guest: true });
    expect(swords(await loadStoryNames())).toBe(0);
    expect(api.getProject).not.toHaveBeenCalled();
  });
});
