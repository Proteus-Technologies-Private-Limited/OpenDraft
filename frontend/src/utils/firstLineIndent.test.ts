import { describe, expect, it } from 'vitest';
import { cleanFirstLineIndents, firstLineIndentIn, fittedFirstLineIndents, MAX_FIRST_LINE_INDENT } from './firstLineIndent';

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

describe('an indent and its element', () => {
  it('never takes more than the element’s width less an inch', () => {
    const source = {
      firstLineIndent: { parenthetical: 3, action: 0.5 },
      rules: { parenthetical: { leftIndent: 3, rightIndent: 5.5 }, action: { leftIndent: 1.5, rightIndent: 7.5 } },
    };
    expect(firstLineIndentIn(source, 'parenthetical')).toBe(1.5);
    expect(firstLineIndentIn(source, 'action')).toBe(0.5);
    expect(fittedFirstLineIndents(source)).toEqual({ parenthetical: 1.5, action: 0.5 });
    // Without the rules it is read as stored.
    expect(firstLineIndentIn({ firstLineIndent: source.firstLineIndent }, 'parenthetical')).toBe(3);
  });
});
