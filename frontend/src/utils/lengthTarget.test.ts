import { describe, expect, it } from 'vitest';
import { cleanLengthTarget, lengthCheckOn } from './lengthTarget';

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
