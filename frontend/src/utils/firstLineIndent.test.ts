import { describe, expect, it } from 'vitest';
import { cleanFirstLineIndents, MAX_FIRST_LINE_INDENT } from './firstLineIndent';

describe('cleanFirstLineIndents', () => {
  it('keeps positive indents, capped at the maximum', () => {
    expect(cleanFirstLineIndents({ action: 0.5, general: 9 })).toEqual({ action: 0.5, general: MAX_FIRST_LINE_INDENT });
  });

  it('reads the JSON a database column stores', () => {
    expect(cleanFirstLineIndents('{"action":0.5}')).toEqual({ action: 0.5 });
  });

  it('drops zero, negative, non-numeric and unsafe entries, and is undefined when nothing is left', () => {
    const raw = JSON.parse('{"action":0,"dialogue":-1,"character":"1","__proto__":1}');
    expect(cleanFirstLineIndents(raw)).toBeUndefined();
    expect(cleanFirstLineIndents('not json')).toBeUndefined();
    expect(cleanFirstLineIndents([1])).toBeUndefined();
    expect(cleanFirstLineIndents(null)).toBeUndefined();
  });
});
