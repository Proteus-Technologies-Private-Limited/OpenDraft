import { describe, it, expect } from 'vitest';
import {
  REVISION_COLORS, findRevisionColor, nextRevisionColor, revisionPaper, revisionRank, revisionSlug, latestRevision,
  normalizeRevisionSettings,
} from './revisionColors';

describe('the revision colour sequence', () => {
  it('runs White … Cherry, Tan, then Double White, Double Blue and on', () => {
    expect(REVISION_COLORS.slice(0, 13).map((c) => c.name)).toEqual([
      'White', 'Blue', 'Pink', 'Yellow', 'Green', 'Goldenrod', 'Buff', 'Salmon', 'Cherry', 'Tan',
      'Double White', 'Double Blue', 'Double Pink',
    ]);
    expect(REVISION_COLORS[20].name).toBe('Triple White');
    expect(REVISION_COLORS.at(-1)!.name).toBe('Triple Tan');
    expect(nextRevisionColor('Cherry')).toBe('Tan');
    expect(nextRevisionColor('Tan')).toBe('Double White');
    expect(nextRevisionColor('Double Tan')).toBe('Triple White');
    expect(nextRevisionColor('Triple Tan')).toBe('Triple Tan');
  });

  it('gives every colour its own name, slug and Final Draft colour', () => {
    for (const key of ['name', 'slug', 'fdx'] as const) {
      expect(new Set(REVISION_COLORS.map((c) => c[key])).size).toBe(REVISION_COLORS.length);
    }
  });

  it('reads the old "2nd" names as the Double round', () => {
    expect(findRevisionColor('2nd Blue')?.name).toBe('Double Blue');
    expect(findRevisionColor('2nd-green')?.name).toBe('Double Green');
    expect(findRevisionColor('Second Pink')?.name).toBe('Double Pink');
    expect(findRevisionColor('3rd Yellow')?.name).toBe('Triple Yellow');
    expect(findRevisionColor('2nd Nothing')).toBeUndefined();
    expect(revisionSlug('2nd Blue')).toBe('double-blue');
    expect(nextRevisionColor('2nd Blue')).toBe('Double Pink');
    // An old 2nd Blue still ranks after Tan, so it stays the latest round.
    expect(revisionRank('2nd Blue')).toBeGreaterThan(revisionRank('Tan'));
    expect(latestRevision(['Cherry', '2nd Blue', 'Tan'])).toBe('2nd Blue');
  });

  it('keeps the colours FDX files were written with for the old 2nd round', () => {
    expect(findRevisionColor('Double Blue')?.fdx).toBe('#46468282B4B4');
    expect(findRevisionColor('Double Green')?.fdx).toBe('#4E4EA6A64E4E');
  });

  it('prints a later round on the same paper, and every White round on none', () => {
    expect(revisionPaper('Double Blue')).toBe(revisionPaper('Blue'));
    expect(revisionPaper('Double White')).toBeNull();
    expect(revisionPaper('Tan')).toMatch(/^#/);
  });

  it('moves a mark saved under an old name to the new one', () => {
    expect(normalizeRevisionSettings({ markChar: '*', marks: { '2nd Blue': '+' } }).marks).toEqual({ 'Double Blue': '+' });
  });
});
