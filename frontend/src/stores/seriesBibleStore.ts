/**
 * The open project's shared Story Bible (utils/seriesBible).
 *
 * A change shows at once and is then saved to the project, one at a time and
 * onto the list as it is stored by then (projectApi.changeStoryBible). One
 * that cannot be saved is taken back, so the list never keeps showing
 * something that was lost.
 */
import { create } from 'zustand';
import { projectApi } from '../services/projectApi';
import { readStoryBible, type BibleEntry } from '../utils/storyBible';

interface SeriesBibleState {
  /** The project the entries belong to; null before any was read. */
  projectId: string | null;
  entries: BibleEntry[];
  status: 'loading' | 'ready' | 'failed';
  load: (projectId: string) => Promise<void>;
  /** Make a change. Rejects when it could not be saved, so each caller words its own failure. */
  change: (projectId: string, edit: (entries: BibleEntry[]) => BibleEntry[]) => Promise<void>;
}

let saving: Promise<unknown> = Promise.resolve();
let waiting = 0;

export const useSeriesBibleStore = create<SeriesBibleState>((set, get) => ({
  projectId: null,
  entries: [],
  status: 'loading',

  load: async (projectId) => {
    if (get().projectId !== projectId) set({ projectId, entries: [], status: 'loading' });
    try {
      await saving.catch(() => undefined);
      const project = await projectApi.getProject(projectId);
      if (get().projectId !== projectId || waiting) return;
      set({ entries: readStoryBible({ entries: project.properties?.story_bible }), status: 'ready' });
    } catch (err) {
      console.error('[series bible] could not read the project’s Story Bible', err);
      if (get().projectId === projectId) set({ status: 'failed' });
    }
  },

  change: async (projectId, edit) => {
    if (get().projectId === projectId) set((s) => ({ entries: edit(s.entries) }));
    waiting++;
    const save = saving.catch(() => undefined).then(() => projectApi.changeStoryBible(projectId, edit));
    saving = save;
    try {
      const stored = await save;
      waiting--;
      if (!waiting && get().projectId === projectId) set({ entries: stored, status: 'ready' });
    } catch (err) {
      waiting--;
      if (get().projectId === projectId) await get().load(projectId);
      throw err;
    }
  },
}));
