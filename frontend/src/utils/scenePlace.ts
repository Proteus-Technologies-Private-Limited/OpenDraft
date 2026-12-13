/**
 * The number a scene shows when it carries none of its own: its place in the
 * script, as the Navigator shows it — 3, or C in a format that letters its
 * scenes (FormattingTemplate.sceneLetters).
 */
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { plainSceneNumber } from './sceneNumbers';

/** Whether the script's format letters its scenes. */
export function activeSceneLetters(): boolean {
  try {
    return useFormattingTemplateStore.getState().getActiveTemplate().sceneLetters === true;
  } catch {
    return false;
  }
}

/** Scene `index` (from 0) by its place: "3", or "C" when the format letters scenes. */
export function scenePlaceNumber(index: number, letters = activeSceneLetters()): string {
  return plainSceneNumber(index, letters);
}
