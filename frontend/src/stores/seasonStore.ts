/**
 * The project's Season Board (utils/seasonBoard), for the project's Season tab.
 *
 * A change shows at once and is saved behind it, made again to the board as it
 * is stored by then, because another device may have changed it since. One that
 * could not be saved stays on the board and goes with the next save, or when
 * the writer tries again, so nothing typed is lost to a dropped connection.
 */
import { create } from 'zustand';
import { wakeDeviceProjectSync } from '../services/deviceProjectSync';
import { projectApi, SeasonUnsupportedError } from '../services/projectApi';
import { t } from '../i18n';
import type { SeasonEdit, SeasonItem } from '../utils/seasonBoard';

interface SeasonState {
  /** The project the board belongs to; null before any was read. */
  projectId: string | null;
  items: SeasonItem[];
  status: 'loading' | 'ready' | 'failed';
  /** Why the board could not be read, or the last changes could not be saved. */
  error: string | null;
  load: (projectId: string) => Promise<void>;
  change: (projectId: string, edit: SeasonEdit) => Promise<void>;
  /** Save what is still waiting to be saved. */
  save: (projectId: string) => Promise<void>;
}

/** Changes not stored yet, by project, oldest first. */
const waiting = new Map<string, SeasonEdit[]>();
const waitingFor = (projectId: string) => waiting.get(projectId) ?? [];
const applyAll = (edits: SeasonEdit[], items: SeasonItem[]) => edits.reduce((list, edit) => edit(list), items.filter(Boolean));

let queue: Promise<unknown> = Promise.resolve();
/** One read or save at a time, so a slow read never puts back an older board. */
function inTurn(work: () => Promise<void>): Promise<void> {
  const run = queue.then(work);
  queue = run;
  return run;
}

const reason = (err: unknown) => (err instanceof SeasonUnsupportedError ? t('projects:season.serverTooOld')
  : err instanceof Error ? err.message : String(err));

export const useSeasonStore = create<SeasonState>((set, get) => ({
  projectId: null,
  items: [],
  status: 'loading',
  error: null,

  load: (projectId) => {
    if (get().projectId !== projectId) set({ projectId, items: [], status: 'loading', error: null });
    const read = inTurn(async () => {
      try {
        const project = await projectApi.getProject(projectId);
        if (get().projectId !== projectId) return;
        const edits = waitingFor(projectId);
        set((s) => ({
          items: applyAll(edits, project.properties?.season_board ?? []), status: 'ready', error: edits.length ? s.error : null,
        }));
      } catch (err) {
        console.warn('[season] could not read the board', err);
        // One already on screen stays there.
        if (get().projectId === projectId && get().status !== 'ready') set({ status: 'failed', error: reason(err) });
      }
    });
    // Changes left from before go now; failing again says so again.
    return waitingFor(projectId).length ? read.then(() => get().save(projectId)) : read;
  },

  change: (projectId, edit) => {
    waiting.set(projectId, [...waitingFor(projectId), edit]);
    if (get().projectId === projectId) set((s) => ({ items: edit(s.items) }));
    return get().save(projectId);
  },

  save: (projectId) => inTurn(async () => {
    const edits = waitingFor(projectId);
    if (!edits.length) return;
    try {
      const stored = await projectApi.changeSeasonBoard(projectId, (items) => applyAll(edits, items));
      const later = waitingFor(projectId).slice(edits.length);
      waiting.set(projectId, later);
      wakeDeviceProjectSync(projectId);
      if (get().projectId === projectId) set({ items: applyAll(later, stored), status: 'ready', error: null });
    } catch (err) {
      console.error('[season] could not save the board', err);
      if (get().projectId === projectId) set({ error: reason(err) });
    }
  }),
}));
