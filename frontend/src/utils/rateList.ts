/**
 * The writer's own list of rates: what a camera operator costs a day, a truck a
 * week. Read from a spreadsheet saved as CSV and used to fill in budget lines
 * (utils/budget).
 *
 * Rate cards are laid out in many ways, so the columns are found by their
 * headings, below any title rows. One row can have several rates, such as a
 * Daily and a Weekly column. Pure: no store, no file.
 */
import { t } from '../i18n';
import type { ReportTable } from '../plugins/registry';
import { BUDGET_CURRENCIES, BUDGET_UNITS, type BudgetLine, type BudgetUnit } from './budget';

export interface RateItem {
  name: string;
  rate: number;
  /** What the rate is for; without it, a line keeps the unit it has. */
  unit?: BudgetUnit;
  currency: string;
  /** The number or name of the account it belongs in; empty when the list does not say. */
  account: string;
}

const HEADINGS = {
  account: /^(account|acct|category|department|dept|section)( (code|number|no|name))?$|^code$/,
  currency: /^(currency|ccy|cur)( code)?$/,
  unit: /^(unit|units|per|basis|period|(rate|pay|unit) (type|unit|basis))$/,
  name: /^(name|line|line item|item|position|role|job|job title|title|description|classification|crew|craft|resource|equipment|service)$/,
  rate: /\b(rate|rates|amount|price|cost|fee|pay|salary|wage|scale)\b/,
};
const UNIT_WORDS: ReadonlyArray<readonly [BudgetUnit, RegExp]> = [
  // "Weekly (5 days)" is a weekly rate, so the adverbs are tried first.
  ['hour', /\bhourly\b/], ['day', /\bdaily\b/], ['week', /\bweekly\b/], ['month', /\bmonthly\b/], ['flat', /\b(flat|fixed|lump sum|allowance|buyout)\b/],
  ['day', /\bdays?\b/], ['week', /\b(weeks?|wks?)\b/], ['month', /\b(months?|mo)\b/], ['hour', /\b(hours?|hrs?)\b/],
];

const plain = (cell: string) => cell.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();

function unitIn(cell: string): BudgetUnit | undefined {
  const words = plain(cell);
  return BUDGET_UNITS.find((u) => words === plain(t(`tools:budget.unit.${u}`))) ?? UNIT_WORDS.find(([, pattern]) => pattern.test(words))?.[0];
}

const SYMBOLS: Record<string, string> = { '€': 'EUR', '£': 'GBP', '₹': 'INR' };
/** The currency a cell names by its code or by a sign only one currency uses. */
function currencyIn(cell: string): string | undefined {
  const code = cell.toUpperCase().match(/[A-Z]+/g)?.find((word) => BUDGET_CURRENCIES.includes(word));
  return code ?? Object.entries(SYMBOLS).find(([sign]) => cell.includes(sign))?.[1];
}

type Column = keyof typeof HEADINGS;
function headingOf(cell: string): Column | undefined {
  const words = plain(cell);
  if (!words) return undefined;
  const shown: Array<[Column, string]> = [
    ['account', t('tools:budget.code')], ['currency', t('tools:budget.currency')], ['unit', t('tools:budget.unitColumn')],
    ['name', t('tools:budget.line')], ['rate', t('tools:budget.rate')],
  ];
  return shown.find(([, label]) => plain(label) === words)?.[0]
    ?? (Object.keys(HEADINGS) as Column[]).find((column) => HEADINGS[column].test(words))
    ?? (unitIn(cell) ? 'rate' : undefined);
}

// A space only groups thousands: "450 10-hour" is 450.
const AMOUNT = /\d+(?:[.,'’]\d+|[ \u00a0\u202f]\d{3}(?!\d))*/;

/** The first number in a cell such as "$1,250.00 / day", or null. */
function readAmount(cell: string, decimalComma: boolean): number | null {
  const found = cell.match(AMOUNT)?.[0].replace(/[ \u00a0\u202f'’]/g, '');
  if (!found) return null;
  const [group, point] = decimalComma ? ['.', ','] : [',', '.'];
  let digits = found.replaceAll(group, '');
  // Two of them cannot both be the decimal point: 1.250.000.
  digits = digits.split(point).length > 2 ? digits.replaceAll(point, '') : digits.replace(point, '.');
  const value = Number(digits);
  if (!Number.isFinite(value)) return null;
  return /^\s*(\p{Sc}\s*)?[-−]|^\s*\(.*\)\s*$/u.test(cell) ? -value : value;
}

/** What separates the columns: whichever of comma, semicolon and tab the first lines have most of. */
export function csvDelimiter(text: string): string {
  const start = text.split(/\r?\n/).slice(0, 10).join('\n').replace(/"[^"]*"/g, '');
  const count = (mark: string) => start.split(mark).length;
  return [';', '\t'].reduce((best, mark) => (count(mark) > count(best) ? mark : best), ',');
}

/** Excel writes a CSV as UTF-8, or in the old Windows encoding. */
export function csvText(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export interface ReadRates {
  items: RateItem[];
  /** Rows with something in them, but no name or no rate. */
  skipped: number;
}

/** The rates in a table, or null when no row has a heading for the name and one for a rate. A rate that names no currency is in `currency`. */
export function readRates(rows: readonly string[][], currency: string, delimiter = ','): ReadRates | null {
  let at = -1;
  let headings: Array<Column | undefined> = [];
  for (const [i, row] of rows.slice(0, 20).entries()) {
    headings = row.map(headingOf);
    if (headings.includes('name') && headings.includes('rate')) { at = i; break; }
  }
  if (at < 0) return null;

  const heads = rows[at];
  const cell = (row: string[], column: Column) => (headings.includes(column) ? row[headings.indexOf(column)]?.trim() ?? '' : '');
  const rateColumns = headings.flatMap((h, i) => (h === 'rate' ? [{ i, unit: unitIn(heads[i]), currency: currencyIn(heads[i]) }] : []));
  const body = rows.slice(at + 1);
  const amounts = body.flatMap((row) => rateColumns.map(({ i }) => row[i]?.match(AMOUNT)?.[0] ?? ''));
  const decimalComma = amounts.some((n) => /,\d{1,2}$/.test(n)) || (delimiter === ';' && !amounts.some((n) => /\.\d{1,2}$/.test(n)));

  const items: RateItem[] = [];
  let skipped = 0;
  for (const row of body) {
    const name = cell(row, 'name');
    const found = !name ? [] : rateColumns.flatMap((column): RateItem[] => {
      const typed = row[column.i] ?? '';
      const rate = readAmount(typed, decimalComma);
      if (rate === null) return [];
      const unit = unitIn(cell(row, 'unit')) ?? column.unit ?? unitIn(typed);
      return [{
        name, rate, ...(unit ? { unit } : {}), account: cell(row, 'account'),
        currency: currencyIn(cell(row, 'currency')) ?? currencyIn(typed) ?? column.currency ?? currency,
      }];
    });
    items.push(...found);
    if (found.length === 0 && row.some((c) => c.trim())) skipped++;
  }
  return { items, skipped };
}

/** A saved list, made safe to use. */
export function normalizeRates(raw: unknown): RateItem[] {
  return (Array.isArray(raw) ? raw : []).flatMap((r): RateItem[] => {
    if (!r || typeof r !== 'object' || typeof r.name !== 'string' || !Number.isFinite(r.rate)) return [];
    const unit = BUDGET_UNITS.find((u) => u === r.unit);
    return [{
      name: r.name, rate: r.rate, ...(unit ? { unit } : {}), account: typeof r.account === 'string' ? r.account : '',
      currency: /^[A-Z]{3}$/.test(r.currency) ? r.currency : 'USD',
    }];
  });
}

/** The list with those rates added; one for the same thing, unit, currency and account takes the new rate. */
export function mergeRates(list: readonly RateItem[], added: readonly RateItem[]): RateItem[] {
  const key = (r: RateItem) => [plain(r.name), r.unit ?? '', r.currency, plain(r.account)].join('\u0000');
  return [...new Map([...list, ...added].map((r) => [key(r), r])).values()];
}

/** The rates whose name or account has every word searched for, those of this account first. */
export function findRates(list: readonly RateItem[], search: string, account: { code: string; name: string }): RateItem[] {
  const words = plain(search).split(' ').filter(Boolean);
  const own = new Set([plain(account.code), plain(account.name)].filter(Boolean));
  const found = list.filter((r) => { const text = plain(`${r.name} ${r.account}`); return words.every((w) => text.includes(w)); });
  const isOwn = (r: RateItem) => own.has(plain(r.account));
  return [...found.filter(isOwn), ...found.filter((r) => !isOwn(r))];
}

/**
 * The line at that rate. A line on the Shooting Schedule stays there for a
 * daily rate; its days cannot be multiplied by a weekly or a flat one, so for
 * those it goes back to a typed quantity of 1.
 */
export function lineAtRate(from: BudgetLine, item: RateItem, budgetCurrency: string): BudgetLine {
  const { follows, ...line } = from;
  delete line.currency;
  const staysOn = follows && (!item.unit || item.unit === 'day');
  return {
    ...line,
    name: line.name.trim() ? line.name : item.name,
    rate: item.rate,
    ...(item.currency === budgetCurrency ? {} : { currency: item.currency }),
    ...(staysOn ? { follows } : { unit: item.unit ?? line.unit, ...(follows ? { quantity: 1 } : {}) }),
  };
}

/** The list as a table to save as CSV. Its words are English in every language, so that any copy of the app reads it back. */
export const rateTable = (list: readonly RateItem[]): ReportTable => ({
  title: 'Rate List', // i18n-ignore: part of the file's name
  columns: ['Name', 'Rate', 'Unit', 'Currency', 'Account'],
  rows: list.map((r) => [r.name, r.rate, r.unit ?? '', r.currency, r.account]),
});
