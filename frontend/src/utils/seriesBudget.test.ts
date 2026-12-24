import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { budgetForScript, lineQuantity, newBudgetLine, startingBudget, type Budget, type BudgetLine } from './budget';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { scheduleScenes, reportToCsv } from './scriptReports';
import { savedReportInput } from './savedReportInput';
import { episodeSceneOf } from './scheduleEpisodes';
import { newShootDay, placeEpisodeScene, type ShootDay } from './shootingSchedule';
import { episodeBudgetsReport, ownEpisodeDays, readSeriesScript, seriesBudgetReport } from './seriesBudget';
import type { Episode } from './seriesReports';

/** A script with one scene a location, each spoken in by the same people. */
const script = (cast: string[], ...places: string[]): JSONContent => ({
  type: 'doc',
  content: places.flatMap((place) => [
    { type: 'sceneHeading', attrs: { sceneUid: `${place}-uid` }, content: [{ type: 'text', text: `INT. ${place} - DAY` }] },
    ...cast.flatMap((name) => [
      { type: 'character', content: [{ type: 'text', text: name }] }, { type: 'dialogue', content: [{ type: 'text', text: 'Yes.' }] },
    ]),
  ]),
});
const budgetWith = (lines: Record<string, Array<Partial<BudgetLine>>>, patch: Partial<Budget> = {}): Budget => {
  const budget = { ...startingBudget(), contingency: 0, ...patch };
  return { ...budget, accounts: budget.accounts.map((a) => ({ ...a, lines: (lines[a.id] ?? []).map((l) => newBudgetLine(l)) })) };
};
const episode = (id: string, doc: JSONContent, budget: Budget | null, days: ShootDay[] = []): Episode => ({
  id, title: id, timing: DEFAULT_TIMING_OPTIONS, doc: { ...doc, _budget: budget, _shootingSchedule: days } as JSONContent,
});

const ONE = script(['MAYA'], 'KITCHEN');
const TWO = script(['MAYA', 'TOM'], 'KITCHEN');
/** Episode one's schedule: a day with both episodes' scenes, then an empty one. */
const block = (() => {
  const day = { ...newShootDay(), sceneIds: ['KITCHEN-uid'] };
  const other = { scriptId: 'two', title: 'two', scenes: scheduleScenes(savedReportInput(TWO as Record<string, unknown>)) };
  return placeEpisodeScene([day, newShootDay()], episodeSceneOf(other, other.scenes[0]), day.id, null);
})();
const read = (e: Episode) => readSeriesScript(e.id!, e.title, e.doc as Record<string, unknown>);

describe('days of a block shot on one schedule', () => {
  const one = read(episode('one', ONE, null, block));
  const two = read(episode('two', TWO, null));
  const first = ownEpisodeDays('one', one.days, one.scenes, [two]);
  const second = ownEpisodeDays('two', two.days, two.scenes, [one]);

  it('shares a day between its episodes, so together they have it once', () => {
    expect(second.shoot).toBeGreaterThan(0);
    expect(second.shoot).toBeLessThan(1);
    expect(first.shoot + second.shoot).toBeCloseTo(2);
    expect(first.location.get('KITCHEN')! + second.location.get('KITCHEN')!).toBeCloseTo(1);
    expect(first.work.get('MAYA')! + second.work.get('MAYA')!).toBeCloseTo(1);
  });

  it('gives someone who is only in one episode all of their day there', () => {
    expect(second.work.get('TOM')).toBe(1);
    expect(first.work.get('TOM')).toBeUndefined();
  });

  it('counts two units on one date as one day', () => {
    const units = [{ ...newShootDay(), date: '2027-03-01' }, { ...newShootDay('2nd Unit'), date: '2027-03-01' }, { ...newShootDay(), date: '2027-03-02' }];
    expect(ownEpisodeDays('one', units, [], []).shoot).toBe(2);
  });

  it('shares the days someone is held as it shares the days they work', () => {
    // MAYA works on the first and third day, is held on the second, and only works for episode one on the third.
    const doc = script(['MAYA'], 'KITCHEN', 'ATTIC');
    const days = [...block, { ...newShootDay(), sceneIds: ['ATTIC-uid'] }];
    const host = read(episode('one', doc, null, days));
    const [mine, theirs] = [ownEpisodeDays('one', days, host.scenes, [two]), ownEpisodeDays('two', [], two.scenes, [host])];
    expect(mine.workHold.get('MAYA')! + theirs.workHold.get('MAYA')!).toBeCloseTo(3);
    expect(theirs.workHold.get('MAYA')!).toBeCloseTo(theirs.work.get('MAYA')! * 1.5);
  });

  it('keeps the days of a script the project no longer has with the schedule they are on', () => {
    expect(ownEpisodeDays('one', one.days, one.scenes, [read(episode('three', TWO, null))]).shoot).toBe(2);
  });
});

describe('the series budget', () => {
  const crew = { name: 'Crew', rate: 1000, follows: 'shoot' as const };

  it('adds the episodes up by account, with a shared day paid once', () => {
    const table = seriesBudgetReport([
      episode('one', ONE, budgetWith({ camera: [crew], music: [{ rate: 50 }] }), block),
      episode('two', TWO, budgetWith({ camera: [crew] }, { contingency: 10 })),
      episode('three', ONE, null),
    ]);
    expect(table.columns.slice(2)).toEqual(['Series total', 'one', 'two']);
    expect(table.summary).toBe('Episodes with a budget: 2 of 3 · Amounts in USD');
    const row = (name: string) => table.rows.find((r) => r[1] === name)!.slice(2) as number[];
    expect(row('Camera')[0]).toBe(2000);
    expect(row('Camera')[1] + row('Camera')[2]).toBeCloseTo(2000);
    expect(row('Music')).toEqual([50, 50, '']);
    expect(table.rows.some((r) => r[1] === 'Props')).toBe(false);
    expect(row('Grand total')[0]).toBeCloseTo(2050 + row('Contingency')[2]);
    expect(reportToCsv(table)).toContain('Series total');
  });

  it('puts an account with the same number and name in one row, and keeps others apart', () => {
    const own = (id: string, name: string): Budget => ({
      ...budgetWith({}), accounts: [{ id, section: 'other', code: '6000', name, fringe: 0, lines: [newBudgetLine({ rate: 10 })] }],
    });
    const names = (a: Budget, b: Budget) => seriesBudgetReport([episode('one', ONE, a), episode('two', TWO, b)]).rows.filter((r) => r[0] === '6000');
    expect(names(own('x', 'Travel'), own('y', 'travel '))).toEqual([['6000', 'Travel', 20, 10, 10]]);
    expect(names(own('x', 'Travel'), own('y', 'Hotels'))).toHaveLength(2);
  });

  it('never adds two currencies together', () => {
    const both = [episode('one', ONE, budgetWith({ music: [{ rate: 5 }] })), episode('two', TWO, budgetWith({ music: [{ rate: 7 }] }, { currency: 'EUR' }))];
    expect(seriesBudgetReport(both).columns.slice(2)).toEqual(['one (USD)', 'two (EUR)']);
    expect(seriesBudgetReport(both).summary).toContain('different currencies');
    expect(episodeBudgetsReport(both).rows).toHaveLength(2);
    expect(episodeBudgetsReport(both).rows[1].slice(0, 2)).toEqual(['two', 'EUR']);
  });

  it('lists each episode by part, closing on the series', () => {
    const table = episodeBudgetsReport([
      episode('one', ONE, budgetWith({ cast: [{ rate: 100 }], music: [{ rate: 50 }] }, { contingency: 10 })),
      episode('two', TWO, budgetWith({ music: [{ rate: 20 }] })),
    ]);
    expect(table.rows).toEqual([
      ['one', 100, 0, 50, 0, 15, 165], ['two', 0, 0, 20, 0, 0, 20], ['Series total', 100, 0, 70, 0, 15, 185],
    ]);
  });

  it('is empty when no episode has a budget', () => {
    expect(seriesBudgetReport([episode('one', ONE, null)]).rows).toEqual([]);
    expect(episodeBudgetsReport([]).rows).toEqual([]);
  });
});

describe('starting from another episode’s budget', () => {
  it('keeps typed lines and what the script has, and leaves out what it does not', () => {
    const from = budgetWith({
      cast: [{ name: 'Maya', source: { kind: 'cast', name: 'MAYA' }, rate: 900 }, { name: 'Tom', source: { kind: 'cast', name: 'TOM' } }],
      camera: [{ name: 'Operator', rate: 300 }],
    });
    const next = budgetForScript(from, { cast: ['Maya'], locations: [], tags: [] });
    expect(next.accounts.flatMap((a) => a.lines.map((l) => [l.name, l.rate]))).toEqual([['Maya', 900], ['Operator', 300]]);
    expect(lineQuantity(next.accounts.find((a) => a.id === 'camera')!.lines[0], ownEpisodeDays(null, [], [], []))).toBe(1);
  });
});
