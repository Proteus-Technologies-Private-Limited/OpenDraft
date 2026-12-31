/** Whether Script Health's action line check runs on the open script (utils/actionLines), and its switch. */
import type { Node as PmNode } from '@tiptap/pm/model';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { useEditorStore } from '../stores/editorStore';
import { scriptIsEnglish } from './acceptTagSuggestions';
import type { ActionLinesInput } from './actionLines';
import { healthSwitch } from './healthSwitch';

/** Off until the writer turns it on: how to write action is a matter of taste. */
export const actionLinesSwitch = healthSwitch('opendraft:actionLinesCheck', false);

/** Formats whose action is not read as pictures on a screen ("we hear" is no slip in a radio play), or kept in table cells (AV). */
const NOT_FOR_THE_SCREEN = new Set(['Audio', 'Stage', 'Prose', 'Comics', 'AV']);
export const isForTheScreen = (template: Pick<FormattingTemplate, 'scriptTypeGroup'>) => !NOT_FOR_THE_SCREEN.has(template.scriptTypeGroup ?? '');

/** The action line part of Script Health's options: none while the check is off, or where it does not apply. */
export function actionLinesHealthOptions(
  doc: PmNode, template: Pick<FormattingTemplate, 'scriptTypeGroup'>, on = actionLinesSwitch.isOn(),
): { actionLines?: ActionLinesInput } {
  return on && isForTheScreen(template) && scriptIsEnglish(doc)
    ? { actionLines: { characters: useEditorStore.getState().characterProfiles } } : {};
}
