import { describe, it, expect } from 'vitest';
import { isUtilityLocation, resolveToolFromSearch } from './toolRoutes';

describe('toolRoutes', () => {
  it('resolves all supported ?tool= query aliases', () => {
    expect(resolveToolFromSearch('?tool=convert')).toBe('convert');
    expect(resolveToolFromSearch('?tool=converter')).toBe('convert');
    expect(resolveToolFromSearch('?tool=script-timer')).toBe('timer');
    expect(resolveToolFromSearch('?tool=timer')).toBe('timer');
    expect(resolveToolFromSearch('?tool=compare')).toBe('compare');
    expect(resolveToolFromSearch('?tool=diff')).toBe('compare');
    expect(resolveToolFromSearch('?tool=watermark')).toBe('watermark');
    expect(resolveToolFromSearch('?tool=sides')).toBe('sides');
    expect(resolveToolFromSearch('?tool=reports')).toBe('reports');
    expect(resolveToolFromSearch('?tool=character-names')).toBe('character-names');
    expect(resolveToolFromSearch('?tool=names')).toBe('character-names');
    expect(resolveToolFromSearch('?sample=short-film')).toBeNull();
  });

  it('identifies utility routes by pathname or root query param', () => {
    expect(isUtilityLocation('/convert', '')).toBe(true);
    expect(isUtilityLocation('/compare', '')).toBe(true);
    expect(isUtilityLocation('/watermark', '')).toBe(true);
    expect(isUtilityLocation('/sides', '')).toBe(true);
    expect(isUtilityLocation('/reports', '')).toBe(true);
    expect(isUtilityLocation('/character-names', '')).toBe(true);
    expect(isUtilityLocation('/', '?tool=watermark')).toBe(true);
    expect(isUtilityLocation('/', '')).toBe(false);
    expect(isUtilityLocation('/', '?sample=short-film')).toBe(false);
  });
});
