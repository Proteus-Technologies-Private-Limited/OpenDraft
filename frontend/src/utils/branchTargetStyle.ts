/** How the open script, or a saved one, prints where its choices lead (utils/branches). */
import { useEditorStore } from '../stores/editorStore';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import type { FormattingTemplate } from '../stores/formattingTypes';
import type { TargetStyle } from './branches';

export function targetStyleOf(tpl: Pick<FormattingTemplate, 'rules'> | null | undefined, numbers: boolean): TargetStyle {
  return { numbers, capitals: tpl?.rules?.sceneHeading?.textTransform === 'uppercase' };
}

export function activeTargetStyle(): TargetStyle {
  return targetStyleOf(useFormattingTemplateStore.getState().getActiveTemplate(), useEditorStore.getState().sceneNumbersVisible);
}
