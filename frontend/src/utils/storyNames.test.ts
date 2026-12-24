import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type LocationEntry } from '../services/api';
import { useLocationStore } from '../stores/locationStore';
import { useProjectStore } from '../stores/projectStore';
import { currentStoryNames, loadStoryNames } from './storyNames';
import { findStoryNames } from './storyLinks';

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
