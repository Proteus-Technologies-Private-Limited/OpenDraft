/** The other episodes of the open script's project, read for its budget: their schedules can have its scenes, and theirs is a budget to start from. */
import { useProjectStore } from '../stores/projectStore';
import { episodeScripts } from '../utils/seriesReports';
import { readSeriesScript, type SeriesScript } from '../utils/seriesBudget';
import { projectApi } from './projectApi';
import { scriptApi } from './scriptApi';

export interface OtherEpisodes {
  /** The open script's id; null when it is in no project yet. */
  scriptId: string | null;
  scripts: SeriesScript[];
  /** Titles of those that could not be read. */
  unread: string[];
}

/** Reads one script at a time, as the other reports on a project do; `onProgress` hears how many of how many are done. */
export async function readOtherEpisodes(onProgress?: (done: number, total: number) => void): Promise<OtherEpisodes> {
  const { currentProject, currentScriptId: scriptId } = useProjectStore.getState();
  const found: OtherEpisodes = { scriptId: scriptId ?? null, scripts: [], unread: [] };
  if (!currentProject || !scriptId) return found;
  const list = episodeScripts(await projectApi.listScripts(currentProject.id)).filter((s) => s.id !== scriptId);
  for (const [i, { id, title }] of list.entries()) {
    onProgress?.(i, list.length);
    try {
      found.scripts.push(readSeriesScript(id, title, (await scriptApi.getScript(currentProject.id, id)).content));
    } catch (err) {
      console.error('[budget] could not read', title, err);
      found.unread.push(title);
    }
  }
  return found;
}
