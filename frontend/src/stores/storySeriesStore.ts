/**
 * The setups and payoffs marked in every script of the open project, so a
 * setup in one episode can be paid off in another (utils/setupPayoff).
 *
 * Read only when asked for, one script at a time, and a script that has not
 * been saved since it was last read is not read again.
 */
import { create } from 'zustand';
import { projectApi } from '../services/projectApi';
import { scriptApi } from '../services/scriptApi';
import { useProjectStore } from './projectStore';
import { savedStoryNotes, type StoryLinkNote, type StoryScript, type StorySeries } from '../utils/setupPayoff';
import { episodeScripts } from '../utils/seriesReports';

interface StorySeriesState {
  /** What `scripts` was read for: the project, and the script open in it. */
  key: string | null;
  scripts: StoryScript[];
  status: 'loading' | 'ready' | 'failed';
  load: (projectId: string, openId: string) => Promise<void>;
}

const keyOf = (projectId: string, openId: string) => JSON.stringify([projectId, openId]);
const read = new Map<string, { savedAt: string; notes: StoryLinkNote[] }>();
let turn = 0;
let running: { key: string; done: Promise<void> } | null = null;

/** `stopped` says the writer has moved to another script, so the rest is not wanted. */
async function readScripts(projectId: string, openId: string, stopped: () => boolean): Promise<StoryScript[]> {
  const found: StoryScript[] = [];
  for (const { id, title, updated_at: savedAt } of episodeScripts(await projectApi.listScripts(projectId))) {
    if (stopped()) break;
    // The open script's notes are in the editor, newer than any saved ones.
    if (id === openId) { found.push({ id, title, notes: [] }); continue; }
    const key = keyOf(projectId, id);
    let known = read.get(key);
    if (!known || known.savedAt !== savedAt) {
      try {
        const { content } = await scriptApi.getScript(projectId, id, { checkLive: false });
        // It may be the script now open, and out of date once that is edited.
        if (stopped()) break;
        known = { savedAt, notes: savedStoryNotes(content) };
        read.set(key, known);
      } catch (err) {
        console.error('[setups and payoffs] could not read', title, err);
        known = undefined;
      }
    }
    found.push({ id, title, notes: known?.notes ?? null });
  }
  return found;
}

export const useStorySeriesStore = create<StorySeriesState>((set, get) => ({
  key: null,
  scripts: [],
  status: 'loading',

  load: (projectId, openId) => {
    const key = keyOf(projectId, openId);
    if (running?.key === key) return running.done;
    // The listed save time only moves once a save has uploaded, so what is known
    // of the open script can't be trusted after it has been edited here.
    read.delete(key);
    if (get().key !== key) set({ key, scripts: [], status: 'loading' });
    const mine = ++turn;
    const stopped = () => turn !== mine;
    const done = readScripts(projectId, openId, stopped).then(
      (scripts) => { if (!stopped()) set({ scripts, status: 'ready' }); },
      (err) => {
        console.error('[setups and payoffs] could not list the project’s scripts', err);
        if (!stopped()) set({ scripts: [], status: 'failed' });
      },
    ).finally(() => { if (running?.done === done) running = null; });
    running = { key, done };
    return done;
  },
}));

/**
 * The series as read for one open script: null while it is being read,
 * undefined when that script is not one of the project's episodes.
 */
export function storySeriesOf(
  state: Pick<StorySeriesState, 'key' | 'scripts' | 'status'>, project: { id: string; shared?: unknown }, openId: string,
): StorySeries | null | undefined {
  if (state.key !== keyOf(project.id, openId) || state.status === 'loading') return null;
  if (state.status === 'ready' && !state.scripts.some((s) => s.id === openId)) return undefined;
  return { scripts: state.scripts, openId, incomplete: state.status === 'failed' || !!project.shared || !allRead(state) };
}

/** Whether every script could be read, for a report that has to say when one could not. */
export const allRead = (state: Pick<StorySeriesState, 'scripts' | 'status'>) =>
  state.status !== 'failed' && state.scripts.every((s) => s.notes);

/** The series for the open script, read now; `unread` says some of it could not be. */
export async function readStorySeries(project: { id: string; shared?: unknown } | null): Promise<{ series?: StorySeries; unread: boolean }> {
  const openId = useProjectStore.getState().currentScriptId;
  if (!project || !openId) return { unread: false };
  const store = useStorySeriesStore.getState();
  await store.load(project.id, openId);
  const state = useStorySeriesStore.getState();
  const series = storySeriesOf(state, project, openId) ?? undefined;
  return { series, unread: !!series && !allRead(state) };
}
