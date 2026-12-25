/** Ideas and the scenes of the script that is open (utils/ideaInbox). */
import type { Editor } from '@tiptap/core';
import type { IdeaEntry } from '../services/api';
import { useIdeaStore } from '../stores/ideaStore';
import { ensureSceneUid, linkableScenes, sceneUidOf, type LinkableScene } from '../utils/beatScenes';
import { hasScene, sceneOfIdea } from '../utils/ideaInbox';

/** The scene with its heading's stable id, given one if it can be. */
export function withSceneUid(editor: Editor, scene: LinkableScene): LinkableScene {
  if (scene.uid || !editor.isEditable) return scene;
  const given = ensureSceneUid(editor.state, scene.pos);
  if (!given) return scene;
  if (given.tr) editor.view.dispatch(given.tr);
  // A suggester's session can refuse the id; the idea then goes by the heading.
  const landed = sceneUidOf(editor.state.doc.nodeAt(scene.pos)?.attrs) === given.uid;
  return landed ? { ...scene, uid: given.uid } : scene;
}

/**
 * Tie ideas filed while the script was closed to their scenes' ids, and note
 * headings that have changed since, so they stay with the scene as it is edited.
 */
export function settleIdeaScenes(editor: Editor, projectId: string, scriptId: string, ideas: readonly IdeaEntry[]): void {
  const scenes = linkableScenes(editor.state.doc);
  // Every idea is matched before any scene is given an id, since that changes what the next one matches.
  const matched = ideas.flatMap((idea) => {
    const scene = idea.script_id === scriptId && hasScene(idea) ? sceneOfIdea(idea, scenes) : null;
    return scene ? [{ idea, scene }] : [];
  });
  const settled = new Map<string, Partial<IdeaEntry>>();
  for (const { idea, scene: found } of matched) {
    const scene = withSceneUid(editor, found);
    // An older version open to read has no id to give; the script itself may still have the idea's.
    if (idea.scene_uid && !scene.uid) continue;
    const now = { scene_uid: scene.uid ?? '', scene_heading: scene.heading, scene_index: scene.index };
    if (now.scene_uid !== idea.scene_uid || now.scene_heading !== idea.scene_heading) settled.set(idea.id, now);
  }
  if (!settled.size) return;
  useIdeaStore.getState().change(projectId, (list) => list.map((i) => ({ ...i, ...settled.get(i.id) })))
    .catch((err) => console.warn('[ideas] could not note the scenes', err));
}
