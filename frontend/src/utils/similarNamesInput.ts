/** What Script Health's similar names check reads from the open project (utils/similarNames), and its switch. */
import { useEditorStore } from '../stores/editorStore';
import { healthSwitch } from './healthSwitch';
import type { SimilarNamesInput } from './similarNames';

export const similarNamesSwitch = healthSwitch('opendraft:similarNamesCheck');

/** The similar names part of Script Health's options: none while the check is off. */
export function similarNamesHealthOptions(on = similarNamesSwitch.isOn()): { similarNames?: SimilarNamesInput } {
  return on ? { similarNames: { characters: useEditorStore.getState().characterProfiles } } : {};
}
