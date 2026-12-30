import { describe, expect, it } from 'vitest';
import {
  budgetDays, budgetDetail, budgetTotals, convertBudget, newBudgetIncentive, newBudgetLine, normalizeBudget, relabelBudget, removeCharge,
  startingBudget, topSheet, type Budget, type BudgetAccount,
} from './budget';
import { compareBudgets } from './budgetCompare';
import { cashFlowTable } from './budgetCashFlow';
import { episodeBudgetsReport, seriesBudgetReport } from './seriesBudget';
import { parseCsv } from './avImport';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { reportToCsv } from './scriptReports';
import { csvDelimiter, csvText, findRates, lineAtRate, mergeRates, normalizeRates, rateTable, readRates } from './rateList';

const noDays = budgetDays([]);
const withAccounts = (accounts: Record<string, Partial<BudgetAccount>>, patch: Partial<Budget> = {}): Budget => {
  const budget = startingBudget();
  return { ...budget, contingency: 0, ...patch, accounts: budget.accounts.map((a) => ({ ...a, ...accounts[a.id] })) };
};
const flat = (rate: number, fields = {}) => newBudgetLine({ unit: 'flat', rate, ...fields });

describe('tax incentives', () => {
  const georgia = { id: 'ga', name: 'Georgia', percent: 30, cap: 0, fringes: false };
  const budget = (incentive = {}) => withAccounts({
    camera: { fringe: 10, lines: [flat(1000, { name: 'Operator', incentives: ['ga'] }), flat(500, { name: 'Lens' })] },
  }, { contingency: 10, incentives: [{ ...georgia, ...incentive }] });

  it('pays its percentage of the lines that qualify, off the grand total', () => {
    expect(budgetTotals(budget(), noDays)).toMatchObject({ total: 1815, incentives: [{ qualifying: 1000, amount: 300 }], credit: 300, net: 1515 });
    expect(budgetTotals(budget({ fringes: true }), noDays)).toMatchObject({ incentives: [{ qualifying: 1100, amount: 330 }], net: 1485 });
    expect(budgetTotals(budget({ cap: 250 }), noDays)).toMatchObject({ incentives: [{ qualifying: 1000, amount: 250 }], net: 1565 });
  });

  it('never pays a negative amount', () => {
    const refund = withAccounts({ camera: { lines: [flat(-100, { incentives: ['ga'] })] } }, { incentives: [georgia] });
    expect(budgetTotals(refund, noDays)).toMatchObject({ credit: 0, net: -100 });
  });

  it('closes the top sheet and the detail on the net cost, and says which lines qualify', () => {
    expect(topSheet(budget(), noDays).rows.slice(-3)).toEqual([
      ['', 'Grand total', '', '', 1815], ['', 'Georgia (30%) on $1,000.00', '', '', -300], ['', 'Net cost', '', '', 1515],
    ]);
    const { columns, rows } = budgetDetail(budget(), noDays);
    expect(columns.at(-2)).toBe('Qualifies for');
    expect(rows.find((r) => r[2] === 'Operator')!.at(-2)).toBe('Georgia (30%)');
    expect(rows.find((r) => r[2] === 'Lens')!.at(-2)).toBe('');
    expect(rows.every((r) => r.length === columns.length)).toBe(true);
    // Without one, nothing changes.
    expect(topSheet(budget({ percent: 0 }), noDays).rows.at(-1)![1]).toBe('Grand total');
  });

  it('is in the comparison and the series reports', () => {
    const plain = withAccounts({ camera: { lines: [flat(1000)] } });
    const rows = compareBudgets(plain, noDays, { name: 'Other', budget: budget(), days: noDays }).rows;
    expect(rows.slice(-2)).toEqual([['', 'Estimated incentives', 0, -300, 300], ['', 'Net cost', 1000, 1515, -515]]);
    const episodes = [plain, budget()].map((b, i) => ({ id: `e${i}`, title: `Episode ${i + 1}`, doc: { type: 'doc', content: [], _budget: b }, timing: DEFAULT_TIMING_OPTIONS }));
    expect(seriesBudgetReport(episodes).rows.slice(-2)).toEqual([['', 'Estimated incentives', -300, 0, -300], ['', 'Net cost', 2515, 1000, 1515]]);
    const table = episodeBudgetsReport(episodes);
    expect(table.rows.at(-1)!.slice(-3)).toEqual([2815, -300, 2515]);
    expect(table.rows.every((r) => r.length === table.columns.length)).toBe(true);
    expect(episodeBudgetsReport(episodes.slice(0, 1)).columns.at(-1)).toBe('Total');
  });

  it('comes off every line when it is removed', () => {
    const without = removeCharge(budget(), 'incentives', 'ga');
    expect(without.incentives).toEqual([]);
    expect(without.accounts.flatMap((a) => a.lines).some((l) => l.incentives?.length)).toBe(false);
  });
});

describe('caps and spending limits', () => {
  const budget = withAccounts({
    camera: { fringe: 10, limit: 400, lines: [
      newBudgetLine({ name: 'Kit', count: 2, quantity: 10, rate: 50, cap: 500, incentives: ['x'] }), flat(100, { name: 'Tape', cap: 500 }), flat(-900, { name: 'Refund', cap: 5 }),
    ] },
  }, { limit: 1000, currencies: [{ code: 'EUR', rate: 1.25 }], incentives: [{ id: 'x', name: 'X', percent: 10, cap: 0, fringes: false }] });
  const camera = (b: Budget) => budgetTotals(b, noDays).sections.flatMap((s) => s.accounts).find((a) => a.account.id === 'camera')!;

  it('counts a line up to its cap, and charges fringes and incentives on that', () => {
    expect(camera(budget)).toMatchObject({ lines: [500, 100, -900], uncapped: [1000, 100, -900], amount: -300, fringes: -30 });
    expect(budgetTotals(budget, noDays).incentives[0].qualifying).toBe(500);
  });

  it('caps a line in another currency in the budget’s own', () => {
    expect(camera(withAccounts({ camera: { lines: [flat(100, { currency: 'EUR', cap: 110 })] } }, { currencies: budget.currencies }))).toMatchObject({ lines: [110], uncapped: [125] });
  });

  it('changes no figure for a spending limit, and leaves it out of the top sheet', () => {
    const { limit, ...without } = budget;
    expect(limit).toBe(1000);
    const free = { ...without, accounts: budget.accounts.map((a) => ({ ...a, limit: undefined })) };
    expect(topSheet(budget, noDays)).toEqual(topSheet(free, noDays));
  });

  it('shows the caps in the detail, only when there are some', () => {
    const { columns, rows } = budgetDetail(budget, noDays);
    const cap = columns.indexOf('Most this line can cost');
    expect(rows.filter((r) => ['Kit', 'Tape', 'Refund'].includes(String(r[2]))).map((r) => [r[cap], r.at(-1)])).toEqual([[500, 500], [500, 100], [5, -900]]);
    expect(rows.every((r) => r.length === columns.length)).toBe(true);
    expect(budgetDetail(withAccounts({ camera: { lines: [flat(1)] } }), noDays).columns).not.toContain('Most this line can cost');
  });

  it('spends no more than the cap over the weeks', () => {
    const days = budgetDays(['2027-03-01', '2027-03-08', '2027-03-15'].map((date, i) => ({ day: { id: date, label: '', date, sceneIds: [] }, number: i + 1, scenes: [], strips: [], missing: [], eighths: 0 })));
    const daily = withAccounts({ camera: { lines: [newBudgetLine({ follows: 'shoot', rate: 100, cap: 150 })] } }, { prepWeeks: 0, postWeeks: 0 });
    expect(cashFlowTable(daily, days).rows.at(-1)!.slice(-3)).toEqual([50, 100, 150]);
  });

  it('converts both with the budget, and back', () => {
    const euro = convertBudget(budget, 'EUR')!;
    expect(euro.limit).toBe(800);
    expect(camera(euro).account).toMatchObject({ limit: 320, lines: [{ cap: 400 }, { cap: 400 }, { cap: 4 }] });
    expect(convertBudget(euro, 'USD')!.limit).toBe(1000);
    expect('limit' in convertBudget({ ...budget, limit: undefined }, 'EUR')!.accounts[0]).toBe(false);
  });

  it('survives a save, and drops one that is not an amount', () => {
    expect(normalizeBudget(JSON.parse(JSON.stringify(budget)))).toEqual(budget);
    const damaged = normalizeBudget({ limit: -5, accounts: [{ limit: 'x', lines: [{ cap: 0 }, { cap: '9' }] }] })!;
    expect([damaged, damaged.accounts[0]].some((x) => 'limit' in x) || damaged.accounts[0].lines.some((l) => 'cap' in l)).toBe(false);
  });
});

describe('several currencies', () => {
  const budget = withAccounts({
    camera: { lines: [flat(100, { name: 'Local' }), flat(100, { name: 'Paris', currency: 'EUR', fringes: ['f'] })] },
  }, { currencies: [{ code: 'EUR', rate: 1.08 }, { code: 'GBP', rate: 1.35 }], fringes: [{ id: 'f', name: 'Tax', percent: 10, cutoff: 54 }] });

  it('counts a line at its exchange rate, with the cutoff in the budget’s currency', () => {
    expect(budgetTotals(budget, noDays)).toMatchObject({ total: 213.4 });
    expect(topSheet(budget, noDays).summary).toBe('Amounts in USD · 0 shoot days · 1 EUR = 1.08 USD');
    const { columns, rows } = budgetDetail(budget, noDays);
    const currency = columns.indexOf('Currency');
    expect(rows.filter((r) => r[2] === 'Local' || r[2] === 'Paris').map((r) => [r[currency - 1], r[currency], r.at(-1)])).toEqual([[100, 'USD', 100], [100, 'EUR', 108]]);
    expect(rows.every((r) => r.length === columns.length)).toBe(true);
  });

  it('counts a line with no exchange rate as zero, and says so', () => {
    const missing = normalizeBudget({ ...budget, currencies: [] })!;
    expect(missing.currencies).toEqual([{ code: 'EUR', rate: 0 }]);
    expect(budgetTotals(missing, noDays).total).toBe(100);
    expect(topSheet(missing, noDays).summary).toContain('EUR has no exchange rate yet');
  });

  it('converts to a listed currency and back without changing what anything costs', () => {
    const euro = convertBudget(budget, 'EUR')!;
    expect(euro.currency).toBe('EUR');
    expect(euro.fringes[0].cutoff).toBe(50);
    expect(euro.accounts.find((a) => a.id === 'camera')!.lines.map((l) => [l.rate, l.currency])).toEqual([[100, 'USD'], [100, undefined]]);
    expect(budgetTotals(euro, noDays).total).toBe(197.59);
    expect(euro.currencies.find((c) => c.code === 'GBP')!.rate).toBe(1.25);
    const back = convertBudget(euro, 'USD')!;
    expect(budgetTotals(back, noDays).total).toBe(213.4);
    expect(new Map(back.currencies.map((c) => [c.code, c.rate]))).toEqual(new Map([['EUR', 1.08], ['GBP', 1.35]]));
    expect(convertBudget(budget, 'JPY')).toBeNull();
  });

  it('never rounds a limit down to none', () => {
    const tiny = { ...budget, currency: 'IDR', currencies: [{ code: 'USD', rate: 16000 }], incentives: [{ ...newBudgetIncentive(), cap: 10 }] };
    const usd = convertBudget(tiny, 'USD')!;
    expect(usd.incentives[0].cap).toBeGreaterThan(0);
    expect(usd.fringes[0].cutoff).toBeGreaterThan(0);
  });

  it('asks for the exchange rates again when the amounts are only relabelled', () => {
    const yen = relabelBudget(budget, 'JPY');
    expect(yen.currencies).toEqual([{ code: 'EUR', rate: 0 }, { code: 'GBP', rate: 0 }]);
    const euro = relabelBudget(budget, 'EUR');
    expect(euro.accounts.find((a) => a.id === 'camera')!.lines.some((l) => 'currency' in l)).toBe(false);
  });

  it('compares with a budget in a currency it has a rate for', () => {
    const other = withAccounts({ camera: { lines: [flat(100)] } }, { currency: 'EUR' });
    const table = compareBudgets(budget, noDays, { name: 'Paris', budget: other, days: noDays });
    expect(table.rows.at(-1)).toEqual(['', 'Grand total', 213.4, 108, 105.4]);
    expect(table.summary).toContain('1 EUR = 1.08 USD');
    expect(compareBudgets(budget, noDays, { name: 'Tokyo', budget: { ...other, currency: 'JPY' }, days: noDays })).toMatchObject({ rows: [] });
  });

  it('converts the cash flow', () => {
    const days = budgetDays([{ day: { id: 'd', label: '', date: '2027-03-01', sceneIds: [] }, number: 1, scenes: [], strips: [], missing: [], eighths: 0 }]);
    expect(cashFlowTable(budget, days).rows.at(-1)!.at(-1)).toBe(213.4);
  });

  it('survives a save, and makes damaged data safe', () => {
    const saved = { ...budget, incentives: [{ ...newBudgetIncentive(), name: 'X', cap: 5, fringes: true }] };
    expect(normalizeBudget(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    const damaged = normalizeBudget({
      currency: 'USD', currencies: [null, { code: 'USD', rate: 2 }, { code: 'eur', rate: 1 }, { code: 'EUR', rate: -1 }, { code: 'EUR', rate: 3 }],
      incentives: ['x', { percent: 'a', cap: -4 }], accounts: [{ lines: [{ currency: 'USD', incentives: 'x' }] }],
    })!;
    expect(damaged.currencies).toEqual([{ code: 'EUR', rate: 0 }]);
    expect(damaged.incentives).toMatchObject([{ name: '', percent: 0, cap: 0, fringes: false }]);
    expect('currency' in damaged.accounts[0].lines[0] || 'incentives' in damaged.accounts[0].lines[0]).toBe(false);
  });
});

describe('the rate list', () => {
  const read = (csv: string, currency = 'USD') => {
    const delimiter = csvDelimiter(csv);
    return readRates(parseCsv(csv, delimiter), currency, delimiter);
  };

  it('finds the columns by their headings, under title rows', () => {
    expect(read('Acme Rentals 2027,,,\n\nPosition,Department,Rate,Per\nCamera operator,2400,"$1,250.50",day\nGaffer,Lighting,£400,Weekly\nCAMERA,,,\n')).toEqual({
      skipped: 1,
      items: [
        { name: 'Camera operator', rate: 1250.5, unit: 'day', currency: 'USD', account: '2400' },
        { name: 'Gaffer', rate: 400, unit: 'week', currency: 'GBP', account: 'Lighting' },
      ],
    });
  });

  it('reads a column for each unit', () => {
    expect(read('Role,Daily,Weekly (5 days),Hourly rate (EUR)\nGrip,300,1300,\nBest boy,,,40')!.items.map((r) => [r.name, r.rate, r.unit, r.currency])).toEqual([
      ['Grip', 300, 'day', 'USD'], ['Grip', 1300, 'week', 'USD'], ['Best boy', 40, 'hour', 'EUR'],
    ]);
  });

  it('reads decimal commas, grouped thousands and other separators', () => {
    const rates = (csv: string) => read(csv)!.items.map((r) => r.rate);
    expect(rates('Name;Rate\na;1.250,50\nb;1 250,00\nc;1.250.000')).toEqual([1250.5, 1250, 1250000]);
    expect(rates('Name;Rate\na;1.250')).toEqual([1250]);
    expect(rates('Name;Rate\na;450.5')).toEqual([450.5]);
    expect(rates('Name\tRate\na\t"1,00,000"\nb\t-50\nc\t450 10-hour day')).toEqual([100000, -50, 450]);
  });

  it('gives nothing for a table without a name and a rate', () => {
    expect(read('a,b\n1,2')).toBeNull();
    expect(read('')).toBeNull();
  });

  it('reads the old Windows encoding', () => {
    expect(csvText(new Uint8Array([0x52, 0xe9, 0x67]).buffer)).toBe('Rég');
    expect(csvText(new TextEncoder().encode('Régie €').buffer as ArrayBuffer)).toBe('Régie €');
  });

  it('reads back the list it saves', () => {
    const { items } = read('Name,Rate,Unit,Currency,Account\n"Truck, 3 ton",90,day,EUR,3000\nPermit,500,flat,USD,')!;
    expect(read(reportToCsv(rateTable(items)).replace('\uFEFF', ''), 'GBP')).toEqual({ items, skipped: 0 });
    expect(normalizeRates(JSON.parse(JSON.stringify(items)))).toEqual(items);
    expect(normalizeRates([null, { name: 'x' }, { name: 'y', rate: 1, unit: 'eon', currency: 5 }])).toEqual([{ name: 'y', rate: 1, currency: 'USD', account: '' }]);
  });

  it('updates a rate that is already there', () => {
    const [grip] = read('Name,Rate\nGrip,300')!.items;
    expect(mergeRates([grip], [{ ...grip, name: 'GRIP', rate: 320 }, { ...grip, unit: 'week', rate: 1400 }]).map((r) => r.rate)).toEqual([320, 1400]);
  });

  it('searches by every word, with the account’s own first', () => {
    const list = read('Name,Rate,Account\nSound mixer,1,Sound\nCamera operator,2,2400\nB camera operator,3,')!.items;
    const camera = { code: '2400', name: 'Camera' };
    expect(findRates(list, '', camera)[0].name).toBe('Camera operator');
    expect(findRates(list, 'OPER b', camera).map((r) => r.name)).toEqual(['B camera operator']);
  });

  it('fills in a line, leaving the schedule only when the rate is not by the day', () => {
    const line = newBudgetLine({ name: 'MAYA', follows: 'work', source: { kind: 'cast', name: 'MAYA' }, currency: 'GBP' });
    const rate = { name: 'Lead', rate: 900, unit: 'day' as const, currency: 'USD', account: '' };
    const daily = lineAtRate(line, rate, 'USD');
    expect(daily).toMatchObject({ name: 'MAYA', rate: 900, follows: 'work', unit: 'day' });
    expect('currency' in daily).toBe(false);
    const weekly = lineAtRate({ ...line, quantity: 9 }, { ...rate, unit: 'week', currency: 'EUR' }, 'USD');
    expect(weekly).toMatchObject({ unit: 'week', quantity: 1, currency: 'EUR' });
    expect('follows' in weekly).toBe(false);
    expect(lineAtRate(newBudgetLine({ quantity: 5 }), rate, 'USD')).toMatchObject({ name: 'Lead', quantity: 5 });
  });
});

describe('notes on lines', () => {
  const noted = withAccounts({
    camera: { fringe: 10, lines: [flat(100, { name: 'Lens', note: ' Quote from Ames,\nvalid to May ' }), flat(50, { name: 'Tripod' })] },
  });

  it('puts them beside their lines in the detail when asked, never on the top sheet', () => {
    const { columns, rows } = budgetDetail(noted, noDays, true);
    expect(columns.slice(-2)).toEqual(['Notes', 'Total']);
    expect(rows.filter((r) => r[2]).slice(0, 2).map((r) => r.at(-2))).toEqual(['Quote from Ames,\nvalid to May', '']);
    expect(rows.every((r) => r.length === columns.length)).toBe(true);
    expect(topSheet(noted, noDays)).toEqual(topSheet(withAccounts({ camera: { fringe: 10, lines: [flat(100), flat(50)] } }), noDays));
  });

  it('leaves them out unless asked, also of Reports, and has no column when there are none', () => {
    expect(budgetDetail(noted, noDays).columns).not.toContain('Notes');
    expect(JSON.stringify(budgetDetail(noted, noDays))).not.toContain('Ames');
    expect(budgetDetail(withAccounts({ camera: { lines: [flat(1, { note: '  ' })] } }), noDays, true).columns).not.toContain('Notes');
  });

  it('are read back from a saved script, and dropped when they are not text', () => {
    expect(normalizeBudget(JSON.parse(JSON.stringify(noted)))).toEqual(noted);
    for (const note of [5, {}, '', ' \n']) {
      const [line] = normalizeBudget({ accounts: [{ lines: [{ name: 'Lens', note }] }] })!.accounts[0].lines;
      expect('note' in line).toBe(false);
    }
  });
});
