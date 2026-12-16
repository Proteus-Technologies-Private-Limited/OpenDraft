/** What Script Health's accessibility checks read from the open project (utils/accessibilityHealth). */
import type { Node as PmNode } from '@tiptap/pm/model';
import { useEditorStore } from '../stores/editorStore';
import { useLocationStore } from '../stores/locationStore';
import { documentLanguage } from './documentLanguage';
import type { AccessibilityInput } from './accessibilityHealth';

export function accessibilityInput(doc: PmNode): AccessibilityInput {
  const s = useEditorStore.getState();
  return {
    language: documentLanguage(doc.toJSON()),
    beats: s.beats,
    boards: s.visualBoards,
    characters: s.characterProfiles,
    locations: useLocationStore.getState().locations,
  };
}
