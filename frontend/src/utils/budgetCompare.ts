/**
 * Two budgets side by side, account by account, with the difference: this
 * script's budget against the one in a checkpoint, another script or a file.
 * Pure: no store, no document but the saved content it is given.
 */
import type { JSONContent } from '@tiptap/react';
import { t } from '../i18n';
import type { ReportTable } from '../plugins/registry';
import type { CharacterProfile, TagCategory, TagItem } from '../stores/editorStore';
import {
  accountName, budgetDays, budgetTable, budgetTotals, normalizeBudget, sectionTotalName,
  type AccountTotal, type Budget, type BudgetDays,
} from './budget';
import { scheduleScenes } from './scriptReports';
import { savedTimingOptions } from './scriptTiming';
import { layOutSchedule, normalizeSchedule } from './shootingSchedule';

/** A budget to compare with, and the days its own schedule gives it. */
export interface OtherBudget { name: string; budget: Budget; days: BudgetDays }

/** The budget in a saved script, or null when it has none. */
export function savedBudget(content: Record<string, unknown> | null, name: string): OtherBudget | null {
  // Older saves kept some of these as JSON text.
  const saved = (key: string): unknown => {
    const value = content?.[key];
    if (typeof value !== 'string') return value;
    try { return JSON.parse(value); } catch { return undefined; }
  };
  const list = <T,>(key: string): T[] => {
    const value = saved(key);
    return Array.isArray(value) ? value as T[] : [];
  };
  const budget = normalizeBudget(saved('_budget'));
  if (!content || !budget) return null;
  const scenes = scheduleScenes({
    doc: content as JSONContent, characterProfiles: list<CharacterProfile>('_characterProfiles'), tags: list<TagItem>('_tags'),
    tagCategories: list<TagCategory>('_tagCategories'), timing: savedTimingOptions(content),
  });
  return { name, budget, days: budgetDays(layOutSchedule(normalizeSchedule(saved('_shootingSchedule')), scenes).days) };
}

const accountKey = ({ account }: AccountTotal) => `${account.code.trim()}\u0000${accountName(account).trim().toLowerCase()}`;

/** Each account of either budget with its total in both, and this budget's total less the other's. */
export function compareBudgets(budget: Budget, days: BudgetDays, other: OtherBudget): ReportTable {
  const table = budgetTable(budget, days, t('tools:budget.compareTitle'), [
    t('tools:budget.code'), t('tools:budget.accountColumn'), t('tools:budget.thisBudget'), t('tools:budget.otherBudget'), t('tools:budget.difference'),
  ]);
  if (other.budget.currency !== budget.currency) {
    return { ...table, summary: t('tools:budget.otherCurrency', { other: other.budget.currency, currency: budget.currency }), rows: [] };
  }
  const mine = budgetTotals(budget, days);
  const theirs = budgetTotals(other.budget, other.days);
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
  );
  return { ...table, summary: [t('tools:budget.comparedWith', { name: other.name }), t('tools:budget.amountsIn', { currency: budget.currency })].join(' · '), rows, portrait: true };
}
