/** What Script Health's accessibility checks read from the open project (utils/accessibilityHealth), and the switch that turns them off. */
import type { Node as PmNode } from '@tiptap/pm/model';
import { useEditorStore } from '../stores/editorStore';
import { useLocationStore } from '../stores/locationStore';
import { documentLanguage } from './documentLanguage';
import { healthSwitch } from './healthSwitch';
import type { AccessibilityInput } from './accessibilityHealth';

/** Whether Script Health and its report list the accessibility checks; on unless the writer turned them off. */
export const accessibilitySwitch = healthSwitch('opendraft:accessibilityChecks');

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

/** The accessibility part of Script Health's options: none while the checks are off. */
export function accessibilityHealthOptions(doc: PmNode, on = accessibilitySwitch.isOn()): { accessibility?: AccessibilityInput } {
  return on ? { accessibility: accessibilityInput(doc) } : {};
}
