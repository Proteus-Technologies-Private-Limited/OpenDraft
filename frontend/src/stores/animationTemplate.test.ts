/** The Animation format (stores/templates/animationTemplate). */
import { describe, it, expect } from 'vitest';
import { SYSTEM_TEMPLATES, SYSTEM_TEMPLATE_LIST } from './formattingTemplateStore';
import { ANIMATION_TEMPLATE, ANIMATION_ID } from './templates/animationTemplate';
import { LENGTH_PRESETS } from '../utils/lengthTarget';
import { templateName } from '../utils/templateLabels';

describe('Animation format', () => {
  it('is offered in the format picker under TV', () => {
    expect(SYSTEM_TEMPLATES[ANIMATION_ID]).toBe(ANIMATION_TEMPLATE);
    expect(SYSTEM_TEMPLATE_LIST).toContain(ANIMATION_TEMPLATE);
    expect(ANIMATION_TEMPLATE.scriptTypeGroup).toBe('TV');
    expect(templateName(ANIMATION_TEMPLATE)).toBe('Animation');
  });

  it('times a page at about 1.5 pages a minute and starts its length at a 22-minute episode', () => {
    expect(ANIMATION_TEMPLATE.pageTimeSeconds).toBe(40);
    expect(ANIMATION_TEMPLATE.lengthTarget).toEqual(LENGTH_PRESETS.find((p) => p.id === 'animation22')!.range);
    const eleven = LENGTH_PRESETS.find((p) => p.id === 'animation11')!.range;
    expect(eleven.minPages * 40 / 60).toBeLessThanOrEqual(11);
    expect(eleven.maxPages * 40 / 60).toBeGreaterThanOrEqual(11);
  });

  it('has its own sound and music cue lines, and every Enter lands on an element it offers', () => {
    expect(ANIMATION_TEMPLATE.rules.soundEffect.enabled).toBe(true);
    expect(ANIMATION_TEMPLATE.rules.musicCue.enabled).toBe(true);
    for (const r of Object.values(ANIMATION_TEMPLATE.rules)) {
      if (r.enabled && r.nextOnEnter) expect(ANIMATION_TEMPLATE.rules[r.nextOnEnter], `${r.id} → ${r.nextOnEnter}`).toBeDefined();
    }
  });
});
