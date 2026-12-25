import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { budgetForScript, lineQuantity, newBudgetLine, startingBudget, type Budget, type BudgetLine } from './budget';
import { budgetCashFlow, type CashFlow } from './budgetCashFlow';
import { savedBudget } from './budgetCompare';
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
  const PAYS = budgetWith({});
  const one = read(episode('one', ONE, PAYS, block));
  const two = read(episode('two', TWO, PAYS));
  const first = ownEpisodeDays(one, [two]);
  const second = ownEpisodeDays(two, [one]);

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
    expect(ownEpisodeDays({ scriptId: 'one', days: units, scenes: [], budget: null }, []).shoot).toBe(2);
  });

  it('shares the days someone is held as it shares the days they work', () => {
    // MAYA works on the first and third day, is held on the second, and only works for episode one on the third.
    const doc = script(['MAYA'], 'KITCHEN', 'ATTIC');
    const days = [...block, { ...newShootDay(), sceneIds: ['ATTIC-uid'] }];
    const host = read(episode('one', doc, PAYS, days));
    const [mine, theirs] = [ownEpisodeDays(host, [two]), ownEpisodeDays(two, [host])];
    expect(mine.workHold.get('MAYA')! + theirs.workHold.get('MAYA')!).toBeCloseTo(3);
    expect(theirs.workHold.get('MAYA')!).toBeCloseTo(theirs.work.get('MAYA')! * 1.5);
  });

  it('keeps the days of a script the project no longer has with the schedule they are on', () => {
    expect(ownEpisodeDays(one, [read(episode('three', TWO, PAYS))]).shoot).toBe(2);
  });

  it('charges all of a day to the episode with a budget when the others have none', () => {
    const none = read(episode('two', TWO, null));
    const days = ownEpisodeDays(one, [none]);
    expect(days.shoot).toBe(2);
    expect(days.location.get('KITCHEN')).toBe(1);
    // Only episode two has TOM, so the episode whose schedule it is pays for the day.
    expect(days.work.get('TOM')).toBe(1);
    // The schedule's own episode without a budget leaves the shared day to episode two.
    expect(ownEpisodeDays(two, [read(episode('one', ONE, null, block))]).shoot).toBe(1);
  });

  it('counts a scene once when it is on two schedules', () => {
    // Episode two also has its scene on a schedule of its own.
    const both = read(episode('two', TWO, PAYS, [{ ...newShootDay(), sceneIds: ['KITCHEN-uid'] }]));
    expect(ownEpisodeDays(one, [both]).shoot).toBe(2);
    expect(ownEpisodeDays(both, [one]).shoot).toBe(1);
    // A day that held nothing else is not paid for a second time.
    const guest = (id: string) => read(episode(id, script([]), PAYS, block.slice(0, 1).map((d) => ({ ...d, sceneIds: d.sceneIds.slice(1) }))));
    expect(ownEpisodeDays(guest('one'), [both]).shoot).toBe(0);
    // On two others' schedules and not its own: the first one's.
    expect(ownEpisodeDays(two, [guest('one'), guest('zero')]).shoot).toBe(1);
  });

  it('takes a scene it cannot tell from its episode’s others for a different one', () => {
    const own = read(episode('two', TWO, PAYS, [{ ...newShootDay(), sceneIds: ['KITCHEN-uid'] }]));
    const [id] = Object.keys(block[0].episodeScenes!);
    const unsure = block.map((d) => (d.episodeScenes ? { ...d, episodeScenes: { [id]: { ...d.episodeScenes[id], uid: null, eighths: 99, repeated: true as const } } } : d));
    expect(ownEpisodeDays(own, [read(episode('one', ONE, PAYS, unsure))]).shoot).toBeGreaterThan(1);
  });

  it('spreads the cash flow over the episode’s own dates, on whichever schedule they are', () => {
    // Episode two is on the Monday of the second week, on episode one's schedule.
    const dated = read(episode('one', ONE, PAYS, [{ ...newShootDay(), date: '2027-03-01' }, { ...block[0], date: '2027-03-08' }]));
    const crew = { rate: 1000, follows: 'shoot' as const };
    const flowOf = (script: typeof one, others: Array<typeof one>) => budgetCashFlow(
      budgetWith({ camera: [crew] }, { prepWeeks: 0, postWeeks: 0 }), ownEpisodeDays(script, others)) as CashFlow;
    const [first, second] = [flowOf(dated, [two]), flowOf(two, [dated])];
    expect(first.weeks.map((w) => w.monday)).toEqual(['2027-03-01', '2027-03-08']);
    expect(first.byWeek[0]).toBe(1000);
    expect(second.weeks.map((w) => w.monday)).toEqual(['2027-03-08']);
    expect(first.byWeek[1] + second.byWeek[0]).toBeCloseTo(1000);
    // Two units on one date are one day of the cash flow too.
    const units = [{ ...newShootDay(), date: '2027-03-01' }, { ...newShootDay('2nd Unit'), date: '2027-03-01' }, { ...newShootDay(), date: '2027-03-08' }];
    expect(flowOf({ ...one, days: units }, []).byWeek).toEqual([1000, 1000]);
  });

  it('compares with another episode by the days it shares', () => {
    const content = episode('two', TWO, PAYS).doc as Record<string, unknown>;
    expect(savedBudget(content, 'two', { scriptId: 'two', others: [one] })!.days.shoot).toBe(second.shoot);
    expect(savedBudget(content, 'two')!.days.shoot).toBe(0);
  });

  it('dates what it counts, so the dates add up to the days', () => {
    const dated = read(episode('one', ONE, PAYS, block.map((d, i) => ({ ...d, date: `2027-03-0${i + 1}` }))));
    const { dates, shoot } = ownEpisodeDays(two, [dated]);
    expect(dates.map((d) => [d.date, d.shoot > 0])).toEqual([['2027-03-01', true], ['2027-03-02', false]]);
    expect(dates[0].shoot).toBe(shoot);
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
    expect(lineQuantity(next.accounts.find((a) => a.id === 'camera')!.lines[0], ownEpisodeDays({ scriptId: '', days: [], scenes: [], budget: null }, []))).toBe(1);
  });
});
