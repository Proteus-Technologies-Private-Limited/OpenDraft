/**
 * Two budgets side by side, account by account, with the difference: this
 * script's budget against the one in a checkpoint, another script or a file.
 * Pure: no store, no document but the saved content it is given.
 */
import { t } from '../i18n';
import type { ReportTable } from '../plugins/registry';
import {
  accountName, budgetTable, budgetTotals, convertBudget, exchangeText, sectionTotalName,
  type AccountTotal, type Budget, type BudgetDays,
} from './budget';
import { ownEpisodeDays, readSeriesScript, type SeriesScript } from './seriesBudget';

/** A budget to compare with, and the days the schedules give it. */
export interface OtherBudget { name: string; budget: Budget; days: BudgetDays }

/**
 * The budget in a saved script, or null when it has none. For a script of a
 * project, `series` names it and gives the project's others, whose schedules
 * can have its scenes.
 */
export function savedBudget(
  content: Record<string, unknown> | null, name: string, series: { scriptId: string; others: readonly SeriesScript[] } = { scriptId: '', others: [] },
): OtherBudget | null {
  const script = readSeriesScript(series.scriptId, name, content);
  return script.budget && { name, budget: script.budget, days: ownEpisodeDays(script, series.others) };
}

const accountKey = ({ account }: AccountTotal) => `${account.code.trim()}\u0000${accountName(account).trim().toLowerCase()}`;

/** The other budget in this one's currency, at this one's exchange rate; null when it has none. */
function inCurrencyOf(budget: Budget, other: Budget): Budget | null {
  if (other.currency === budget.currency) return other;
  const exchange = budget.currencies.find((c) => c.code === other.currency)?.rate ?? 0;
  if (!(exchange > 0)) return null;
  return convertBudget({
    ...other, currencies: [{ code: budget.currency, rate: 1 / exchange }, ...other.currencies.filter((c) => c.code !== budget.currency)],
  }, budget.currency);
}

/** Each account of either budget with its total in both, and this budget's total less the other's. */
export function compareBudgets(budget: Budget, days: BudgetDays, other: OtherBudget): ReportTable {
  const table = budgetTable(budget, days, t('tools:budget.compareTitle'), [
    t('tools:budget.code'), t('tools:budget.accountColumn'), t('tools:budget.thisBudget'), t('tools:budget.otherBudget'), t('tools:budget.difference'),
  ]);
  const otherBudget = inCurrencyOf(budget, other.budget);
  if (!otherBudget) {
    return { ...table, summary: t('tools:budget.otherCurrency', { other: other.budget.currency, currency: budget.currency }), rows: [] };
  }
  const mine = budgetTotals(budget, days);
  const theirs = budgetTotals(otherBudget, other.days);
  // Whole cents again: 0.3 - 0.1 is 0.19999999999999998.
  const less = (a: number, b: number) => Number((a - b).toFixed(4));
  const row = (code: string, name: string, a: number, b: number) => [code, name, a, b, less(a, b)];

  const rows: ReportTable['rows'] = [];
  mine.sections.forEach((section, i) => {
    // An account keeps its id in every copy of the budget; one made separately is matched by its number and name.
    const left = [...theirs.sections[i].accounts];
    const take = (matches: (a: AccountTotal) => boolean) => {
      const at = left.findIndex(matches);
      return at < 0 ? undefined : left.splice(at, 1)[0];
    };
    const byId = section.accounts.map((a) => take((b) => b.account.id === a.account.id));
    const pairs = section.accounts.map((a, n) => ({ a, b: byId[n] ?? take((b) => accountKey(b) === accountKey(a)) }));
    const before = rows.length;
    for (const { a, b } of pairs) {
      if (a.total !== 0 || (b && b.total !== 0)) rows.push(row(a.account.code, accountName(a.account), a.total, b?.total ?? 0));
    }
    for (const b of left) if (b.total !== 0) rows.push(row(b.account.code, accountName(b.account), 0, b.total));
    if (rows.length > before) rows.push(row('', sectionTotalName(section.section), section.total, theirs.sections[i].total));
  });
  rows.push(
    row('', t('tools:budget.subtotal'), mine.subtotal, theirs.subtotal),
    row('', t('tools:budget.contingency'), mine.contingency, theirs.contingency),
    row('', t('tools:budget.grandTotal'), mine.total, theirs.total),
    ...(mine.credit === 0 && theirs.credit === 0 ? [] : [
      row('', t('tools:budget.incentives'), mine.credit === 0 ? 0 : -mine.credit, theirs.credit === 0 ? 0 : -theirs.credit),
      row('', t('tools:budget.netCost'), mine.net, theirs.net),
    ]),
  );
  const converted = otherBudget === other.budget ? [] : budget.currencies.filter((c) => c.code === other.budget.currency);
  return {
    ...table, rows, portrait: true,
    summary: [
      t('tools:budget.comparedWith', { name: other.name }), t('tools:budget.amountsIn', { currency: budget.currency }),
      ...converted.map((c) => exchangeText(budget, c)),
    ].join(' · '),
  };
}
