/**
 * Spec draft and production draft: the four settings that differ between a
 * script sent out to read and one prepared for a shoot.
 *
 * A spec script keeps scene headings bold and leaves out scene numbers and
 * every (CONT'D) and (MORE): the reader sees only the story. A production
 * (shooting) draft numbers its scenes, marks speeches that continue after
 * action or across a page break, and sets headings plain. Each setting lives
 * somewhere else — the format, Mores & Continueds, View — so the switch sets
 * all four at once.
 */
import type { FormattingTemplate } from '../stores/formattingTypes';
import type { MoresContds } from '../stores/editorStore';

export type DraftStyle = 'spec' | 'production';

export interface DraftStyleSettings {
  boldSceneHeadings: boolean;
  characterContd: boolean;
  dialogueBreakContd: boolean;
  sceneNumbers: boolean;
}

export const DRAFT_STYLES: Record<DraftStyle, DraftStyleSettings> = {
  spec: { boldSceneHeadings: true, characterContd: false, dialogueBreakContd: false, sceneNumbers: false },
  production: { boldSceneHeadings: false, characterContd: true, dialogueBreakContd: true, sceneNumbers: true },
};

/** Screenplays and TV scripts; stage, audio, comics and AV formats have their own conventions. */
export function draftStyleApplies(template: FormattingTemplate): boolean {
  const group = template.scriptTypeGroup;
  return !!template.rules.sceneHeading?.enabled && (!group || group === 'TV');
}

export function currentDraftSettings(
  template: FormattingTemplate, mores: MoresContds, sceneNumbersVisible: boolean,
): DraftStyleSettings {
  return {
    boldSceneHeadings: !!template.rules.sceneHeading?.bold,
    characterContd: mores.characterContd,
    dialogueBreakContd: mores.dialogueBreakContd,
    sceneNumbers: sceneNumbersVisible,
  };
}

/** The style the settings match exactly, or null when they are mixed. */
export function matchDraftStyle(settings: DraftStyleSettings): DraftStyle | null {
  const keys = Object.keys(settings) as (keyof DraftStyleSettings)[];
  return (Object.keys(DRAFT_STYLES) as DraftStyle[])
    .find((style) => keys.every((key) => DRAFT_STYLES[style][key] === settings[key])) ?? null;
}

/** The format with scene headings bold or plain; the same object when nothing changes. */
export function withSceneHeadingBold(template: FormattingTemplate, bold: boolean): FormattingTemplate {
  const rule = template.rules.sceneHeading;
  if (!rule || rule.bold === bold) return template;
  return { ...template, rules: { ...template.rules, sceneHeading: { ...rule, bold } } };
}
