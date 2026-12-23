import { describe, expect, it } from 'vitest';
import { parseTemplateSnapshot } from './templateSnapshot';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';
import { LENGTH_PRESETS, cleanLengthTarget, lengthCheckOn, lengthLevel } from './lengthTarget';

describe('cleanLengthTarget', () => {
  it('reads a stored range, as an object or as JSON', () => {
    expect(cleanLengthTarget({ minPages: 45, maxPages: 65, enabled: true })).toEqual({ minPages: 45, maxPages: 65, enabled: true });
    expect(cleanLengthTarget('{"minPages":90,"maxPages":120}')).toEqual({ minPages: 90, maxPages: 120 });
  });

  it('refuses a backwards, negative or unreadable range', () => {
    expect(cleanLengthTarget({ minPages: 50, maxPages: 10 })).toBeUndefined();
    expect(cleanLengthTarget({ minPages: -1, maxPages: 10 })).toBeUndefined();
    expect(cleanLengthTarget({ minPages: NaN, maxPages: 10 })).toBeUndefined();
    expect(cleanLengthTarget('not json')).toBeUndefined();
    expect(cleanLengthTarget(null)).toBeUndefined();
  });

  it('is on only when switched on', () => {
    expect(lengthCheckOn({ minPages: 1, maxPages: 2 })).toBe(false);
    expect(lengthCheckOn(cleanLengthTarget({ minPages: 1, maxPages: 2, enabled: 'yes' }))).toBe(false);
    expect(lengthCheckOn({ minPages: 1, maxPages: 2, enabled: true })).toBe(true);
  });
});

describe('the loose range contests accept', () => {
  const multiCam = { minPages: 45, maxPages: 55, looseMinPages: 35, looseMaxPages: 65 };

  it('is kept when it holds the target and dropped, keeping the target, when it does not', () => {
    expect(cleanLengthTarget(multiCam)).toEqual(multiCam);
    expect(cleanLengthTarget({ ...multiCam, looseMinPages: 50 })).toEqual({ minPages: 45, maxPages: 55 });
    expect(cleanLengthTarget({ ...multiCam, looseMaxPages: undefined })).toEqual({ minPages: 45, maxPages: 55 });
  });

  it('places a page count inside the target, inside the loose range or beyond both', () => {
    expect(lengthLevel(multiCam, 50)).toBe('ok');
    expect(lengthLevel(multiCam, 40)).toBe('loose');
    expect(lengthLevel(multiCam, 65)).toBe('loose');
    expect(lengthLevel(multiCam, 70)).toBe('beyond');
    expect(lengthLevel({ minPages: 45, maxPages: 55 }, 40)).toBe('beyond');
  });

  it('offers presets that all read back unchanged', () => {
    for (const { range } of LENGTH_PRESETS) expect(cleanLengthTarget(range)).toEqual(range);
  });
});

describe('a script\'s own format snapshot', () => {
  const withRange = (lengthTarget: Record<string, unknown>) =>
    parseTemplateSnapshot(JSON.stringify({ ...INDUSTRY_STANDARD_TEMPLATE, lengthTarget }), INDUSTRY_STANDARD_TEMPLATE.id)?.lengthTarget;

  it('keeps a whole contest range and drops one bound alone, keeping the target', () => {
    const whole = { minPages: 45, maxPages: 55, looseMinPages: 35, looseMaxPages: 65, enabled: true };
    expect(withRange(whole)).toEqual(whole);
    expect(withRange({ minPages: 45, maxPages: 55, looseMaxPages: 65, enabled: true })).toEqual({ minPages: 45, maxPages: 55, enabled: true });
    expect(withRange({ minPages: 45, maxPages: 55, looseMinPages: 50, looseMaxPages: 65 })).toEqual({ minPages: 45, maxPages: 55 });
  });
});
