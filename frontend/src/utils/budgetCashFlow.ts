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
  type Budget, type BudgetDays, type BudgetLine, type BudgetPaid,
} from './budget';
import { DOOD_CODES, dayOutOfDays } from './dayOutOfDays';
import { characterKey } from './nodeText';
import type { ScheduledDay } from './shootingSchedule';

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
function placeDays(dates: readonly string[]): { at: number[]; dated: boolean; guessed: boolean } {
  const at = dates.map(dayNumber);
  const guessed = at.some(Number.isNaN);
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
  return { at, dated, guessed };
}

/** The shoot days (by place in the schedule) a line's cost falls on, or null when it does not follow the schedule. */
function daysOfLine(line: BudgetLine, days: readonly ScheduledDay[], codes: ReadonlyMap<string, string[]>): number[] | null {
  const where = (on: (i: number) => boolean) => days.flatMap((_, i) => (on(i) ? [i] : []));
  const name = line.source?.name ?? '';
  const person = codes.get(characterKey(name));
  switch (line.follows) {
    case 'shoot': return where(() => true);
    case 'work': return where((i) => !!person?.[i] && person[i] !== DOOD_CODES.hold);
    case 'workHold': return where((i) => !!person?.[i]);
    case 'location': return where((i) => days[i].scenes.some((s) => placeKey(s.location) === placeKey(name)));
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
export function budgetCashFlow(budget: Budget, days: BudgetDays, schedule: readonly ScheduledDay[]): CashFlow | 'noDays' | 'tooLong' {
  if (schedule.length === 0) return 'noDays';
  const { at, dated, guessed } = placeDays(schedule.map((d) => d.day.date));
  const shootWeeks = at.map(weekOf);
  const firstShoot = shootWeeks.reduce((a, b) => Math.min(a, b));
  const lastShoot = shootWeeks.reduce((a, b) => Math.max(a, b));
  if (lastShoot - firstShoot >= MAX_WEEKS) return 'tooLong';
  const first = firstShoot - budget.prepWeeks;
  const count = lastShoot + budget.postWeeks - first + 1;
  const weeks = Array.from({ length: count }, (_, i): CashFlowWeek => ({ number: i + 1, monday: dated ? mondayOf(first + i) : '' }));

  /** An even share for each entry, in the week it names. */
  const share = (inWeeks: number[]): number[] => {
    const out = Array<number>(count).fill(0);
    for (const week of inWeeks) out[week - first] += 1 / inWeeks.length;
    return out;
  };
  const range = (from: number, length: number) => Array.from({ length }, (_, i) => from + i);
  const spread: Record<BudgetPaid, number[]> = {
    // Without weeks of prep or post, their costs fall in the shoot's first or last week.
    prep: share(budget.prepWeeks > 0 ? range(first, budget.prepWeeks) : [firstShoot]),
    shoot: share(shootWeeks),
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

  const codes = new Map(dayOutOfDays(schedule.map((d) => new Set(d.scenes.flatMap((s) => s.cast.map(characterKey))))).map((p) => [p.name, p.codes]));
  const totals = budgetTotals(budget, days);
  const sections = totals.sections.map((s) => {
    // By its lines: a cost and its refund cancel out in the total, but can fall in different weeks.
    const accounts = s.accounts.filter((a) => a.lines.some((cost) => cost !== 0)).map(({ account, lines, lineFringes, total }) => {
      const parts = Array<number>(count).fill(0);
      account.lines.forEach((line, i) => {
        const cost = lines[i] + lineFringes[i];
        if (cost === 0) return;
        const on = daysOfLine(line, schedule, codes);
        const shares = on?.length ? share(on.map((day) => shootWeeks[day])) : spread[paidWhen(account)];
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
export function cashFlowTable(budget: Budget, days: BudgetDays, schedule: readonly ScheduledDay[]): ReportTable {
  const flow = budgetCashFlow(budget, days, schedule);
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
