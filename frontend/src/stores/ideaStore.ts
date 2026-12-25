/**
 * The project's Idea Inbox, shared by the project's Ideas tab, Tools → Idea
 * Inbox and Scene Details (utils/ideaInbox).
 *
 * Each change is made to the list as it is stored at that moment, read again
 * first, because another device may have added ideas since. One save at a
 * time, and the list here changes only once it has been stored.
 */
import { create } from 'zustand';
import type { IdeaEntry } from '../services/api';
import { wakeDeviceProjectSync } from '../services/deviceProjectSync';
import { projectApi } from '../services/projectApi';
import { t } from '../i18n';

interface IdeaState {
  projectId: string | null;
  ideas: IdeaEntry[];
  error: string | null;
  load: (projectId: string) => Promise<void>;
  /** Store a change. Rejects when it could not be stored. */
  change: (projectId: string, apply: (ideas: IdeaEntry[]) => IdeaEntry[]) => Promise<void>;
}

let queue: Promise<unknown> = Promise.resolve();

export const useIdeaStore = create<IdeaState>((set, get) => {
  /** After the saves under way, so a slow read never puts back an older list. */
  const inTurn = <T,>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work);
    queue = run.catch(() => {});
    return run;
  };

  return {
    projectId: null,
    ideas: [],
    error: null,

    load: (projectId) => {
      if (get().projectId !== projectId) set({ projectId, ideas: [], error: null });
      return inTurn(async () => {
        try {
          const project = await projectApi.getProject(projectId);
          if (get().projectId === projectId) set({ ideas: project.properties?.ideas ?? [], error: null });
        } catch (err) {
          console.warn('[ideas] could not load the inbox', err);
          if (get().projectId === projectId) set({ error: err instanceof Error ? err.message : String(err) });
        }
      });
    },

    change: (projectId, apply) => inTurn(async () => {
      const fresh = await projectApi.getProject(projectId);
      const ideas = apply(fresh.properties?.ideas ?? []);
      const updated = await projectApi.updateProject(projectId, { properties: { ...fresh.properties, ideas } });
      // A server from before the inbox accepts the ideas and drops them.
      if (!updated.properties?.ideas) throw new Error(t('story:ideas.serverTooOld'));
      wakeDeviceProjectSync(projectId);
      if (get().projectId === projectId) set({ ideas: updated.properties.ideas, error: null });
    }),
  };
});
