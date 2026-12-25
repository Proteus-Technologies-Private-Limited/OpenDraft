/**
 * The budget by week: what each account spends in every week of prep, the
 * shoot and post.
 *
 * A line that follows the Shooting Schedule is spent on its days. Any other
 * line is spread evenly over the time its account is paid for (`paidWhen`):
 * the prep weeks, the shoot days, the post weeks or all of them. Weeks run
 * Monday to Sunday. Pure: no store, no document.
 */
import { t } from '../i18n';
import type { ReportTable } from '../plugins/registry';
import {
  accountName, budgetTable, budgetTotals, moneyRounder, paidWhen, placeKey, sectionTotalName,
  type Budget, type BudgetDate, type BudgetDays, type BudgetLine, type BudgetPaid,
} from './budget';
import { characterKey } from './nodeText';

const DAY_MS = 86_400_000;
/** Longer than this, a date in the schedule is a typing mistake. */
const MAX_WEEKS = 156;

/** Days since 1970, or NaN for a date that is empty or does not exist. */
function dayNumber(date: string): number {
  const time = Date.parse(`${date}T00:00:00Z`);
  // An engine may read 31 February as 3 March.
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(date) ? time / DAY_MS : NaN;
}
// 1 January 1970 was a Thursday, the fourth day of a week that starts on Monday.
const weekOf = (day: number) => Math.floor((day + 3) / 7);
const isWeekend = (day: number) => (((day + 3) % 7) + 7) % 7 > 4;
const mondayOf = (week: number) => new Date((week * 7 - 3) * DAY_MS).toISOString().slice(0, 10);

/**
 * Every shoot day as a day number. One without a date is taken as the next
 * weekday after the day before it, or, ahead of the first date, the weekday
 * before the day after it. With no dates at all the shoot starts on a Monday
 * and only the week numbers mean anything (`dated` is false).
 */
function placeDays(days: readonly number[]): { at: number[]; dated: boolean } {
  const at = [...days];
  let first = at.findIndex((day) => !Number.isNaN(day));
  const dated = first >= 0;
  if (!dated) { first = 0; at[0] = 4; }
  const step = (from: number, by: 1 | -1) => {
    let day = from + by;
    while (isWeekend(day)) day += by;
    return day;
  };
  for (let i = first + 1; i < at.length; i++) if (Number.isNaN(at[i])) at[i] = step(at[i - 1], 1);
  for (let i = first - 1; i >= 0; i--) at[i] = step(at[i + 1], -1);
  return { at, dated };
}

/** How much of the line falls on each date, or null when it does not follow the schedule. */
function datesOfLine(line: BudgetLine, dates: readonly BudgetDate[]): number[] | null {
  const name = line.source?.name ?? '';
  switch (line.follows) {
    case 'shoot': return dates.map((d) => d.shoot);
    case 'work': return dates.map((d) => d.work.get(characterKey(name)) ?? 0);
    case 'workHold': return dates.map((d) => d.workHold.get(characterKey(name)) ?? 0);
    case 'location': return dates.map((d) => d.location.get(placeKey(name)) ?? 0);
    default: return null;
  }
}

export interface CashFlowWeek { number: number; /** The week's Monday, YYYY-MM-DD; empty when the schedule has no dates. */ monday: string }
export interface CashFlow {
  weeks: CashFlowWeek[];
  /** Some shoot days have no date and were placed by weekday. */
  guessed: boolean;
  sections: Array<{ name: string; total: number; byWeek: number[]; accounts: Array<{ code: string; name: string; total: number; byWeek: number[] }> }>;
  contingency: { total: number; byWeek: number[] };
  total: number;
  byWeek: number[];
  /** Spent by the end of each week. */
  toDate: number[];
}

/** The cash flow, or why there is none: no shoot days, or dates too far apart to be right. */
export function budgetCashFlow(budget: Budget, days: BudgetDays): CashFlow | 'noDays' | 'tooLong' {
  // Dates that are wholly another episode's help to place the others, and cost this budget nothing.
  const mine = <T,>(list: readonly T[]) => list.filter((_, i) => days.dates[i].shoot > 0);
  const dates = mine(days.dates);
  if (dates.length === 0) return 'noDays';
  const numbers = days.dates.map((d) => dayNumber(d.date));
  const { at, dated } = placeDays(numbers);
  const guessed = mine(numbers).some(Number.isNaN);
  const shootWeeks = mine(at).map(weekOf);
  const firstShoot = shootWeeks.reduce((a, b) => Math.min(a, b));
  const lastShoot = shootWeeks.reduce((a, b) => Math.max(a, b));
  if (lastShoot - firstShoot >= MAX_WEEKS) return 'tooLong';
  const first = firstShoot - budget.prepWeeks;
  const count = lastShoot + budget.postWeeks - first + 1;
  const weeks = Array.from({ length: count }, (_, i): CashFlowWeek => ({ number: i + 1, monday: dated ? mondayOf(first + i) : '' }));

  /** A share for each entry, in the week it names: as large as its weight, or all the same. */
  const share = (inWeeks: number[], weights = inWeeks.map(() => 1)): number[] => {
    const out = Array<number>(count).fill(0);
    const whole = weights.reduce((a, b) => a + b, 0);
    inWeeks.forEach((week, i) => { out[week - first] += weights[i] / whole; });
    return out;
  };
  const range = (from: number, length: number) => Array.from({ length }, (_, i) => from + i);
  const spread: Record<BudgetPaid, number[]> = {
    // Without weeks of prep or post, their costs fall in the shoot's first or last week.
    prep: share(budget.prepWeeks > 0 ? range(first, budget.prepWeeks) : [firstShoot]),
    shoot: share(shootWeeks, dates.map((d) => d.shoot)),
    post: share(budget.postWeeks > 0 ? range(lastShoot + 1, budget.postWeeks) : [lastShoot]),
    whole: share(range(first, count)),
  };

  const round = moneyRounder(budget.currency);
  const add = (rows: number[][]): number[] => weeks.map((_, i) => round(rows.reduce((n, row) => n + row[i], 0)));
  /** `total` split like `parts`, each week rounded so that they add up to it. */
  const split = (parts: number[], total: number): number[] => {
    const last = parts.reduce((at, part, i) => (part !== 0 ? i : at), 0);
    let exact = 0;
    let given = 0;
    return parts.map((part, i) => {
      exact += part;
      const upTo = i >= last ? total : round(exact);
      const week = round(upTo - given);
      given = upTo;
      return week;
    });
  };

  const totals = budgetTotals(budget, days);
  const sections = totals.sections.map((s) => {
    // By its lines: a cost and its refund cancel out in the total, but can fall in different weeks.
    const accounts = s.accounts.filter((a) => a.lines.some((cost) => cost !== 0)).map(({ account, lines, lineFringes, total }) => {
      const parts = Array<number>(count).fill(0);
      account.lines.forEach((line, i) => {
        const cost = lines[i] + lineFringes[i];
        if (cost === 0) return;
        const on = datesOfLine(line, dates);
        const shares = on?.some((n) => n > 0) ? share(shootWeeks, on) : spread[paidWhen(account)];
        shares.forEach((part, week) => { parts[week] += part * cost; });
      });
      return { code: account.code, name: accountName(account), total, byWeek: split(parts, total) };
    });
    return { name: sectionTotalName(s.section), total: s.total, byWeek: add(accounts.map((a) => a.byWeek)), accounts };
  });
  const spent = add(sections.map((s) => s.byWeek));
  const contingency = { total: totals.contingency, byWeek: split(spent.map((n) => (n * budget.contingency) / 100), totals.contingency) };
  const byWeek = add([spent, contingency.byWeek]);
  let running = 0;
  const toDate = byWeek.map((n) => (running = round(running + n)));
  return { weeks, guessed, sections, contingency, total: totals.total, byWeek, toDate };
}

/** The cash flow as a table: a row per account with money going in or out, a column per week, and what is spent to date. */
export function cashFlowTable(budget: Budget, days: BudgetDays): ReportTable {
  const flow = budgetCashFlow(budget, days);
  const names = [t('tools:budget.code'), t('tools:budget.accountColumn'), t('tools:budget.total')];
  const title = t('tools:budget.cashFlowTitle');
  if (typeof flow === 'string') {
    return { ...budgetTable(budget, days, title, names), summary: t(`tools:budget.${flow === 'noDays' ? 'cashFlowNoDays' : 'cashFlowTooLong'}`), rows: [] };
  }
  const table = budgetTable(budget, days, title, [
    ...names, ...flow.weeks.map((w) => [t('tools:budget.weekN', { number: w.number }), w.monday].filter(Boolean).join(' · ')),
  ]);
  return {
    ...table,
    summary: [table.summary, ...(flow.guessed ? [t('tools:budget.undatedDays')] : [])].join(' · '),
    rows: [
      ...flow.sections.filter((s) => s.accounts.length > 0).flatMap((s) => [
        ...s.accounts.map((a) => [a.code, a.name, a.total, ...a.byWeek]),
        ['', s.name, s.total, ...s.byWeek],
      ]),
      ['', t('tools:budget.contingency'), flow.contingency.total, ...flow.contingency.byWeek],
      ['', t('tools:budget.weekTotal'), flow.total, ...flow.byWeek],
      ['', t('tools:budget.toDate'), '', ...flow.toDate],
    ],
    repeatColumns: 3,
  };
}
