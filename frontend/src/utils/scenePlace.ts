/**
 * The number a scene shows when it carries none of its own: its place in the
 * script, as the Navigator shows it — 3, or C in a script whose scenes are
 * lettered (editorStore.sceneLetters).
 */
import { useEditorStore } from '../stores/editorStore';
import { plainSceneNumber } from './sceneNumbers';

/** Whether the open script letters its scenes. */
export function activeSceneLetters(): boolean {
  return useEditorStore.getState().sceneLetters === true;
}

/** Scene `index` (from 0) by its place: "3", or "C" when the script letters scenes. */
export function scenePlaceNumber(index: number, letters = activeSceneLetters()): string {
  return plainSceneNumber(index, letters);
}
