import { useEditorStore } from '../stores/editorStore';

/**
 * Put a script's own numbering settings in the store: scene numbers shown,
 * locked and lettered, and element numbers. Pass the saved content, or null for
 * a new, imported or blank script. Every setting is always set: one left alone
 * would be the previous script's, and be saved into this one.
 */
export function restoreSceneNumbering(content: Record<string, unknown> | null): void {
  const store = useEditorStore.getState();
  store.setSceneNumbersVisible(content?._sceneNumbersVisible === true);
  store.setSceneNumbersLocked(content?._sceneNumbersLocked === true);
  store.setSceneLetters(content?._sceneLetters === true);
  store.setElementNumbersVisible(content?._elementNumbersVisible !== false);
}
