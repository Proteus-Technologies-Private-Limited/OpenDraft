/**
 * The Idea Inbox: ideas written down for a project before they have a place,
 * then filed under a script or one of its scenes.
 *
 * Ideas belong to the project (`properties.ideas`), so they can be added
 * without opening a script, and they reach the writer's other devices the way
 * the project's other details do. Filing keeps the idea in the project and
 * records where it belongs; the script's text is never changed by it.
 *
 * A scene is known by its heading's stable id (utils/beatScenes). A script that
 * is not open cannot be given one, so an idea filed from the project screen
 * goes by the scene's heading and place until the script is next opened. So does
 * one whose scene lost its id: the script was closed unsaved, or an older
 * version was restored.
 */
import type { JSONContent } from '@tiptap/core';
import type { IdeaEntry, ProjectProperties } from '../services/api';
import { sceneUidOf } from './beatScenes';
import { jsonBlockText } from './nodeText';
import { scenePlaceNumber } from './scenePlace';

/** A scene as an idea can be filed under it. */
export interface IdeaScene {
  uid: string | null;
  heading: string;
  /** Place in the script, from 0. */
  index: number;
}

export interface NumberedIdeaScene extends IdeaScene {
  /** The number shown for the scene. */
  number: string;
}

/** Where an idea goes: null for back to the unsorted ones. */
export type IdeaPlace = { scriptId: string; scene: IdeaScene | null } | null;

/** Project properties to save without touching the inbox, which may have changed since they were read. */
export function withoutIdeas<P extends Partial<ProjectProperties>>(properties: P): Omit<P, 'ideas'> {
  const rest = { ...properties };
  delete rest.ideas;
  return rest;
}

export function newIdea(id: string, text: string, now: Date): IdeaEntry {
  return { id, text: text.trim(), created: now.toISOString(), script_id: '', scene_uid: '', scene_heading: '', scene_index: 0 };
}

export function fileIdea(idea: IdeaEntry, place: IdeaPlace): IdeaEntry {
  return {
    ...idea,
    script_id: place?.scriptId ?? '',
    scene_uid: place?.scene?.uid ?? '',
    scene_heading: place?.scene?.heading ?? '',
    scene_index: place?.scene?.index ?? 0,
  };
}

/** Ideas brought in with a project whose scripts were given new ids. One whose script did not come across is unsorted. */
export function withScriptIds(ideas: readonly IdeaEntry[], ids: ReadonlyMap<string, string>): IdeaEntry[] {
  return ideas.map((idea) => {
    const scriptId = idea.script_id && ids.get(idea.script_id);
    return scriptId ? { ...idea, script_id: scriptId } : fileIdea(idea, null);
  });
}

/** Whether the idea is filed under one scene rather than a whole script. */
export const hasScene = (idea: IdeaEntry): boolean => !!(idea.scene_uid || idea.scene_heading);

const headingKey = (heading: string) => heading.replace(/\s+/g, ' ').trim().toLocaleUpperCase();

/** The scene an idea is filed under, or null when the script no longer has it. */
export function sceneOfIdea<S extends IdeaScene>(idea: IdeaEntry, scenes: readonly S[]): S | null {
  const own = idea.scene_uid && scenes.find((s) => s.uid === idea.scene_uid);
  if (own) return own;
  const wanted = headingKey(idea.scene_heading);
  if (!wanted) return null;
  let best: S | null = null;
  for (const scene of scenes) {
    if (headingKey(scene.heading) !== wanted) continue;
    // With another id, it is another scene that has the same heading.
    if (idea.scene_uid && scene.uid) continue;
    if (!best || Math.abs(scene.index - idea.scene_index) < Math.abs(best.index - idea.scene_index)) best = scene;
  }
  return best;
}

/** The scenes of a saved script, as the Beat Board counts them. */
export function scenesInContent(content: unknown): NumberedIdeaScene[] {
  const blocks = (content as JSONContent | null)?.content;
  if (!Array.isArray(blocks)) return [];
  const out: NumberedIdeaScene[] = [];
  const seen = new Set<string>();
  for (const node of blocks) {
    if (node?.type !== 'sceneHeading') continue;
    const heading = jsonBlockText(node).trim();
    if (!heading) continue;
    // A copy of a heading shares its id, which belongs to the first of them.
    let uid = sceneUidOf(node.attrs);
    if (uid && seen.has(uid)) uid = null;
    if (uid) seen.add(uid);
    const own = node.attrs?.sceneNumber;
    out.push({ uid, heading, index: out.length, number: own != null && String(own).trim() ? String(own) : scenePlaceNumber(out.length, false) });
  }
  return out;
}

const newestFirst = (a: IdeaEntry, b: IdeaEntry) => b.created.localeCompare(a.created);

export interface SortedIdeas {
  /** Not filed yet, newest first. */
  unsorted: IdeaEntry[];
  /** The scripts that have ideas, in the project's order, each with its own in scene order. */
  filed: Array<{ scriptId: string; title: string; ideas: IdeaEntry[] }>;
}

/** The inbox as it is listed. An idea whose script was deleted is unsorted again. */
export function sortIdeas(ideas: readonly IdeaEntry[], scripts: readonly { id: string; title: string }[]): SortedIdeas {
  const known = new Set(scripts.map((s) => s.id));
  return {
    unsorted: ideas.filter((i) => !known.has(i.script_id)).sort(newestFirst),
    filed: scripts
      .map((s) => ({
        scriptId: s.id,
        title: s.title,
        // Ideas for the whole script come before those for its scenes.
        ideas: ideas.filter((i) => i.script_id === s.id).sort((a, b) =>
          Number(hasScene(a)) - Number(hasScene(b)) || a.scene_index - b.scene_index || newestFirst(a, b)),
      }))
      .filter((group) => group.ideas.length > 0),
  };
}
