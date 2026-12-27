/**
 * projectApi — per-project dispatcher that picks `cloudApi` (remote HTTP) or
 * `api` (local SQLite on Tauri / HTTP on web) based on the project's origin
 * stored in projectStore.
 *
 * Same "mode follows the file" rule as scriptApi, lifted up to project-level
 * reads/writes (ProjectList, ProjectView). Without this, a cloud project
 * opened from the project-list "Cloud" tab would have its scripts and
 * metadata served by the local SQLite api and either 404 or silently misroute.
 */

import { useProjectStore } from '../stores/projectStore';
import { api, type IdeaEntry, type ProjectProperties } from './api';
import { cloudApi } from './cloudApi';
import { offlineCloud } from './offlineCloud';
import { forgetLastSessionFor } from './lastSession';
import { forgetDeviceSyncStatus } from './deviceProjectSync';
import { readStoryBible, type BibleEntry } from '../utils/storyBible';
import { withoutStoryBible } from '../utils/seriesBible';
import { withoutIdeas } from '../utils/ideaInbox';
import { readRoomNotes, withoutRoomNotes, type RoomSession } from '../utils/roomNotes';

/** The project is kept on a server that predates the shared Story Bible and dropped it. */
export class StoryBibleUnsupportedError extends Error {}

/** The project is kept on a server that predates the Idea Inbox and dropped the ideas. */
export class IdeasUnsupportedError extends Error {}

/** The project is kept on a server that predates writers' room notes and dropped them. */
export class RoomNotesUnsupportedError extends Error {}

/** Properties to save without the lists that are each saved on their own, which may have changed since they were read. */
const withoutLists = (properties: Partial<ProjectProperties>): Partial<ProjectProperties> =>
  withoutRoomNotes(withoutIdeas(withoutStoryBible(properties)));

function pick(projectId: string) {
  return useProjectStore.getState().isCloudProject(projectId) ? cloudApi : api;
}

export const projectApi = {
  getProject: (id: string) => (pick(id) === cloudApi ? offlineCloud : api).getProject(id),

  listScripts: (projectId: string, includePreview: boolean = false) =>
    (pick(projectId) === cloudApi ? offlineCloud : api).listScripts(projectId, includePreview),

  updateProject: (
    id: string,
    data: { name?: string; color?: string; pinned?: boolean; sort_order?: number; properties?: Partial<ProjectProperties> },
  ) => pick(id).updateProject(id, data.properties ? { ...data, properties: withoutLists(data.properties) } : data),

  /**
   * Change the Story Bible the project's scripts share, and return it as
   * stored. The change is made to the list as it is now, not as the caller
   * last saw it, so an entry added elsewhere in the meantime stays. Read past
   * the offline copy, which could be older.
   */
  changeStoryBible: async (id: string, edit: (entries: BibleEntry[]) => BibleEntry[]): Promise<BibleEntry[]> => {
    const client = pick(id);
    const { properties } = await client.getProject(id);
    const before = readStoryBible({ entries: properties?.story_bible });
    const next = edit(before);
    // Nothing to save, and nothing a server that cannot keep it would lose.
    if (JSON.stringify(next) === JSON.stringify(before)) return before;
    const saved = await client.updateProject(id, { properties: { ...withoutLists(properties), story_bible: next } });
    if (!saved.properties?.story_bible) throw new StoryBibleUnsupportedError('This server does not keep a shared Story Bible.');
    return readStoryBible({ entries: saved.properties.story_bible });
  },

  /**
   * Change the project's Idea Inbox, and return it as stored. Like the Story
   * Bible, the change is made to the list as it is now, read past the offline
   * copy: when that read fails, so does the save.
   */
  changeIdeas: async (id: string, edit: (ideas: IdeaEntry[]) => IdeaEntry[]): Promise<IdeaEntry[]> => {
    const client = pick(id);
    const { properties } = await client.getProject(id);
    const saved = await client.updateProject(id, {
      properties: { ...withoutLists(properties), ideas: edit(properties?.ideas ?? []) },
    });
    if (!saved.properties?.ideas) throw new IdeasUnsupportedError('This server does not keep an Idea Inbox.');
    // Bring the offline copy up to date, so opening the project offline shows the change.
    if (client === cloudApi) void offlineCloud.getProject(id).catch((err) => console.warn('[ideas] could not refresh the offline copy', err));
    return saved.properties.ideas;
  },

  /** Change the project's writers' room notes, and return them as stored; as `changeIdeas` does the ideas. */
  changeRoomNotes: async (id: string, edit: (sessions: RoomSession[]) => RoomSession[]): Promise<RoomSession[]> => {
    const client = pick(id);
    const { properties } = await client.getProject(id);
    const saved = await client.updateProject(id, {
      properties: { ...withoutLists(properties), room_notes: edit(readRoomNotes(properties?.room_notes)) },
    });
    if (!saved.properties?.room_notes) throw new RoomNotesUnsupportedError('This server does not keep room notes.');
    if (client === cloudApi) void offlineCloud.getProject(id).catch((err) => console.warn('[room notes] could not refresh the offline copy', err));
    return readRoomNotes(saved.properties.room_notes);
  },

  deleteProject: async (id: string) => {
    const client = pick(id) === cloudApi ? offlineCloud : api;
    const result = await client.deleteProject(id);
    // Drop the cloud-project marker so a subsequent local create with the
    // same id (extremely unlikely, but cheap to be defensive) doesn't get
    // stuck routing to the cloud.
    useProjectStore.getState().unmarkCloudProject(id);
    forgetLastSessionFor(id);
    forgetDeviceSyncStatus(id);
    return result;
  },
};
