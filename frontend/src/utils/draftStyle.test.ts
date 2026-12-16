import { describe, expect, it } from 'vitest';
import { DRAFT_STYLES, currentDraftSettings, draftStyleApplies, matchDraftStyle, withSceneHeadingBold } from './draftStyle';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';
import { ONE_HOUR_DRAMA_TEMPLATE } from '../stores/templates/oneHourDramaTemplate';
import { STAGE_PLAY_TEMPLATE } from '../stores/templates/stagePlayTemplate';
import { DEFAULT_MORES_CONTDS } from '../stores/editorStore';

describe('draft style', () => {
  it('offers the switch for screenplays and TV only', () => {
    expect(draftStyleApplies(INDUSTRY_STANDARD_TEMPLATE)).toBe(true);
    expect(draftStyleApplies(ONE_HOUR_DRAMA_TEMPLATE)).toBe(true);
    expect(draftStyleApplies(STAGE_PLAY_TEMPLATE)).toBe(false);
  });

  it('reads a new screenplay as neither style, since CONT\'D is on and scene numbers off', () => {
    expect(matchDraftStyle(currentDraftSettings(INDUSTRY_STANDARD_TEMPLATE, DEFAULT_MORES_CONTDS, false))).toBeNull();
  });

  it('recognises each style once its four settings are set', () => {
    for (const [style, settings] of Object.entries(DRAFT_STYLES)) {
      const template = withSceneHeadingBold(INDUSTRY_STANDARD_TEMPLATE, settings.boldSceneHeadings);
      const mores = { ...DEFAULT_MORES_CONTDS, characterContd: settings.characterContd, dialogueBreakContd: settings.dialogueBreakContd };
      expect(matchDraftStyle(currentDraftSettings(template, mores, settings.sceneNumbers))).toBe(style);
    }
  });

  it('changes only the scene heading rule, and nothing when it already matches', () => {
    expect(withSceneHeadingBold(INDUSTRY_STANDARD_TEMPLATE, true)).toBe(INDUSTRY_STANDARD_TEMPLATE);
    const plain = withSceneHeadingBold(INDUSTRY_STANDARD_TEMPLATE, false);
    expect(plain.rules.sceneHeading.bold).toBe(false);
    expect(plain.rules.action).toBe(INDUSTRY_STANDARD_TEMPLATE.rules.action);
    expect(INDUSTRY_STANDARD_TEMPLATE.rules.sceneHeading.bold).toBe(true);
  });
});
