import { describe, expect, it } from 'vitest';
import {
  addAccount, addScriptLines, budgetDays, budgetDetail, budgetTotals, followChoices, lineQuantity, linesToAdd, newBudgetLine,
  normalizeBudget, renameInBudget, startingBudget, topSheet, withoutPrivateBudget, type Budget, type BudgetLine,
} from './budget';
import { BUILT_IN_REPORTS, reportCellText, reportToCsv, reportToPdf } from './scriptReports';
import { characterDetailChanges } from './projectRename';
import type { ScheduledDay, ScheduleScene } from './shootingSchedule';

// jsPDF reads these off `window`, which the test setup leaves without them.
const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

const scene = (location: string, cast: string[]): ScheduleScene =>
  ({ uid: null, number: '1', heading: location, location, timeOfDay: 'DAY', prefix: 'INT.', eighths: 8, cast });
const day = (...scenes: ScheduleScene[]): ScheduledDay =>
  ({ day: { id: 'd', label: '', date: '', sceneIds: [] }, number: 1, scenes, strips: [], missing: [], eighths: 8 });
// MAYA works days 1 and 3 and is held on 2; TOM works day 2.
const days = budgetDays([
  day(scene('KITCHEN', ['MAYA']), scene('KITCHEN', ['MAYA'])), day(scene('STREET', ['TOM'])), day(scene('KITCHEN', ['MAYA'])),
]);
const noDays = budgetDays([]);

const withLines = (id: string, lines: BudgetLine[], patch: Partial<Budget> = {}, fringe = 0): Budget => {
  const budget = startingBudget();
  return { ...budget, ...patch, accounts: budget.accounts.map((a) => (a.id === id ? { ...a, fringe, lines } : a)) };
};
const script = {
  cast: ['MAYA', 'TOM', 'MAYA'], locations: ['KITCHEN', 'Street', 'KITCHEN', ''],
  tags: [{ categoryId: 'props', name: 'Knife' }, { categoryId: 'props', name: 'KNIFE' }, { categoryId: 'cast', name: 'Maya' }, { categoryId: 'mine', name: 'Drone' }],
};

describe('totals', () => {
  it('adds people × quantity × rate, fringes and contingency up to the grand total', () => {
    const budget = withLines('camera', [newBudgetLine({ count: 2, quantity: 10, rate: 300 }), newBudgetLine({ unit: 'flat', rate: 1500 })], { contingency: 10 }, 20);
    const totals = budgetTotals(budget, noDays);
    expect(totals.sections.map((s) => s.total)).toEqual([0, 9000, 0, 0]);
    expect(totals).toMatchObject({ subtotal: 9000, contingency: 900, total: 9900 });
  });

  it('rounds each figure to the currency before adding, so the printed column adds up', () => {
    const cents = withLines('props', [newBudgetLine({ rate: 1.005 }), newBudgetLine({ rate: 1.005 })], { contingency: 0 });
    expect(budgetTotals(cents, noDays).total).toBe(2.02);
    const yen = withLines('props', [newBudgetLine({ rate: 100.4 }), newBudgetLine({ rate: 100.4 })], { contingency: 0, currency: 'JPY' });
    expect(budgetTotals(yen, noDays).total).toBe(200);
  });

  it('takes a negative rate as a credit', () => {
    expect(budgetTotals(withLines('general', [newBudgetLine({ rate: -250 })], { contingency: 0 }), noDays).total).toBe(-250);
  });
});

describe('days from the Shooting Schedule', () => {
  const line = (follows: BudgetLine['follows'], source?: BudgetLine['source']) => lineQuantity(newBudgetLine({ quantity: 99, follows, source }), days);
  it('follows shoot days, a character and a location', () => {
    expect(line('shoot')).toBe(3);
    expect(line('work', { kind: 'cast', name: 'Maya' })).toBe(2);
    expect(line('workHold', { kind: 'cast', name: 'MAYA' })).toBe(3);
    // Two scenes in one place on one day are one day there.
    expect(line('location', { kind: 'location', name: 'Kitchen' })).toBe(2);
    expect(line('work', { kind: 'cast', name: 'NOBODY' })).toBe(0);
    expect(line(undefined)).toBe(99);
  });

  it('offers a line only what it can follow', () => {
    expect(followChoices(newBudgetLine())).toEqual(['shoot']);
    expect(followChoices(newBudgetLine({ source: { kind: 'location', name: 'X' } }))).toEqual(['shoot', 'location']);
  });
});

describe('lines from the script', () => {
  it('adds each character, location and tagged item once, in the account it belongs to', () => {
    let budget = startingBudget();
    for (const kind of ['cast', 'location', 'tag'] as const) budget = addScriptLines(budget, script, kind);
    const names = (id: string) => budget.accounts.find((a) => a.id === id)!.lines.map((l) => l.name);
    expect(names('cast')).toEqual(['MAYA', 'TOM']);
    expect(names('locations')).toEqual(['KITCHEN', 'Street']);
    expect(names('props')).toEqual(['Knife']);
    expect(names('general')).toEqual(['Drone']);
    for (const kind of ['cast', 'location', 'tag'] as const) {
      expect(linesToAdd(budget, script, kind)).toEqual([]);
      expect(addScriptLines(budget, script, kind)).toBe(budget);
    }
  });

  it('brings back an account that was removed', () => {
    const budget = { ...startingBudget(), accounts: [] };
    expect(addScriptLines(budget, script, 'cast').accounts).toMatchObject([{ id: 'cast', section: 'above', lines: [{ name: 'MAYA' }, { name: 'TOM' }] }]);
  });

  it('follows a renamed character, keeping a name the writer typed', () => {
    const budget = addScriptLines(startingBudget(), script, 'cast');
    const cast = budget.accounts.find((a) => a.id === 'cast')!;
    cast.lines[1].name = 'Tom (day player)';
    const renamed = renameInBudget(renameInBudget(budget, 'Maya', 'ANA'), 'TOM', 'TIM')!;
    expect(renamed.accounts.find((a) => a.id === 'cast')!.lines).toMatchObject([
      { name: 'ANA', source: { name: 'ANA' } }, { name: 'Tom (day player)', source: { name: 'TIM' } },
    ]);
    expect(renameInBudget(budget, 'NOBODY', 'X')).toBe(budget);
    expect(renameInBudget(null, 'A', 'B')).toBeNull();
    // Renaming across a project's saved scripts reaches the budget too.
    expect(characterDetailChanges({ type: 'doc', content: [], _budget: budget }, 'MAYA', 'ANA')).toBe(1);
  });
});

describe('two characters becoming one', () => {
  const cast = (rates: Record<string, number>, follows: Record<string, BudgetLine['follows']> = {}) => withLines('cast', Object.entries(rates)
    .map(([name, rate]) => newBudgetLine({ name, rate, quantity: 7, follows: name in follows ? follows[name] : 'work', source: { kind: 'cast', name } })));
  const after = (budget: Budget) => renameInBudget(budget, 'MAYA', 'ANA')!.accounts.find((a) => a.id === 'cast')!.lines
    .map((l) => [l.name, l.rate, l.follows, l.quantity]);

  it('pays their days once', () => {
    expect(after(cast({ MAYA: 100, ANA: 200 }))).toEqual([['ANA', 100, undefined, 0], ['ANA', 200, 'work', 7]]);
    // The line that has the rate is the one that counts.
    expect(after(cast({ MAYA: 100, ANA: 0 }))).toEqual([['ANA', 100, 'work', 7], ['ANA', 0, undefined, 0]]);
  });

  it('leaves a typed quantity and a plain rename alone', () => {
    expect(after(cast({ MAYA: 100, ANA: 200 }, { ANA: undefined }))).toEqual([['ANA', 100, 'work', 7], ['ANA', 200, undefined, 7]]);
    expect(after(cast({ MAYA: 100, TOM: 200 }))).toEqual([['ANA', 100, 'work', 7], ['TOM', 200, 'work', 7]]);
  });
});

describe('a budget left out of exported files', () => {
  it('goes from the exported content and nowhere else', () => {
    const content = { type: 'doc', _tags: [], _budget: normalizeBudget({ ...startingBudget(), leaveOut: true }) };
    expect(withoutPrivateBudget(content)).toEqual({ type: 'doc', _tags: [] });
    expect(content._budget?.leaveOut).toBe(true);
    const open = { type: 'doc', _budget: normalizeBudget({ ...startingBudget(), leaveOut: 'yes' }) };
    expect(withoutPrivateBudget(open)).toBe(open);
    expect('leaveOut' in open._budget!).toBe(false);
  });
});

describe('a saved budget', () => {
  it('reads back as it was saved', () => {
    const budget = addScriptLines(addAccount(startingBudget(), 'post'), script, 'cast');
    expect(normalizeBudget(JSON.parse(JSON.stringify(budget)))).toEqual(budget);
  });

  it('is made safe, and keeps fields it does not know', () => {
    expect(normalizeBudget(null)).toBeNull();
    expect(normalizeBudget([])).toBeNull();
    const budget = normalizeBudget({
      currency: 'dollars', contingency: 'x', later: 1,
      accounts: [null, { id: 'a', section: 'moon', lines: [{ id: 'a', rate: Infinity, count: -2, unit: 'eon', follows: 'moon', source: 'x', later: 2 }] }],
    })!;
    expect(budget).toMatchObject({ currency: 'USD', contingency: 0, later: 1, accounts: [{ id: 'a', section: 'other', fringe: 0 }] });
    const [line] = budget.accounts[0].lines;
    expect(line).toMatchObject({ rate: 0, count: 0, unit: 'flat', later: 2 });
    expect(line.id).not.toBe('a');
    expect('follows' in line || 'source' in line).toBe(false);
  });
});

describe('tables', () => {
  const budget = withLines('cast', [newBudgetLine({ name: 'MAYA', rate: 1000, follows: 'work', source: { kind: 'cast', name: 'MAYA' } })], {}, 10);

  it('prints a row per account, a total per part, contingency and the grand total', () => {
    const table = topSheet(budget, days);
    expect(table.rows).toContainEqual(['1400', 'Cast', 2000, 200, 2200]);
    expect(table.rows).toContainEqual(['', 'Total: Above the line', 2000, 200, 2200]);
    expect(table.rows.slice(-3)).toEqual([['', 'Subtotal', '', '', 2200], ['', 'Contingency (10%)', '', '', 220], ['', 'Grand total', '', '', 2420]]);
    expect(table.summary).toBe('Amounts in USD · 3 shoot days');
  });

  it('lists every line, closing on the same total, and leaves out accounts with none', () => {
    const { rows, columns } = budgetDetail(budget, days);
    expect(rows[0]).toEqual(['1400', 'Cast', 'MAYA', '1', '2', 'Days', 1000, 2000]);
    expect(rows[1]).toEqual(['1400', 'Cast', 'Fringes (10%)', '', '', '', '', 200]);
    expect(rows.every((r) => r.length === columns.length)).toBe(true);
    expect(rows.at(-1)!.at(-1)).toBe(2420);
    expect(rows.some((r) => r[1] === 'Props')).toBe(false);
  });

  it('formats figures on screen and in the PDF, and leaves them plain in CSV', async () => {
    const table = topSheet(budget, days);
    expect(reportCellText(table, 2200)).toBe('2,200.00');
    expect(reportToCsv(table)).toContain('1400,Cast,2000,200,2200');
    const pdf = new TextDecoder('latin1').decode(await reportToPdf(table, 'Test'));
    expect(pdf).toContain('(2,420.00)');
    // The usual accounts fit the one page a top sheet is.
    expect(pdf).toContain('(1 / 1)');
  });

  it('is in the Reports list, empty until there is a budget', () => {
    const report = BUILT_IN_REPORTS.find((r) => r.id === 'budget')!;
    const table = report.build({ doc: { type: 'doc', content: [] }, characterProfiles: [], tags: [], tagCategories: [], timing: {} as never });
    expect(table.rows.at(-1)).toEqual(['', 'Grand total', '', '', 0]);
  });
});
