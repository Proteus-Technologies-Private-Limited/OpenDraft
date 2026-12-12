/**
 * Page targets per scene (Scene Details) and their totals for an act or a
 * Section, as the Outline shows them.
 */
import type { Node } from '@tiptap/pm/model';
import { readSceneDetails, SCENE_DETAILS_ATTR } from './sceneDetails';
import { topLevelSceneHeadingPositions } from './sceneHeadingPositions';

/** Each Outline scene's page target, in script order; 0 where none is set. */
export function scenePageTargets(doc: Node): number[] {
  return topLevelSceneHeadingPositions(doc).map((pos) => readSceneDetails(doc.nodeAt(pos)?.attrs[SCENE_DETAILS_ATTR]).pageTarget ?? 0);
}

export interface TargetProgress {
  /** Pages written in the scenes that have a target. */
  pages: number;
  /** Their targets added up. */
  target: number;
}

/** Progress of the given scenes against their targets; null when none of them has one. */
export function targetProgress(sceneIndexes: Iterable<number>, lengths: readonly number[], targets: readonly number[]): TargetProgress | null {
  let pages = 0;
  let target = 0;
  for (const i of sceneIndexes) {
    if (!targets[i]) continue;
    target += targets[i];
    pages += lengths[i] ?? 0;
  }
  return target > 0 ? { pages, target } : null;
}
