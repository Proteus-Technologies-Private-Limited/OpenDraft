import { describe, it, expect } from 'vitest';
import { printStyleResolver } from './printStyle';
import { SYSTEM_TEMPLATES } from '../stores/formattingTemplateStore';
import { INDUSTRY_STANDARD_ID } from '../stores/formattingTypes';
import { MANUSCRIPT_ID } from '../stores/templates/manuscriptTemplate';
import { STAGE_PLAY_TEMPLATE } from '../stores/templates/stagePlayTemplate';
import { createDefaultRule } from '../stores/formattingTypes';

describe('how an element prints', () => {
  it('follows the format: a manuscript chapter is centred, in its own case, not bold', () => {
    const style = printStyleResolver(SYSTEM_TEMPLATES[MANUSCRIPT_ID]);
    expect(style('sceneHeading')).toEqual({ uppercase: false, lowercase: false, bold: false, italic: false, underline: false, align: 'center', fontFamily: 'Times New Roman' });
    expect(style('newAct')).toMatchObject({ bold: false, underline: false });
  });

  it('prints a manuscript and its title page in Times New Roman, and a screenplay in the document font', () => {
    const manuscript = printStyleResolver(SYSTEM_TEMPLATES[MANUSCRIPT_ID]);
    expect(manuscript('action').fontFamily).toBe('Times New Roman');
    expect(manuscript('titlePage:title').fontFamily).toBe('Times New Roman');
    expect(printStyleResolver(SYSTEM_TEMPLATES[INDUSTRY_STANDARD_ID])('action').fontFamily).toBeNull();
  });

  it('prints a screenplay as it always has', () => {
    const style = printStyleResolver(SYSTEM_TEMPLATES[INDUSTRY_STANDARD_ID]);
    expect(style('sceneHeading')).toMatchObject({ uppercase: true, bold: true, align: 'left' });
    expect(style('transition')).toMatchObject({ uppercase: true, align: 'right' });
    expect(style('newAct')).toMatchObject({ bold: true, underline: true, align: 'center' });
  });

  it('falls back to screenplay styles for an element with no rule, or no template', () => {
    expect(printStyleResolver({ rules: {} })('character')).toMatchObject({ uppercase: true, align: 'left' });
    expect(printStyleResolver(null)('lyrics')).toMatchObject({ italic: true });
    expect(printStyleResolver({ rules: {} })('constructor').uppercase).toBe(false);
  });

  it('prints an element whose rule is turned off as the screen shows it, with the screenplay style', () => {
    // Stage plays turn Transition off; a pasted CUT TO: still shows right-aligned in capitals.
    expect(printStyleResolver(STAGE_PLAY_TEMPLATE)('transition')).toMatchObject({ uppercase: true, align: 'right' });
  });

  it('prints a lowercase rule in lowercase', () => {
    const rule = { ...createDefaultRule('note', 'Note', false), enabled: true, textTransform: 'lowercase' as const };
    expect(printStyleResolver({ rules: { note: rule } })('note')).toMatchObject({ uppercase: false, lowercase: true });
  });
});
