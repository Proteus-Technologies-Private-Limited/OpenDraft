import { describe, it, expect } from 'vitest';
import {
  REVISION_COLORS, findRevisionColor, inferRevisionSequence, latestRevision, nextRevisionColor,
  normalizeRevisionSettings, pickerColors, revisionPaper, revisionRank, revisionSequenceFor, revisionSlug,
} from './revisionColors';

const names = (list: ReadonlyArray<{ name: string }>) => list.map((c) => c.name);

describe('the standard revision order', () => {
  it('runs White … Cherry, Tan, then Double White to Double Tan, then Triple', () => {
    const order: string[] = ['White'];
    while (order.length < 30) order.push(nextRevisionColor(order[order.length - 1], 'standard'));
    expect(order.slice(8, 13)).toEqual(['Cherry', 'Tan', 'Double White', 'Double Blue', 'Double Pink']);
    expect(order[20]).toBe('Triple White');
    expect(order[29]).toBe('Triple Tan');
    expect(nextRevisionColor('Triple Tan')).toBe('Triple Tan');
  });

  it('gives every colour its own name and slug, and never a grey page to Final Draft', () => {
    for (const key of ['name', 'slug'] as const) {
      expect(new Set(REVISION_COLORS.map((c) => c[key])).size).toBe(REVISION_COLORS.length);
    }
    expect(findRevisionColor('Double White')?.fdx).toBe('#FFFFFFFFFFFF');
    expect(findRevisionColor('Triple White')?.fdx).toBe('#FFFFFFFFFFFF');
    expect(revisionPaper('Double White')).toBeNull();
  });
});

describe('scripts revised in the classic order', () => {
  it('keeps the classic thirteen first, where FDX IDs and Fade In indexes come from', () => {
    expect(names(REVISION_COLORS.slice(0, 13))).toEqual([
      'White', 'Blue', 'Pink', 'Yellow', 'Green', 'Goldenrod', 'Buff', 'Salmon', 'Cherry',
      '2nd Blue', '2nd Pink', '2nd Yellow', '2nd Green',
    ]);
  });

  it('keeps 2nd names, paper, slug and FDX colour as they were', () => {
    const blue2 = findRevisionColor('2nd Blue')!;
    expect(blue2.name).toBe('2nd Blue');
    expect(blue2.slug).toBe('2nd-blue');
    expect(blue2.fdx).toBe('#46468282B4B4');
    expect(revisionPaper('2nd Blue')).toBe('#CCDDF0');
    expect(revisionPaper('2nd Blue')).not.toBe(revisionPaper('Blue'));
    expect(revisionSlug('2nd Green')).toBe('2nd-green');
    expect(findRevisionColor('Second Pink')?.name).toBe('2nd Pink');
  });

  it('goes Cherry → 2nd Blue → … → 2nd Green, as before', () => {
    expect(nextRevisionColor('Cherry', 'classic')).toBe('2nd Blue');
    expect(nextRevisionColor('2nd Blue', 'classic')).toBe('2nd Pink');
    expect(nextRevisionColor('2nd Green', 'classic')).toBe('2nd Green');
  });

  it('ranks a 2nd colour after Cherry and Tan', () => {
    expect(revisionRank('2nd Blue')).toBeGreaterThan(revisionRank('Cherry'));
    expect(latestRevision(['Cherry', '2nd Blue', 'Tan'])).toBe('2nd Blue');
  });

  it('is the order a script already being revised is read in', () => {
    expect(inferRevisionSequence(['White'])).toBe('standard');
    expect(inferRevisionSequence([])).toBe('standard');
    expect(inferRevisionSequence(['White', 'Cherry'])).toBe('classic');
    // A colour only the standard order has settles it.
    expect(inferRevisionSequence(['Cherry', 'Tan'])).toBe('standard');
  });

  it('is worked out whenever settings name no order, as from a peer on an older build', () => {
    expect(revisionSequenceFor({}, 'Cherry', [{ color: 'Blue' }])).toBe('classic');
    expect(revisionSequenceFor({ sequence: 'standard' }, 'Cherry')).toBe('standard');
    expect(revisionSequenceFor(null, 'White')).toBe('standard');
    // With no order given at all, Next Revision Color goes by the colour it is on.
    expect(nextRevisionColor('Cherry')).toBe('2nd Blue');
  });

  it('keeps a mark saved under a 2nd name under that name', () => {
    expect(normalizeRevisionSettings({ markChar: '*', marks: { '2nd Blue': '+' } }).marks).toEqual({ '2nd Blue': '+' });
    expect(normalizeRevisionSettings({ sequence: 'classic' }).sequence).toBe('classic');
    expect(normalizeRevisionSettings({}).sequence).toBeUndefined();
  });
});

describe('pickerColors', () => {
  it('offers the classic thirteen in the classic order', () => {
    expect(names(pickerColors('classic', ['Cherry']))).toEqual(names(REVISION_COLORS.slice(0, 13)));
  });

  it('leaves the Triple round out until the script reaches it', () => {
    expect(pickerColors('standard', ['Blue'])).toHaveLength(20);
    expect(names(pickerColors('standard', ['Triple Blue']))).toContain('Triple Tan');
  });

  it('keeps a colour the script uses from the other order', () => {
    expect(names(pickerColors('standard', ['2nd Blue']))).toContain('2nd Blue');
  });
});
