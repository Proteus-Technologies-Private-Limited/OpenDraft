import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_FRINGE, budgetDays, budgetDetail, budgetTotals, newBudgetLine, normalizeBudget, removeFringe, startingBudget,
  type Budget, type BudgetAccount,
} from './budget';
import { budgetCashFlow, cashFlowTable, type CashFlow } from './budgetCashFlow';
import { compareBudgets, savedBudget } from './budgetCompare';
import { BUILT_IN_REPORTS, reportToPdf } from './scriptReports';
import type { ScheduledDay } from './shootingSchedule';

// jsPDF reads these off `window`, which the test setup leaves without them.
const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

const day = (date: string, cast: string[] = [], location = 'KITCHEN'): ScheduledDay => ({
  day: { id: date, label: '', date, sceneIds: [] }, number: 1, strips: [], missing: [], eighths: 8,
  scenes: [{ uid: null, number: '1', heading: location, location, timeOfDay: 'DAY', prefix: 'INT.', eighths: 8, cast }],
});
const withAccounts = (accounts: Record<string, Partial<BudgetAccount>>, patch: Partial<Budget> = {}): Budget => {
  const budget = startingBudget();
  return { ...budget, contingency: 0, prepWeeks: 1, postWeeks: 1, ...patch, accounts: budget.accounts.map((a) => ({ ...a, ...accounts[a.id] })) };
};
const account = (budget: Budget, id: string, days = budgetDays([])) =>
  budgetTotals(budget, days).sections.flatMap((s) => s.accounts).find((a) => a.account.id === id)!;
const fringes = [{ id: 'fica', name: 'FICA', percent: 7.65, cutoff: 0 }, { id: 'futa', name: 'FUTA', percent: 0.6, cutoff: 7000 }];

describe('fringes on a line', () => {
  it('charges the named fringes instead of the account’s percentage', () => {
    const budget = withAccounts({ camera: { fringe: 20, lines: [
      newBudgetLine({ quantity: 10, rate: 100 }),
      newBudgetLine({ quantity: 10, rate: 100, fringes: ['fica'] }),
      newBudgetLine({ quantity: 10, rate: 100, fringes: [] }),
      newBudgetLine({ quantity: 10, rate: 100, fringes: [ACCOUNT_FRINGE, 'fica', 'gone'] }),
    ] } }, { fringes });
    const camera = account(budget, 'camera');
    expect(camera.charges.map((c) => [c.label, c.amount])).toEqual([['Fringes (20%)', 400], ['FICA (7.65%)', 153]]);
    expect(camera).toMatchObject({ amount: 4000, fringes: 553, total: 4553 });
    expect(budgetDetail(budget, budgetDays([])).rows).toContainEqual(['2400', 'Camera', 'FICA (7.65%)', '', '', '', '', 153]);
  });

  it('stops at the cutoff for each person', () => {
    const budget = withAccounts({ camera: { lines: [newBudgetLine({ count: 2, quantity: 10, rate: 1000, fringes: ['futa'] })] } }, { fringes });
    // Two people paid 10,000 each are charged on 7,000 each.
    expect(account(budget, 'camera').fringes).toBe(84);
  });

  it('comes off every line when it is removed, and survives a save', () => {
    const budget = withAccounts({ camera: { paid: 'prep', lines: [newBudgetLine({ fringes: ['fica', 'futa'] })] } }, { fringes });
    expect(normalizeBudget(JSON.parse(JSON.stringify(budget)))).toEqual(budget);
    const without = removeFringe(budget, 'fica');
    expect(without.fringes.map((f) => f.id)).toEqual(['futa']);
    expect(account(without, 'camera').account.lines[0].fringes).toEqual(['futa']);
  });

  it('reads damaged and older data', () => {
    const budget = normalizeBudget({ accounts: [{ id: 'a', paid: 'never', lines: [{ id: 'l', fringes: 'x' }] }], fringes: [null, { id: 'f', percent: -1 }], prepWeeks: 9999 })!;
    expect(budget).toMatchObject({ fringes: [{ id: 'f', name: '', percent: 0, cutoff: 0 }], prepWeeks: 104, postWeeks: 8 });
    expect('paid' in budget.accounts[0] || 'fringes' in budget.accounts[0].lines[0]).toBe(false);
  });
});

describe('cash flow', () => {
  const flowOf = (budget: Budget, schedule: ScheduledDay[]) => budgetCashFlow(budget, budgetDays(schedule), schedule) as CashFlow;
  const row = (flow: CashFlow, code: string) => flow.sections.flatMap((s) => s.accounts).find((a) => a.code === code)?.byWeek;
  // Thu, Fri, then Monday of the next week.
  const schedule = [day('2027-03-04', ['MAYA']), day('2027-03-05', ['TOM']), day('2027-03-08', ['MAYA'])];
  const maya = { kind: 'cast' as const, name: 'Maya' };

  it('puts schedule lines in the weeks of their days and spreads the rest over the time they are paid', () => {
    const flow = flowOf(withAccounts({
      cast: { fringe: 10, lines: [newBudgetLine({ follows: 'work', source: maya, rate: 100 }), newBudgetLine({ follows: 'workHold', source: maya, rate: 100 })] },
      camera: { lines: [newBudgetLine({ unit: 'flat', rate: 300 })] },
      props: { paid: 'prep', lines: [newBudgetLine({ unit: 'flat', rate: 50 })] },
      editing: { lines: [newBudgetLine({ unit: 'flat', rate: 70 })] },
      insurance: { lines: [newBudgetLine({ unit: 'flat', rate: 100 })] },
    }), schedule);
    expect(flow.weeks.map((w) => w.monday)).toEqual(['2027-02-22', '2027-03-01', '2027-03-08', '2027-03-15']);
    expect(row(flow, '1400')).toEqual([0, 330, 220, 0]);
    expect(row(flow, '2400')).toEqual([0, 200, 100, 0]);
    expect(row(flow, '2300')).toEqual([50, 0, 0, 0]);
    expect(row(flow, '4000')).toEqual([0, 0, 0, 70]);
    expect(row(flow, '5000')).toEqual([25, 25, 25, 25]);
    expect(flow.byWeek).toEqual([75, 555, 345, 95]);
    expect(flow.toDate).toEqual([75, 630, 975, 1070]);
    expect(flow.guessed).toBe(false);
  });

  it('adds up to the top sheet to the cent, contingency included', () => {
    const budget = withAccounts({
      general: { fringe: 3.3, lines: [newBudgetLine({ unit: 'flat', rate: 100 }), newBudgetLine({ unit: 'flat', rate: -0.07 })] },
      camera: { lines: [newBudgetLine({ unit: 'flat', rate: 99.99, fringes: ['fica'] })] },
    }, { contingency: 7, prepWeeks: 3, postWeeks: 5, fringes });
    const flow = flowOf(budget, schedule);
    const cents = (list: number[]) => Math.round(list.reduce((a, b) => a + b, 0) * 100) / 100;
    for (const a of flow.sections.flatMap((s) => s.accounts)) expect(cents(a.byWeek)).toBe(a.total);
    expect(cents(flow.contingency.byWeek)).toBe(flow.contingency.total);
    expect(flow.toDate.at(-1)).toBe(budgetTotals(budget, budgetDays(schedule)).total);
  });

  it('puts prep and post in the shoot when they have no weeks', () => {
    const lines = [newBudgetLine({ unit: 'flat', rate: 10 })];
    const flow = flowOf(withAccounts({ story: { lines }, editing: { lines } }, { prepWeeks: 0, postWeeks: 0 }), schedule);
    expect(flow.byWeek).toEqual([10, 10]);
  });

  it('places days without a date on weekdays around the dated ones', () => {
    // The Friday before Monday the 8th, and the Tuesday after it.
    const budget = withAccounts({ camera: { lines: [newBudgetLine({ follows: 'shoot', rate: 1 })] } }, { prepWeeks: 0, postWeeks: 0 });
    const flow = flowOf(budget, [day(''), day('2027-03-08'), day('2027-02-31')]);
    expect(flow.weeks.map((w) => w.monday)).toEqual(['2027-03-01', '2027-03-08']);
    expect(flow.byWeek).toEqual([1, 2]);
    expect(flow.guessed).toBe(true);
    // No dates at all: five days to a week, numbered only.
    const undated = flowOf(budget, Array.from({ length: 6 }, () => day('')));
    expect(undated.weeks).toEqual([{ number: 1, monday: '' }, { number: 2, monday: '' }]);
    expect(undated.byWeek).toEqual([5, 1]);
  });

  it('shows an account whose cost and refund cancel out in different weeks', () => {
    const lines = [newBudgetLine({ follows: 'work', source: maya, rate: 100 }), newBudgetLine({ follows: 'work', source: { kind: 'cast', name: 'TOM' }, rate: -200 })];
    const flow = flowOf(withAccounts({ cast: { lines } }, { prepWeeks: 0, postWeeks: 0 }), schedule);
    expect(flow.sections[0].accounts).toEqual([{ code: '1400', name: 'Cast', total: 0, byWeek: [-100, 100] }]);
    expect(flow.toDate).toEqual([-100, 0]);
  });

  it('says why there is none', () => {
    const budget = startingBudget();
    expect(cashFlowTable(budget, budgetDays([]), [])).toMatchObject({ rows: [], summary: expect.stringContaining('Add shoot days') });
    const far = [day('2027-03-08'), day('2072-03-08')];
    expect(cashFlowTable(budget, budgetDays(far), far)).toMatchObject({ rows: [], summary: expect.stringContaining('three years') });
  });

  it('prints with the account on every section of a wide table', async () => {
    const budget = withAccounts({ camera: { lines: [newBudgetLine({ unit: 'flat', rate: 12345.67 })] } }, { prepWeeks: 8, postWeeks: 20 });
    const table = cashFlowTable(budget, budgetDays(schedule), schedule);
    expect(table.columns.slice(0, 4)).toEqual(['Account', 'Description', 'Total', 'Week 1 · 2027-01-04']);
    expect(table.rows.every((r) => r.length === table.columns.length)).toBe(true);
    const pdf = new TextDecoder('latin1').decode(await reportToPdf(table, 'Test'));
    expect(pdf.split('(Camera)').length).toBeGreaterThan(2);
    const report = BUILT_IN_REPORTS.find((r) => r.id === 'budget-cash-flow')!;
    expect(report.build({ doc: { type: 'doc', content: [] }, characterProfiles: [], tags: [], tagCategories: [], timing: {} as never }).rows).toEqual([]);
  });
});

describe('comparing two budgets', () => {
  const none = budgetDays([]);
  const flat = (rate: number) => [newBudgetLine({ unit: 'flat', rate })];

  it('lists each account of either budget with the difference', () => {
    const mine = withAccounts({ camera: { lines: flat(500) }, props: { lines: flat(0.3) } }, { contingency: 10 });
    mine.accounts.push({ id: 'new-here', section: 'post', code: '4400', name: 'Colour', fringe: 0, lines: flat(100) });
    const theirs = withAccounts({ camera: { lines: flat(400) }, props: { lines: flat(0.1) }, sound: { lines: flat(50) } });
    theirs.accounts.push({ id: 'made-there', section: 'post', code: '4400', name: 'colour', fringe: 0, lines: flat(80) });
    const table = compareBudgets(mine, none, { name: 'Draft 1', budget: theirs, days: none });
    expect(table.summary).toBe('Compared with Draft 1 · Amounts in USD');
    expect(table.rows).toEqual([
      ['2300', 'Props', 0.3, 0.1, 0.2], ['2400', 'Camera', 500, 400, 100], ['2600', 'Production sound', 0, 50, -50],
      ['', 'Total: Production', 500.3, 450.1, 50.2],
      ['4400', 'Colour', 100, 80, 20], ['', 'Total: Post-production', 100, 80, 20],
      ['', 'Subtotal', 600.3, 530.1, 70.2], ['', 'Contingency', 60.03, 0, 60.03], ['', 'Grand total', 660.33, 530.1, 130.23],
    ]);
  });

  it('does not subtract one currency from another', () => {
    const table = compareBudgets(startingBudget(), none, { name: 'x', budget: { ...startingBudget(), currency: 'EUR' }, days: none });
    expect(table).toMatchObject({ rows: [], summary: expect.stringContaining('EUR') });
  });

  it('reads a saved script’s budget with that script’s own shoot days', () => {
    const heading = { type: 'sceneHeading', attrs: { sceneUid: 's1' }, content: [{ type: 'text', text: 'INT. KITCHEN - DAY' }] };
    const content = {
      type: 'doc', content: [heading], _budget: startingBudget(),
      _shootingSchedule: JSON.stringify([{ id: 'd', sceneIds: ['s1'] }, { id: 'e', sceneIds: [] }]),
    };
    const found = savedBudget(content, 'Old')!;
    expect(found.days.shoot).toBe(2);
    expect(found.days.location.get('KITCHEN')).toBe(1);
    expect(savedBudget({ type: 'doc', content: [heading] }, 'Old')).toBeNull();
    expect(savedBudget(null, 'Old')).toBeNull();
  });
});
