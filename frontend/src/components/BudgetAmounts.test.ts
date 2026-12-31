/** Hiding budget amounts on screen: every place that shows them, and none that exports them. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReportTable } from '../plugins/registry';
import { budgetDays, budgetDetail, budgetTotals, formatMoney, HIDDEN_AMOUNT, newBudgetLine, startingBudget, topSheet, type Budget } from '../utils/budget';
import { cashFlowTable } from '../utils/budgetCashFlow';
import { compareBudgets } from '../utils/budgetCompare';
import { episodeBudgetsReport, seriesBudgetReport } from '../utils/seriesBudget';
import { reportCellText, reportToCsv } from '../utils/scriptReports';
import { useBudgetAmountsStore } from '../stores/budgetAmountsStore';

// It looks for a browser's window as it loads, and nothing here prints.
vi.mock('jspdf', () => ({ jsPDF: class {}, default: class {} }));

const start = startingBudget();
const budget: Budget = {
  ...start,
  fringes: [{ id: 'f', name: 'Pension', percent: 8, cutoff: 7311 }],
  incentives: [
    { id: 'a', name: 'Georgia', percent: 30, cap: 9422, fringes: false },
    { id: 'b', name: 'City', percent: 5, cap: 0, fringes: false },
  ],
  accounts: start.accounts.map((a) => (a.id === 'camera' ? { ...a, lines: [
    newBudgetLine({ name: 'Operator', unit: 'flat', rate: 5, incentives: ['b'] }),
    newBudgetLine({ name: 'Lens', unit: 'flat', rate: 500.25, incentives: ['a'] }),
  ] } : a)),
};
const days = budgetDays([]);
const shootDays = { ...days, shoot: 1, dates: [{ date: '2027-01-04', shoot: 1, work: new Map(), workHold: new Map(), location: new Map() }] };
const episodes = [{ title: 'One', doc: { type: 'doc', _budget: budget } }, { title: 'Two', doc: { type: 'doc', _budget: budget } }] as unknown as Parameters<typeof seriesBudgetReport>[0];

beforeEach(() => {
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => { saved.set(k, v); }, removeItem: (k: string) => { saved.delete(k); },
  });
});
afterEach(() => { useBudgetAmountsStore.setState({ hidden: false }); vi.unstubAllGlobals(); });

describe('hidden budget amounts', () => {
  const tables: Array<[string, ReportTable]> = [
    ['top sheet', topSheet(budget, days)], ['detail', budgetDetail(budget, days)], ['cash flow', cashFlowTable(budget, shootDays)],
    ['comparison', compareBudgets(budget, days, { name: 'Old', budget, days })],
    ['series budget', seriesBudgetReport(episodes)], ['episode budgets', episodeBudgetsReport(episodes)],
  ];

  it.each(tables)('cover every figure of the %s', (_, table) => {
    expect(table.rows.length).toBeGreaterThan(0);
    const figures = table.rows.flat().filter((v) => typeof v === 'number');
    expect(figures.length).toBeGreaterThan(0);
    for (const v of figures) expect(reportCellText(table, v, true)).toBe(HIDDEN_AMOUNT);
    expect(figures.some((v) => reportCellText(table, v) !== HIDDEN_AMOUNT)).toBe(true);
  });

  it('cover the amounts written in words, a short one inside a longer one too', () => {
    const table = topSheet(budget, days);
    const names = table.rows.map((row) => reportCellText(table, row[1], true));
    expect(names).toContain(`Georgia (30%) on ${HIDDEN_AMOUNT}`);
    expect(names).toContain(`City (5%) on ${HIDDEN_AMOUNT}`);
    expect(names.join()).not.toContain('$');
  });

  it('leave exports and other reports alone', () => {
    useBudgetAmountsStore.getState().setHidden(true);
    const table = topSheet(budget, days);
    expect(reportToCsv(table)).toContain(`on ${formatMoney(500.25, 'USD')}`);
    expect(reportToCsv(table)).not.toContain(HIDDEN_AMOUNT);
    expect(reportCellText({ title: '', columns: ['Pages'], rows: [[3]], numberFormat: {} }, 3, true)).toBe('3');
  });

  it('cover the boxes for rates, cutoffs and limits, which cannot be typed in', async () => {
    // A server render reads the store as it was first loaded, so each page is a fresh start of the app.
    const page = async () => {
      vi.resetModules();
      const [{ createElement }, { renderToStaticMarkup }, { FringeList, IncentiveList, MoneyBox }] =
        await Promise.all([import('react'), import('react-dom/server'), import('./BudgetLists')]);
      return [
        createElement(MoneyBox, { value: 8533, label: 'Rate', onChange: () => {} }),
        createElement(FringeList, { budget, onChange: () => {} }),
        createElement(IncentiveList, { budget, totals: budgetTotals(budget, days).incentives, onChange: () => {} }),
      ].map((el) => renderToStaticMarkup(el)).join('');
    };
    const amounts = ['8533', '7311', '9422'];
    const open = await page();
    for (const n of amounts) expect(open).toContain(n);
    useBudgetAmountsStore.getState().setHidden(true);
    const covered = await page();
    for (const n of amounts) expect(covered).not.toContain(n);
    expect(covered).toMatch(/readOnly="" aria-label="Rate"/);
    expect(covered).toContain('value="8"');
  });

  it('cover the note on a line, and how long it is', async () => {
    const page = async (note: string) => {
      vi.resetModules();
      const [{ createElement }, { renderToStaticMarkup }, { LineNote }] =
        await Promise.all([import('react'), import('react-dom/server'), import('./BudgetLists')]);
      return renderToStaticMarkup(createElement(LineNote, { note, onChange: () => {}, onFocus: () => {}, onBlur: () => {} }));
    };
    const notes = ['Quote from Ana: 4,250 all in', 'Asked for 900\nOffered 750\nWaiting'];
    expect(await page(notes[0])).toContain('4,250');
    useBudgetAmountsStore.getState().setHidden(true);
    const covered = await Promise.all([await page(notes[0]), await page(notes[1])]);
    expect(covered[0]).toContain(`value="${HIDDEN_AMOUNT}"`);
    expect(covered[0]).toContain('readOnly=""');
    expect(covered[0]).not.toMatch(/Ana|4,250/);
    expect(covered[1]).toBe(covered[0]);
  });

  it('cover spending limits, what is left or over, and caps', async () => {
    const page = async (limit: number) => {
      vi.resetModules();
      const [{ createElement }, { renderToStaticMarkup }, { useEditorStore }, { default: BudgetDialog }] =
        await Promise.all([import('react'), import('react-dom/server'), import('../stores/editorStore'), import('./BudgetDialog')]);
      // A server render reads the state the store started with.
      Object.assign(useEditorStore.getInitialState(), {
        budget: { ...budget, contingency: 0, limit, accounts: budget.accounts.map((a) => (a.id === 'camera' ? { ...a, limit: 100 } : a)) },
      });
      return renderToStaticMarkup(createElement(BudgetDialog, { editor: null as never, onClose: () => {} }));
    };
    const [left, over] = [await page(9000), await page(400)];
    // The lines come to 505.25.
    for (const n of ['value="9000"', '$9,000.00', '$8,494.75', '$405.25']) expect(left).toContain(n);
    expect(over).toContain('$105.25');
    useBudgetAmountsStore.getState().setHidden(true);
    for (const covered of [await page(9000), await page(400)]) {
      expect(covered).not.toMatch(/\$|value="(9000|400)"/);
      expect(covered).toContain(HIDDEN_AMOUNT);
    }

    const capped = { ...budget, accounts: budget.accounts.map((a) => ({ ...a, lines: a.lines.map((l) => ({ ...l, cap: 77 })) })) };
    const detail = budgetDetail(capped, days);
    expect(detail.rows.flat()).toContain(77);
    expect(detail.rows.flat().map((v) => reportCellText(detail, v, true)).join()).not.toMatch(/77|\$/);
  }, 20_000);

  it('stay hidden the next time the app opens, until they are shown', async () => {
    const reopened = async () => {
      vi.resetModules();
      return (await import('../stores/budgetAmountsStore')).useBudgetAmountsStore.getState().hidden;
    };
    expect(await reopened()).toBe(false);
    useBudgetAmountsStore.getState().setHidden(true);
    expect(await reopened()).toBe(true);
    useBudgetAmountsStore.getState().setHidden(false);
    expect(await reopened()).toBe(false);
  });
});
