/**
 * The production budget: accounts in the four parts every top sheet has
 * (above the line, production, post-production, other), each with its lines
 * and a fringe rate, and a contingency on the whole.
 *
 * A line is people × quantity × rate. Its quantity is typed, or follows the
 * Shooting Schedule: the shoot days, the days a character works (with or
 * without the days held between) or the days shot at a location, so the budget
 * keeps up as scenes move between days.
 *
 * Fringes are the account's percentage, unless a line names its own from the
 * budget's list of fringes and taxes. What is spent in which week is worked
 * out from the same figures (utils/budgetCashFlow).
 *
 * A line can be in another currency, at the exchange rate the writer typed for
 * it. Tax incentives are estimated the same way fringes are charged: a
 * percentage of the lines that name them, taken off the grand total.
 *
 * A line can have a cap, the most it is ever counted at. An account and the
 * whole budget can have a spending limit, which changes no figure: the dialog
 * says how far under or over it they are.
 *
 * Saved with the script as `_budget` (utils/saveContent); null until the
 * writer changes something. Pure: no store, no document.
 */
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { uuid } from './uuid';
import { characterKey } from './nodeText';
import { DOOD_CODES, dayOutOfDays } from './dayOutOfDays';
import type { ReportTable } from '../plugins/registry';
import { calendarDays, type ScheduledDay, type ScheduleScene } from './shootingSchedule';

export const BUDGET_SECTIONS = ['above', 'production', 'post', 'other'] as const;
export type BudgetSection = (typeof BUDGET_SECTIONS)[number];

export const BUDGET_UNITS = ['flat', 'hour', 'day', 'week', 'month'] as const;
export type BudgetUnit = (typeof BUDGET_UNITS)[number];

/** What a line's quantity is read from instead of being typed. */
export const BUDGET_FOLLOWS = ['shoot', 'work', 'workHold', 'location'] as const;
export type BudgetFollows = (typeof BUDGET_FOLLOWS)[number];

/** When an account's lines are paid for, unless they follow the schedule. */
export const BUDGET_PAID = ['prep', 'shoot', 'post', 'whole'] as const;
export type BudgetPaid = (typeof BUDGET_PAID)[number];

/** A payroll tax, a benefit or a sales tax, charged on the lines that name it. */
export interface BudgetFringe {
  id: string;
  name: string;
  percent: number;
  /** The most of one person's pay on a line it is charged on; 0 for no limit. */
  cutoff: number;
}

/** A currency lines can be in besides the budget's own. */
export interface BudgetCurrency {
  /** ISO 4217. */
  code: string;
  /** What one of it is worth in the budget's currency; 0 until the writer types it. */
  rate: number;
}

/** A tax credit or rebate, estimated on the lines that name it. */
export interface BudgetIncentive {
  id: string;
  name: string;
  percent: number;
  /** The most it pays; 0 for no limit. */
  cap: number;
  /** Do the fringes on those lines qualify too? */
  fringes: boolean;
}

/** Among a line's fringes, the account's own percentage. */
export const ACCOUNT_FRINGE = 'account';

export interface BudgetLine {
  id: string;
  name: string;
  /** How many people or things. */
  count: number;
  /** How many units each; unused while the line follows the schedule. */
  quantity: number;
  unit: BudgetUnit;
  rate: number;
  follows?: BudgetFollows;
  /** The fringes charged on the line, by id; without it, the account's percentage alone. */
  fringes?: string[];
  /** What its rate is in, when not the budget's currency. */
  currency?: string;
  /** The incentives it qualifies for, by id. */
  incentives?: string[];
  /** The most the line counts for, before fringes, in the budget's currency; without it, no cap. */
  cap?: number;
  /** What the writer wants to remember about it: whose quote it is, what it includes. */
  note?: string;
  /** The script element the line was added for: a character, a location or a tagged item. */
  source?: { kind: 'cast' | 'location' | 'tag'; name: string; categoryId?: string };
}

export interface BudgetAccount {
  id: string;
  section: BudgetSection;
  code: string;
  /** The writer's own name; empty shows a built-in account's name in the interface language. */
  name: string;
  /** Payroll taxes and benefits, as a percentage of the lines that do not name their own. */
  fringe: number;
  /** When its lines are paid for; without it, what is usual for the account (`paidWhen`). */
  paid?: BudgetPaid;
  /** The most it should come to, fringes included; without it, no limit. */
  limit?: number;
  lines: BudgetLine[];
}

export interface Budget {
  /** ISO 4217. */
  currency: string;
  /** Percentage of everything else. */
  contingency: number;
  /** The most the grand total should come to; without it, no limit. */
  limit?: number;
  /** The fringes and taxes a line can name. */
  fringes: BudgetFringe[];
  /** The other currencies its lines can be in. */
  currencies: BudgetCurrency[];
  incentives: BudgetIncentive[];
  /** Weeks before the first shoot day's week, and after the last one's, for the cash flow. */
  prepWeeks: number;
  postWeeks: number;
  /** Kept out of the files the writer exports (`withoutPrivateBudget`). */
  leaveOut?: boolean;
  accounts: BudgetAccount[];
}

const BUILT_IN_ACCOUNTS = [
  ['story', 'above', '1100'], ['producers', 'above', '1200'], ['director', 'above', '1300'], ['cast', 'above', '1400'],
  ['staff', 'production', '2000'], ['extras', 'production', '2100'], ['art', 'production', '2200'], ['props', 'production', '2300'],
  ['camera', 'production', '2400'], ['lighting', 'production', '2500'], ['sound', 'production', '2600'], ['wardrobe', 'production', '2700'],
  ['makeup', 'production', '2800'], ['effects', 'production', '2900'], ['vehicles', 'production', '3000'], ['locations', 'production', '3100'],
  ['catering', 'production', '3200'],
  ['editing', 'post', '4000'], ['vfx', 'post', '4100'], ['music', 'post', '4200'], ['postSound', 'post', '4300'],
  ['insurance', 'other', '5000'], ['legal', 'other', '5100'], ['general', 'other', '5200'],
] as const satisfies ReadonlyArray<readonly [string, BudgetSection, string]>;
type BuiltInAccount = (typeof BUILT_IN_ACCOUNTS)[number][0];

/** Accounts paid for at another time than the rest of their part. */
const PAID_WHEN: Partial<Record<string, BudgetPaid>> = { story: 'prep', producers: 'whole', director: 'whole' };
export const paidWhen = (account: BudgetAccount): BudgetPaid =>
  account.paid ?? PAID_WHEN[account.id] ?? ({ above: 'shoot', production: 'shoot', post: 'post', other: 'whole' } as const)[account.section];

/** The account a tag category's items are budgeted in; any other goes to `general`. */
const TAG_ACCOUNTS: Record<string, BuiltInAccount> = {
  extras: 'extras', stunts: 'effects', intimacy: 'staff', vehicles: 'vehicles', props: 'props', 'special-effects': 'effects',
  costumes: 'wardrobe', makeup: 'makeup', animals: 'vehicles', 'animal-handler': 'vehicles', music: 'music', sound: 'sound',
  'set-dressing': 'art', greenery: 'art', 'special-equipment': 'camera', security: 'locations', 'additional-labor': 'staff',
  vfx: 'vfx', 'optical-fx': 'vfx', 'mechanical-fx': 'effects',
};

/** The currencies offered; a budget from elsewhere keeps its own. */
export const BUDGET_CURRENCIES = [
  'USD', 'EUR', 'GBP', 'AED', 'ARS', 'AUD', 'BDT', 'BRL', 'CAD', 'CHF', 'CLP', 'CNY', 'COP', 'CZK', 'DKK', 'EGP', 'HKD', 'HUF', 'IDR',
  'ILS', 'INR', 'IRR', 'JPY', 'KES', 'KRW', 'LKR', 'MXN', 'MYR', 'NGN', 'NOK', 'NPR', 'NZD', 'PHP', 'PKR', 'PLN', 'QAR', 'RON', 'RUB',
  'SAR', 'SEK', 'SGD', 'THB', 'TRY', 'TWD', 'UAH', 'VND', 'ZAR',
];

const newAccount = (id: string, section: BudgetSection, code = ''): BudgetAccount => ({ id, section, code, name: '', fringe: 0, lines: [] });

/** What a script without a budget starts from: the usual accounts, all empty. */
export const startingBudget = (): Budget => ({
  currency: 'USD', contingency: 10, fringes: [], currencies: [], incentives: [], prepWeeks: 4, postWeeks: 8,
  accounts: BUILT_IN_ACCOUNTS.map(([id, section, code]) => newAccount(id, section, code)),
});

export const newBudgetLine = (fields: Partial<BudgetLine> = {}): BudgetLine =>
  ({ id: uuid(), name: '', count: 1, quantity: 1, unit: 'day', rate: 0, ...fields });

export const addAccount = (budget: Budget, section: BudgetSection, id: string = uuid()): Budget =>
  ({ ...budget, accounts: [...budget.accounts, newAccount(id, section)] });

export const newBudgetFringe = (): BudgetFringe => ({ id: uuid(), name: '', percent: 0, cutoff: 0 });

export const newBudgetIncentive = (): BudgetIncentive => ({ id: uuid(), name: '', percent: 0, cap: 0, fringes: false });

const mapLines = (budget: Budget, change: (l: BudgetLine) => BudgetLine): BudgetAccount[] =>
  budget.accounts.map((a) => ({ ...a, lines: a.lines.map(change) }));

/** The budget without that fringe or incentive, on its lines too. */
export const removeCharge = (budget: Budget, kind: 'fringes' | 'incentives', id: string): Budget => ({
  ...budget,
  [kind]: budget[kind].filter((c) => c.id !== id),
  accounts: mapLines(budget, (l) => (l[kind]?.includes(id) ? { ...l, [kind]: l[kind].filter((c) => c !== id) } : l)),
});

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
/** A finite number, or `fallback`. */
const number = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
/** A number of weeks from 0 to 104, or `fallback`. */
const weeks = (v: unknown, fallback: number): number => Math.min(104, Math.max(0, Math.round(number(v, fallback))));
/** A cap or a spending limit; undefined for none, so that 0 is never taken for "spend nothing". */
export const amountOrNone = (v: unknown): number | undefined => (number(v, 0) > 0 ? number(v, 0) : undefined);
const isCurrency = (v: unknown): v is string => /^[A-Z]{3}$/.test(text(v));
const idList = (v: unknown): string[] | undefined =>
  (Array.isArray(v) ? [...new Set(v.filter((id): id is string => typeof id === 'string'))] : undefined);
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined => list.find((x) => x === v);

/** A budget as a file or a collaborator sent it, made safe to use; null when there is none. */
export function normalizeBudget(raw: unknown): Budget | null {
  if (!isRecord(raw) || !Array.isArray(raw.accounts)) return null;
  const ids = new Set<string>();
  const uniqueId = (v: unknown) => {
    const id = text(v) && !ids.has(text(v)) ? text(v) : uuid();
    ids.add(id);
    return id;
  };
  const currency = isCurrency(raw.currency) ? raw.currency : 'USD';
  const currencies = new Map<string, BudgetCurrency>();
  for (const c of Array.isArray(raw.currencies) ? raw.currencies.filter(isRecord) : []) {
    if (isCurrency(c.code) && c.code !== currency && !currencies.has(c.code)) {
      currencies.set(c.code, { ...c, code: c.code, rate: Math.max(0, number(c.rate, 0)) });
    }
  }
  // Fields this version does not know are kept (the spreads), so an older app saving a newer file loses nothing.
  const line = (l: Record<string, unknown>): BudgetLine => {
    const { follows, source, fringes: charged, incentives: qualifies, currency: paidIn, cap: most, note, ...rest } = l;
    const cap = amountOrNone(most);
    const [fringes, incentives] = [idList(charged), idList(qualifies)];
    const foreign = isCurrency(paidIn) && paidIn !== currency ? paidIn : undefined;
    // Listed without a rate, so that the line says it needs one instead of counting as the budget's currency.
    if (foreign && !currencies.has(foreign)) currencies.set(foreign, { code: foreign, rate: 0 });
    const follow = oneOf(BUDGET_FOLLOWS, follows);
    const kind = isRecord(source) ? oneOf(['cast', 'location', 'tag'] as const, source.kind) : undefined;
    return {
      ...rest,
      id: uniqueId(l.id), name: text(l.name), count: Math.max(0, number(l.count, 1)), quantity: Math.max(0, number(l.quantity, 1)),
      unit: oneOf(BUDGET_UNITS, l.unit) ?? 'flat', rate: number(l.rate, 0),
      ...(follow ? { follows: follow } : {}),
      ...(fringes ? { fringes } : {}),
      ...(incentives ? { incentives } : {}),
      ...(foreign ? { currency: foreign } : {}),
      ...(cap ? { cap } : {}),
      ...(text(note).trim() ? { note: text(note) } : {}),
      ...(kind && isRecord(source) ? { source: { ...source, kind, name: text(source.name) } } : {}),
    };
  };
  const account = ({ paid, limit: most, ...a }: Record<string, unknown>): BudgetAccount => {
    const limit = amountOrNone(most);
    const when = oneOf(BUDGET_PAID, paid);
    return {
      ...a,
      id: uniqueId(a.id), section: oneOf(BUDGET_SECTIONS, a.section) ?? 'other', code: text(a.code), name: text(a.name),
      fringe: Math.max(0, number(a.fringe, 0)), ...(when ? { paid: when } : {}), ...(limit ? { limit } : {}),
      lines: Array.isArray(a.lines) ? a.lines.filter(isRecord).map(line) : [],
    };
  };
  const { leaveOut, limit: most, ...rest } = raw;
  const limit = amountOrNone(most);
  // Read before the currencies are listed: a line can add one.
  const accounts = raw.accounts.filter(isRecord).map(account);
  return {
    ...rest,
    ...(leaveOut === true ? { leaveOut } : {}),
    currency,
    contingency: Math.max(0, number(raw.contingency, 0)),
    ...(limit ? { limit } : {}),
    fringes: (Array.isArray(raw.fringes) ? raw.fringes : []).filter(isRecord).map((f) => ({
      ...f, id: uniqueId(f.id), name: text(f.name), percent: Math.max(0, number(f.percent, 0)), cutoff: Math.max(0, number(f.cutoff, 0)),
    })),
    currencies: [...currencies.values()],
    incentives: (Array.isArray(raw.incentives) ? raw.incentives : []).filter(isRecord).map((i) => ({
      ...i, id: uniqueId(i.id), name: text(i.name), percent: Math.max(0, number(i.percent, 0)), cap: Math.max(0, number(i.cap, 0)), fringes: i.fringes === true,
    })),
    prepWeeks: weeks(raw.prepWeeks, 4),
    postWeeks: weeks(raw.postWeeks, 8),
    accounts,
  };
}

export function accountName(account: BudgetAccount): string {
  if (account.name.trim()) return account.name;
  const builtIn = BUILT_IN_ACCOUNTS.find(([id]) => id === account.id);
  return builtIn ? t(`tools:budget.account.${builtIn[0]}`) : t('tools:budget.unnamedAccount');
}

export const sectionName = (section: BudgetSection): string => t(`tools:budget.section.${section}`);

// ── The schedule's day counts ──

/** What one shoot day, or a whole schedule, counts for: 1 for a day of its own, less for one shared with other episodes. */
export interface DayCounts {
  shoot: number;
  /** By character key. */
  work: Map<string, number>;
  workHold: Map<string, number>;
  /** By location, in capitals. */
  location: Map<string, number>;
}

/** One date of the schedule; `date` is empty when it has none yet. */
export interface BudgetDate extends DayCounts { date: string }

/** The whole schedule's counts, and the dates they add up from. */
export interface BudgetDays extends DayCounts { dates: BudgetDate[] }

export const placeKey = (name: string) => name.trim().toUpperCase();

const addTo = (map: Map<string, number>, key: string, n: number) => { if (n > 0) map.set(key, (map.get(key) ?? 0) + n); };

export function sumDates(dates: BudgetDate[]): BudgetDays {
  const total: BudgetDays = { shoot: 0, work: new Map(), workHold: new Map(), location: new Map(), dates };
  for (const date of dates) {
    total.shoot += date.shoot;
    for (const kind of ['work', 'workHold', 'location'] as const) date[kind].forEach((n, key) => addTo(total[kind], key, n));
  }
  return total;
}

/**
 * The days of a schedule a budget can follow. Units shooting on one date are
 * one day, and a day with no scenes on it is still a shoot day.
 *
 * `share` says how much of these scenes, all shot on one date, the budget pays
 * for (utils/seriesBudget); without it, all of them. A cast member's hold days
 * are shared as their work days are.
 */
export function budgetDays(days: readonly ScheduledDay[], share: (scenes: ScheduleScene[]) => number = () => 1): BudgetDays {
  const castOf = (s: ScheduleScene) => s.cast.map(characterKey);
  const groups = calendarDays(days);
  const onDate = groups.map((group) => group.flatMap((d) => d.scenes));
  const dates = onDate.map((scenes, i): BudgetDate => {
    const work = new Map<string, number>();
    const location = new Map<string, number>();
    for (const name of new Set(scenes.flatMap(castOf))) addTo(work, name, share(scenes.filter((s) => castOf(s).includes(name))));
    for (const place of new Set(scenes.map((s) => placeKey(s.location)))) {
      if (place) addTo(location, place, share(scenes.filter((s) => placeKey(s.location) === place)));
    }
    return { date: groups[i].find((d) => d.day.date)?.day.date ?? '', shoot: share(scenes), work, workHold: new Map(work), location };
  });
  for (const p of dayOutOfDays(onDate.map((scenes) => new Set(scenes.flatMap(castOf))))) {
    const worked = dates.reduce((n, d) => n + (d.work.get(p.name) ?? 0), 0);
    p.codes.forEach((code, i) => { if (code === DOOD_CODES.hold) addTo(dates[i].workHold, p.name, worked / p.work); });
  }
  return sumDates(dates);
}

/** What this line's quantity can follow: a character's days only for a cast line, a location's only for a location. */
export function followChoices(line: BudgetLine): BudgetFollows[] {
  if (line.source?.kind === 'cast') return ['shoot', 'work', 'workHold'];
  if (line.source?.kind === 'location') return ['shoot', 'location'];
  return ['shoot'];
}

export function lineQuantity(line: BudgetLine, days: BudgetDays): number {
  const name = line.source?.name ?? '';
  switch (line.follows) {
    case 'shoot': return days.shoot;
    case 'work': return days.work.get(characterKey(name)) ?? 0;
    case 'workHold': return days.workHold.get(characterKey(name)) ?? 0;
    case 'location': return days.location.get(placeKey(name)) ?? 0;
    default: return line.quantity;
  }
}

// ── Totals ──

/** Digits after the point a currency is counted in: 2 for USD, 0 for JPY. */
export function currencyDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** What one unit of the line's currency is worth in the budget's; 0 while its rate is missing. */
export const lineExchange = (budget: Budget, line: BudgetLine): number =>
  (line.currency ? budget.currencies.find((c) => c.code === line.currency)?.rate ?? 0 : 1);

/** The currencies the budget's lines are in, besides its own. */
export const currenciesUsed = (budget: Budget): BudgetCurrency[] => {
  const used = new Set(budget.accounts.flatMap((a) => a.lines.map((l) => l.currency)));
  return budget.currencies.filter((c) => used.has(c.code));
};

/**
 * The same budget in another of its currencies, or null when that one has no
 * exchange rate. Every line keeps the rate it was typed in, so only the totals,
 * the cutoffs, the caps and the limits are converted.
 */
export function convertBudget(budget: Budget, to: string): Budget | null {
  const exchange = budget.currencies.find((c) => c.code === to)?.rate ?? 0;
  if (!(exchange > 0)) return null;
  const from = budget.currency;
  // Ten digits are enough for any amount, and bring 1 / (1 / 1.08) back to 1.08.
  const digits = (n: number) => Number(n.toPrecision(10));
  const round = moneyRounder(to);
  // A limit must not be rounded to 0, which means there is none.
  const limit = (n: number) => round(n / exchange) || digits(n / exchange);
  const converted = <K extends 'cap' | 'limit'>(key: K, n: number | undefined) => (n ? { [key]: limit(n) } : {});
  return {
    ...budget,
    ...converted('limit', budget.limit),
    currency: to,
    currencies: [
      { code: from, rate: digits(1 / exchange) },
      ...budget.currencies.filter((c) => c.code !== to).map((c) => ({ ...c, rate: digits(c.rate / exchange) })),
    ],
    fringes: budget.fringes.map((f) => ({ ...f, cutoff: limit(f.cutoff) })),
    incentives: budget.incentives.map((i) => ({ ...i, cap: limit(i.cap) })),
    accounts: mapLines(budget, ({ currency, ...rest }) => {
      const l = { ...rest, ...converted('cap', rest.cap) };
      // A line still without a rate will be typed in the new currency.
      const own = currency ?? (l.rate === 0 ? to : from);
      return own === to ? l : { ...l, currency: own };
    }).map((a) => ({ ...a, ...converted('limit', a.limit) })),
  };
}

/** The budget's own amounts read as another currency, not converted. The exchange rates were for the old one, so they go back to 0. */
export const relabelBudget = (budget: Budget, to: string): Budget => ({
  ...budget,
  currency: to,
  currencies: budget.currencies.filter((c) => c.code !== to).map((c) => ({ ...c, rate: 0 })),
  accounts: mapLines(budget, ({ currency, ...l }) => (currency && currency !== to ? { ...l, currency } : l)),
});

/** One fringe's charge on an account: the account's own percentage, or one from the budget's list. */
export interface FringeCharge { id: string; label: string; amount: number }
export interface AccountTotal {
  account: BudgetAccount;
  /** What each line counts for, and what it would without its cap. */
  lines: number[];
  uncapped: number[];
  /** Each line's share of the fringes, not rounded. */
  lineFringes: number[];
  charges: FringeCharge[];
  amount: number;
  fringes: number;
  total: number;
}
export interface SectionTotal { section: BudgetSection; accounts: AccountTotal[]; amount: number; fringes: number; total: number }
/** What an incentive is estimated to pay, on the spending that qualifies. */
export interface IncentiveTotal { incentive: BudgetIncentive; qualifying: number; amount: number }
export interface BudgetTotals {
  sections: SectionTotal[];
  subtotal: number;
  contingency: number;
  total: number;
  incentives: IncentiveTotal[];
  /** All the incentives together, and the total without them. */
  credit: number;
  net: number;
}

/** Rounds to the currency's smallest unit. */
export function moneyRounder(currency: string): (n: number) => number {
  const scale = 10 ** currencyDigits(currency);
  // The nudge undoes binary error: 1.005 * 100 is 100.49999999999999.
  return (n) => (Math.sign(n) * Math.round(Math.abs(n) * scale * (1 + Number.EPSILON))) / scale || 0;
}

export const lineFringeIds = (line: BudgetLine): string[] => line.fringes ?? [ACCOUNT_FRINGE];

/** A fringe or an incentive with its percentage. */
export const chargeLabel = (charge: BudgetFringe | BudgetIncentive): string => t('tools:budget.namedPercent', {
  name: charge.name.trim() || t('tools:budget.unnamedFringe'), percent: formatNumber(charge.percent, { maximumFractionDigits: 4 }),
});

/** Every figure is rounded to the currency before it is added, so a printed column adds up to its printed total. */
export function budgetTotals(budget: Budget, days: BudgetDays): BudgetTotals {
  const round = moneyRounder(budget.currency);
  const sum = (list: number[]) => round(list.reduce((a, b) => a + b, 0));
  const sections = BUDGET_SECTIONS.map((section): SectionTotal => {
    const accounts = budget.accounts.filter((a) => a.section === section).map((account): AccountTotal => {
      const uncapped = account.lines.map((l) => round(l.count * lineQuantity(l, days) * l.rate * lineExchange(budget, l)));
      const lines = account.lines.map((l, i) => (l.cap ? Math.min(uncapped[i], round(l.cap)) : uncapped[i]));
      const amount = sum(lines);
      const lineFringes = lines.map(() => 0);
      const charges: FringeCharge[] = [];
      const charge = (id: string, label: string, percent: number, cutoff: number) => {
        let due = 0;
        account.lines.forEach((l, i) => {
          if (!lineFringeIds(l).includes(id)) return;
          const base = cutoff > 0 ? Math.min(lines[i], l.count * cutoff) : lines[i];
          lineFringes[i] += (base * percent) / 100;
          due += base;
        });
        const amountDue = round((round(due) * percent) / 100);
        if (amountDue !== 0) charges.push({ id, label, amount: amountDue });
      };
      charge(ACCOUNT_FRINGE, t('tools:budget.fringesAt', { percent: formatNumber(account.fringe) }), account.fringe, 0);
      for (const f of budget.fringes) charge(f.id, chargeLabel(f), f.percent, f.cutoff);
      const fringes = sum(charges.map((c) => c.amount));
      return { account, lines, uncapped, lineFringes, charges, amount, fringes, total: sum([amount, fringes]) };
    });
    return {
      section, accounts, amount: sum(accounts.map((a) => a.amount)),
      fringes: sum(accounts.map((a) => a.fringes)), total: sum(accounts.map((a) => a.total)),
    };
  });
  const subtotal = sum(sections.map((s) => s.total));
  const contingency = round((subtotal * budget.contingency) / 100);
  const total = sum([subtotal, contingency]);
  const accounts = sections.flatMap((s) => s.accounts);
  const incentives = budget.incentives.map((incentive): IncentiveTotal => {
    const qualifying = sum(accounts.flatMap(({ account, lines, lineFringes }) => account.lines.map((l, i) =>
      (l.incentives?.includes(incentive.id) ? lines[i] + (incentive.fringes ? lineFringes[i] : 0) : 0))));
    const due = Math.max(0, (qualifying * incentive.percent) / 100);
    return { incentive, qualifying, amount: round(incentive.cap > 0 ? Math.min(due, incentive.cap) : due) };
  });
  const credit = sum(incentives.map((i) => i.amount));
  return { sections, subtotal, contingency, total, incentives, credit, net: sum([total, -credit]) };
}

/** What stands in for any amount while they are hidden on screen: the same for all, so its length says nothing. */
export const HIDDEN_AMOUNT = '•••••';

export const formatMoney = (value: number, currency: string): string => formatNumber(value, { style: 'currency', currency });

// ── Lines from the script ──

export interface BudgetScript {
  /** Characters in cast-number order. */
  cast: readonly string[];
  locations: readonly string[];
  tags: ReadonlyArray<{ categoryId: string; name: string }>;
}

export type BudgetSourceKind = 'cast' | 'location' | 'tag';

const sourceKey = (s: NonNullable<BudgetLine['source']>) =>
  [s.kind, s.categoryId ?? '', s.kind === 'cast' ? characterKey(s.name) : placeKey(s.name)].join('\u0000');

/** The script's characters, locations or tagged items the budget has no line for yet, each as a line with no rate. */
export function linesToAdd(budget: Budget, script: BudgetScript, kind: BudgetSourceKind): Array<{ accountId: BuiltInAccount; line: BudgetLine }> {
  const seen = new Set(budget.accounts.flatMap((a) => a.lines).flatMap((l) => (l.source ? [sourceKey(l.source)] : [])));
  const out: Array<{ accountId: BuiltInAccount; line: BudgetLine }> = [];
  const add = (accountId: BuiltInAccount, source: NonNullable<BudgetLine['source']>, fields: Partial<BudgetLine>) => {
    const key = sourceKey(source);
    if (!source.name.trim() || seen.has(key)) return;
    seen.add(key);
    out.push({ accountId, line: newBudgetLine({ name: source.name.trim(), source, ...fields }) });
  };
  if (kind === 'cast') for (const name of script.cast) add('cast', { kind, name }, { follows: 'work' });
  if (kind === 'location') for (const name of script.locations) add('locations', { kind, name }, { follows: 'location' });
  if (kind === 'tag') {
    for (const { categoryId, name } of script.tags) {
      // People tagged as Cast are characters, and come in with the cast.
      if (categoryId !== 'cast') add(TAG_ACCOUNTS[categoryId] ?? 'general', { kind, name, categoryId }, { unit: 'flat' });
    }
  }
  return out;
}

/** The budget with those lines added, bringing back a built-in account that was removed when one belongs in it. */
export function addScriptLines(budget: Budget, script: BudgetScript, kind: BudgetSourceKind): Budget {
  let accounts = budget.accounts;
  for (const { accountId, line } of linesToAdd(budget, script, kind)) {
    if (!accounts.some((a) => a.id === accountId)) {
      const [id, section, code] = BUILT_IN_ACCOUNTS.find(([known]) => known === accountId)!;
      accounts = [...accounts, newAccount(id, section, code)];
    }
    accounts = accounts.map((a) => (a.id === accountId ? { ...a, lines: [...a.lines, line] } : a));
  }
  return accounts === budget.accounts ? budget : { ...budget, accounts };
}

/**
 * Another episode's budget as this one's starting point: its accounts, lines
 * and rates, without the lines for characters, locations and tagged items this
 * script does not have.
 */
export function budgetForScript(from: Budget, script: BudgetScript): Budget {
  const has = new Set([
    ...script.cast.map((name) => sourceKey({ kind: 'cast', name })),
    ...script.locations.map((name) => sourceKey({ kind: 'location', name })),
    ...script.tags.map(({ categoryId, name }) => sourceKey({ kind: 'tag', name, categoryId })),
  ]);
  return { ...from, accounts: from.accounts.map((a) => ({ ...a, lines: a.lines.filter((l) => !l.source || has.has(sourceKey(l.source))) })) };
}

/** Has the writer asked for this saved script's budget to stay out of exported files? */
export const keepsBudgetPrivate = (content: Record<string, unknown> | null | undefined): boolean =>
  isRecord(content?._budget) && content._budget.leaveOut === true;

/** Saved script content as it goes into an exported file: without the budget when the writer leaves it out. */
export function withoutPrivateBudget<T extends Record<string, unknown>>(content: T, isPrivate = keepsBudgetPrivate(content)): T {
  if (!isPrivate || !('_budget' in content)) return content;
  const out = { ...content };
  delete out._budget;
  return out;
}

const followsPerson = (l: BudgetLine) => l.follows === 'work' || l.follows === 'workHold';

/**
 * The budget after a character is renamed: their line keeps following their
 * days, and its name too unless the writer changed it.
 *
 * Renamed to someone who already has a line on the schedule, the two are now
 * one person whose days must be paid once. The line that has a rate stays on
 * the schedule, the other person's when both do; the other becomes a typed
 * quantity of 0, so its rate is still there to read.
 */
export function renameInBudget(budget: Budget | null, from: string, to: string): Budget | null {
  const key = characterKey(from);
  const isFor = (l: BudgetLine, who: string) => l.source?.kind === 'cast' && characterKey(l.source.name) === who;
  const isTheirs = (l: BudgetLine) => isFor(l, key);
  if (!budget?.accounts.some((a) => a.lines.some(isTheirs))) return budget;
  const lines = budget.accounts.flatMap((a) => a.lines).filter(followsPerson);
  const already = characterKey(to) === key ? [] : lines.filter((l) => isFor(l, characterKey(to)));
  const same = [...already, ...lines.filter(isTheirs)];
  const kept = same.find((l) => l.rate !== 0) ?? same[0];
  const offSchedule = new Set(already.length > 0 ? same.filter((l) => l !== kept) : []);
  const settle = (l: BudgetLine, was: BudgetLine): BudgetLine => {
    if (!offSchedule.has(was)) return l;
    const typed = { ...l, quantity: 0 };
    delete typed.follows;
    return typed;
  };
  return {
    ...budget,
    accounts: budget.accounts.map((a) => ({
      ...a,
      lines: a.lines.map((l) => settle(isTheirs(l)
        ? { ...l, name: placeKey(l.name) === key ? to : l.name, source: { ...l.source!, name: to } } : l, l)),
    })),
  };
}

// ── Tables ──

/** A count to read: a share of a day has no end of digits. */
const shown = (n: number) => Math.round(n * 1000) / 1000;

export const exchangeText = (budget: Budget, { code, rate }: BudgetCurrency): string => (rate > 0
  ? t('tools:budget.exchange', { code, rate: formatNumber(rate, { maximumSignificantDigits: 10 }), currency: budget.currency })
  : t('tools:budget.noExchange', { code }));

export function budgetTable(budget: Budget, days: BudgetDays, title: string, columns: string[]): Omit<ReportTable, 'rows'> {
  const digits = currencyDigits(budget.currency);
  return {
    title,
    summary: [
      t('tools:budget.amountsIn', { currency: budget.currency }),
      t('messages:reports.count.shootDay', { count: shown(days.shoot) }),
      ...currenciesUsed(budget).map((c) => exchangeText(budget, c)),
    ].join(' · '),
    columns,
    numberFormat: { minimumFractionDigits: digits, maximumFractionDigits: digits },
    money: [],
  };
}

export const sectionTotalName = (section: BudgetSection) => t('tools:budget.sectionTotal', { section: sectionName(section) });

/** The amounts the closing rows name in words, which are hidden on screen with the figures. */
const amountsInText = (budget: Budget, totals: BudgetTotals): string[] => totals.incentives.map((i) => formatMoney(i.qualifying, budget.currency));

/** The closing rows, `width` cells wide with the figure last. */
function closingRows(budget: Budget, totals: BudgetTotals, width: number): ReportTable['rows'] {
  const row = (name: string, value: number) => ['', name, ...Array<string>(width - 3).fill(''), value];
  return [
    row(t('tools:budget.subtotal'), totals.subtotal),
    row(t('tools:budget.contingencyAt', { percent: formatNumber(budget.contingency) }), totals.contingency),
    row(t('tools:budget.grandTotal'), totals.total),
    ...(totals.credit === 0 ? [] : [
      ...totals.incentives.filter((i) => i.amount !== 0).map(({ incentive, qualifying, amount }) => row(t('tools:budget.incentiveOn', {
        incentive: chargeLabel(incentive), amount: formatMoney(qualifying, budget.currency),
      }), -amount)),
      row(t('tools:budget.netCost'), totals.net),
    ]),
  ];
}

/** The one-page summary: a row per account, a total per part, contingency and the grand total. */
export function topSheet(budget: Budget, days: BudgetDays): ReportTable {
  const totals = budgetTotals(budget, days);
  const rows: ReportTable['rows'] = [];
  for (const s of totals.sections) {
    if (s.accounts.length === 0) continue;
    for (const a of s.accounts) rows.push([a.account.code, accountName(a.account), a.amount, a.fringes, a.total]);
    rows.push(['', sectionTotalName(s.section), s.amount, s.fringes, s.total]);
  }
  return {
    ...budgetTable(budget, days, t('tools:budget.title'), [
      t('tools:budget.code'), t('tools:budget.accountColumn'), t('tools:budget.amount'), t('tools:budget.fringes'), t('tools:budget.total'),
    ]),
    rows: [...rows, ...closingRows(budget, totals, 5)],
    money: amountsInText(budget, totals),
    portrait: true,
  };
}

/** Do any of its lines have a note? */
export const hasNotes = (accounts: readonly BudgetAccount[]): boolean => accounts.some((a) => a.lines.some((l) => l.note?.trim()));

/** Every line behind the top sheet, account by account, closing on the same totals; the lines' notes only when asked for. */
export function budgetDetail(budget: Budget, days: BudgetDays, withNotes = false): ReportTable {
  const totals = budgetTotals(budget, days);
  // Counts are text: the table's number format is the currency's.
  const plain = (n: number) => String(shown(n));
  const manyCurrencies = currenciesUsed(budget).length > 0;
  const { incentives } = budget;
  // A capped line is not how many × quantity × rate, so the cap is shown beside it.
  const hasCaps = budget.accounts.some((a) => a.lines.some((l) => l.cap));
  const notes = withNotes && hasNotes(budget.accounts);
  const columns = [
    t('tools:budget.code'), t('tools:budget.accountColumn'), t('tools:budget.line'), t('tools:budget.count'),
    t('tools:budget.quantity'), t('tools:budget.unitColumn'), t('tools:budget.rate'),
    ...(manyCurrencies ? [t('tools:budget.currency')] : []),
    ...(hasCaps ? [t('tools:budget.lineCap')] : []),
    ...(incentives.length > 0 ? [t('tools:budget.qualifiesFor')] : []),
    ...(notes ? [t('tools:budget.notes')] : []),
    t('tools:budget.total'),
  ];
  /** A row that is not a line: its names first and its figure last. */
  const row = (names: string[], value: number) => [...names, ...Array<string>(columns.length - names.length - 1).fill(''), value];
  const rows: ReportTable['rows'] = [];
  for (const s of totals.sections) {
    if (s.accounts.length === 0) continue;
    for (const { account, lines, charges, total } of s.accounts) {
      if (lines.length === 0) continue;
      const name = accountName(account);
      account.lines.forEach((l, i) => rows.push([
        account.code, name, l.name, plain(l.count), plain(lineQuantity(l, days)), t(`tools:budget.unit.${l.follows ? 'day' : l.unit}`), l.rate,
        ...(manyCurrencies ? [l.currency ?? budget.currency] : []),
        ...(hasCaps ? [l.cap ?? ''] : []),
        ...(incentives.length > 0 ? [incentives.filter((x) => l.incentives?.includes(x.id)).map(chargeLabel).join(', ')] : []),
        ...(notes ? [l.note?.trim() ?? ''] : []),
        lines[i],
      ]));
      for (const c of charges) rows.push(row([account.code, name, c.label], c.amount));
      rows.push(row([account.code, t('tools:budget.sectionTotal', { section: name })], total));
    }
    rows.push(row(['', sectionTotalName(s.section)], s.total));
  }
  return {
    ...budgetTable(budget, days, t('tools:budget.detailTitle'), columns),
    ...(notes ? { textColumn: columns.length - 2 } : {}),
    rows: [...rows, ...closingRows(budget, totals, columns.length)],
    money: amountsInText(budget, totals),
  };
}
