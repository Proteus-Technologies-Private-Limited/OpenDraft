/**
 * The project's Idea Inbox, shared by the project's Ideas tab, Tools → Idea
 * Inbox and Scene Details (utils/ideaInbox).
 *
 * Each change is made to the list as it is stored at that moment, read again
 * first, because another device may have added ideas since. One save at a
 * time, and the list here changes only once it has been stored.
 *
 * The text being written is kept here too, rather than in the box it is typed
 * in: a save can outlast the dialog, and must then still clear the text it
 * stored, and nothing written since.
 */
import { create } from 'zustand';
import type { IdeaEntry } from '../services/api';
import { wakeDeviceProjectSync } from '../services/deviceProjectSync';
import { IdeasUnsupportedError, projectApi } from '../services/projectApi';
import { t } from '../i18n';
import { newIdea } from '../utils/ideaInbox';
import { uuid } from '../utils/uuid';

interface IdeaState {
  projectId: string | null;
  ideas: IdeaEntry[];
  error: string | null;
  /** The idea being written for each project. */
  drafts: Record<string, IdeaDraft>;
  load: (projectId: string) => Promise<void>;
  setDraft: (projectId: string, edit: (text: string) => string) => void;
  /** Save what is written as a new idea. Rejects, with the text back in the box, when it could not be stored. */
  addDraft: (projectId: string) => Promise<void>;
  /** Store a change. Rejects when it could not be stored. */
  change: (projectId: string, apply: (ideas: IdeaEntry[]) => IdeaEntry[]) => Promise<void>;
}

interface IdeaDraft {
  text: string;
  /** The text of an idea on its way to being stored, out of the box meanwhile; '' when none is. */
  sending: string;
}

// The text is kept on the device until it is stored, so an idea written with no connection is not lost.
const draftKey = (projectId: string) => `opendraft:ideaDraft:${projectId}`;
const readDraft = (projectId: string): IdeaDraft => {
  try { return { text: localStorage.getItem(draftKey(projectId)) ?? '', sending: '' }; } catch { return { text: '', sending: '' }; }
};
const whole = ({ text, sending }: IdeaDraft) => [sending, text].filter((part) => part.trim()).join('\n');
function keepDraft(projectId: string, draft: IdeaDraft) {
  try {
    if (whole(draft)) localStorage.setItem(draftKey(projectId), whole(draft));
    else localStorage.removeItem(draftKey(projectId));
  } catch { /* the box still holds it */ }
}

let queue: Promise<unknown> = Promise.resolve();

export const useIdeaStore = create<IdeaState>((set, get) => {
  /** After the saves under way, so a slow read never puts back an older list. */
  const inTurn = <T,>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work);
    queue = run.catch(() => {});
    return run;
  };
  const updateDraft = (projectId: string, edit: (draft: IdeaDraft) => IdeaDraft) => {
    const draft = edit(get().drafts[projectId] ?? readDraft(projectId));
    set((s) => ({ drafts: { ...s.drafts, [projectId]: draft } }));
    keepDraft(projectId, draft);
  };

  return {
    projectId: null,
    ideas: [],
    error: null,
    drafts: {},

    setDraft: (projectId, edit) => updateDraft(projectId, (draft) => ({ ...draft, text: edit(draft.text) })),

    addDraft: async (projectId) => {
      const { text, sending } = get().drafts[projectId] ?? readDraft(projectId);
      if (sending || !text.trim()) return;
      updateDraft(projectId, () => ({ text: '', sending: text }));
      const idea = newIdea(uuid(), text, new Date());
      try {
        await get().change(projectId, (list) => [...list, idea]);
        updateDraft(projectId, (draft) => ({ ...draft, sending: '' }));
      } catch (err) {
        updateDraft(projectId, (draft) => ({ text: whole(draft), sending: '' }));
        throw err;
      }
    },

    load: (projectId) => {
      if (!get().drafts[projectId]) set((s) => ({ drafts: { ...s.drafts, [projectId]: readDraft(projectId) } }));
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
      let ideas: IdeaEntry[];
      try {
        ideas = await projectApi.changeIdeas(projectId, apply);
      } catch (err) {
        throw err instanceof IdeasUnsupportedError ? new Error(t('story:ideas.serverTooOld')) : err;
      }
      wakeDeviceProjectSync(projectId);
      if (get().projectId === projectId) set({ ideas, error: null });
    }),
  };
});
