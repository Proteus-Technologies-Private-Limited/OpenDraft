/** Whether Script Health's check for long speeches and talking scenes runs (utils/talkingScenes), its switch and its limits. */
import { activeTemplateHints } from '../editor/pagination';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { useEditorStore } from '../stores/editorStore';
import { isForTheScreen } from './actionLinesInput';
import { healthSwitch } from './healthSwitch';
import type { TalkingInput, TalkingLimits } from './talkingScenes';

/** Off until the writer turns it on: some films are all talk, and mean to be. */
export const talkingScenesSwitch = healthSwitch('opendraft:talkingScenesCheck', false);

const LIMITS_KEY = 'opendraft:talkingScenesLimits';
export const DEFAULT_TALKING_LIMITS: TalkingLimits = { speechLines: 8, dialoguePages: 1 };
export const TALKING_LIMIT_RANGE = {
  speechLines: { min: 1, max: 99, step: 1 },
  dialoguePages: { min: 0.5, max: 20, step: 0.5 },
} as const;

/** The limit typed, or null when it is not one the check can use. */
export function readTalkingLimit(limit: keyof TalkingLimits, value: unknown): number | null {
  const number = typeof value === 'string' && value.trim() ? Number(value) : value;
  const { min, max } = TALKING_LIMIT_RANGE[limit];
  if (typeof number !== 'number' || !(number >= min && number <= max)) return null;
  return limit === 'speechLines' && !Number.isInteger(number) ? null : number;
}

export function talkingLimits(): TalkingLimits {
  let saved: Partial<Record<keyof TalkingLimits, unknown>> | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(LIMITS_KEY) ?? 'null');
  } catch {
    // Unreadable, or private mode: the defaults.
  }
  return {
    speechLines: readTalkingLimit('speechLines', saved?.speechLines) ?? DEFAULT_TALKING_LIMITS.speechLines,
    dialoguePages: readTalkingLimit('dialoguePages', saved?.dialoguePages) ?? DEFAULT_TALKING_LIMITS.dialoguePages,
  };
}

export function setTalkingLimits(limits: TalkingLimits): void {
  try {
    localStorage.setItem(LIMITS_KEY, JSON.stringify(limits));
  } catch {
    // Private mode: the choice lasts until the dialog closes.
  }
}

/** This check's part of Script Health's options: none while it is off, or where it does not apply. */
export function talkingScenesHealthOptions(
  template: Pick<FormattingTemplate, 'scriptTypeGroup'>, on = talkingScenesSwitch.isOn(), limits = talkingLimits(),
): { talkingScenes?: TalkingInput } {
  return on && isForTheScreen(template)
    ? { talkingScenes: { ...limits, layout: useEditorStore.getState().pageLayout, hints: activeTemplateHints() } } : {};
}
