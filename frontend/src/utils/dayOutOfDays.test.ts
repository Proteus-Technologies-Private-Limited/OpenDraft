/**
 * Day Out of Days: each person's shoot days coded start, work, hold and
 * finish, as a production marks them.
 */
import { describe, it, expect } from 'vitest';
import { dayOutOfDays } from './dayOutOfDays';

describe('the codes', () => {
  it('marks start, work, hold and finish between a person’s first and last day, and one day alone', () => {
    const days = [new Set(['MAYA', 'SAM']), new Set(['SAM']), new Set(['MAYA']), new Set(['ELLEN']), new Set(['MAYA'])];
    expect(dayOutOfDays(days)).toEqual([
      { name: 'MAYA', codes: ['SW', 'H', 'W', 'H', 'WF'], work: 3, hold: 2, first: 0, last: 4 },
      { name: 'SAM', codes: ['SW', 'WF', '', '', ''], work: 2, hold: 0, first: 0, last: 1 },
      { name: 'ELLEN', codes: ['', '', '', 'SWF', ''], work: 1, hold: 0, first: 3, last: 3 },
    ]);
  });

  it('lists the cast by days worked, so a lead who starts late still comes first', () => {
    const days = [new Set(['COP']), new Set<string>(), new Set(['LEAD']), new Set(['LEAD']), new Set(['LEAD'])];
    expect(dayOutOfDays(days).map((p) => p.name)).toEqual(['LEAD', 'COP']);
  });

  it('holds everyone working either side of a day with no scenes', () => {
    expect(dayOutOfDays([new Set(['MAYA']), new Set<string>(), new Set(['MAYA'])])[0].codes).toEqual(['SW', 'H', 'WF']);
  });

  it('gives nothing for an empty schedule', () => {
    expect(dayOutOfDays([])).toEqual([]);
  });
});
