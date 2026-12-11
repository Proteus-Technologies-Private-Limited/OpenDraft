import { describe, it, expect } from 'vitest';
import { printStyleResolver } from './printStyle';
import { SYSTEM_TEMPLATES } from '../stores/formattingTemplateStore';
import { INDUSTRY_STANDARD_ID } from '../stores/formattingTypes';
import { MANUSCRIPT_ID } from '../stores/templates/manuscriptTemplate';

describe('how an element prints', () => {
  it('follows the format: a manuscript chapter is centred, in its own case, not bold', () => {
    const style = printStyleResolver(SYSTEM_TEMPLATES[MANUSCRIPT_ID]);
    expect(style('sceneHeading')).toEqual({ uppercase: false, bold: false, italic: false, underline: false, align: 'center' });
    expect(style('newAct')).toMatchObject({ bold: false, underline: false });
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
});
