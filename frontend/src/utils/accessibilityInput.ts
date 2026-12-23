/** What Script Health's accessibility checks read from the open project (utils/accessibilityHealth), and the switch that turns them off. */
import type { Node as PmNode } from '@tiptap/pm/model';
import { useEditorStore } from '../stores/editorStore';
import { useLocationStore } from '../stores/locationStore';
import { documentLanguage } from './documentLanguage';
import type { AccessibilityInput } from './accessibilityHealth';

const CHECKS_KEY = 'opendraft:accessibilityChecks';

/** Whether Script Health and its report list the accessibility checks; on unless the writer turned them off. */
export function accessibilityChecksOn(): boolean {
  try {
    return localStorage.getItem(CHECKS_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setAccessibilityChecksOn(on: boolean): void {
  try {
    if (on) localStorage.removeItem(CHECKS_KEY);
    else localStorage.setItem(CHECKS_KEY, 'off');
  } catch {
    // Private mode: the choice lasts until the dialog closes.
  }
}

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
export function accessibilityHealthOptions(doc: PmNode, on = accessibilityChecksOn()): { accessibility?: AccessibilityInput } {
  return on ? { accessibility: accessibilityInput(doc) } : {};
}
