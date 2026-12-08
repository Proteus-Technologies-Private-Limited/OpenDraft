/**
 * Day Out of Days: each cast member's shoot days coded as a production marks
 * them, from the cast of each day of the Shooting Schedule.
 */

/**
 * The codes a Day Out of Days marks each shoot day with, as productions
 * everywhere write them: start, work, finish, start-and-finish, hold.
 */
// i18n-ignore: industry-standard production codes, the same in every language
export const DOOD_CODES = { start: 'SW', work: 'W', finish: 'WF', only: 'SWF', hold: 'H' } as const;

/**
 * Each cast member's shoot days from their first to their last: SW on the
 * first, WF on the last, SWF when it is the only one, W on the days between
 * that they work, and H (hold) on those they do not — still on the
 * production, not on set. Indexes are into `dayCast`, one set of names per day.
 * The cast is listed by days worked, most first, as cast numbers are given.
 */
export function dayOutOfDays(dayCast: ReadonlyArray<ReadonlySet<string>>): Array<{ name: string; codes: string[]; work: number; hold: number; first: number; last: number }> {
  const names = [...new Set(dayCast.flatMap((cast) => [...cast]))];
  return names
    .map((name) => {
      const worked = dayCast.map((cast) => cast.has(name));
      const first = worked.indexOf(true);
      const last = worked.lastIndexOf(true);
      const codes = worked.map((on, i) => {
        if (i < first || i > last) return '';
        if (first === last) return DOOD_CODES.only;
        if (i === first) return DOOD_CODES.start;
        if (i === last) return DOOD_CODES.finish;
        return on ? DOOD_CODES.work : DOOD_CODES.hold;
      });
      const work = worked.filter(Boolean).length;
      return { name, codes, work, hold: last - first + 1 - work, first, last };
    })
    .sort((a, b) => b.work - a.work || a.first - b.first || a.name.localeCompare(b.name));
}
