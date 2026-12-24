/**
 * A series' budgets read together. Each episode's budget is its own script's
 * (utils/budget); this adds them up, account by account and episode by
 * episode, for Series Reports.
 *
 * Episodes can be shot in one block, on a schedule kept in one of them. An
 * episode's days are therefore looked for in every episode's schedule, and a
 * day shot for several is shared between them (budgetDays), so the series
 * total has it once.
 */
import type { ReportTable } from '../plugins/registry';
import { t } from '../i18n';
import {
  accountName, BUDGET_SECTIONS, budgetDays, budgetTotals, currencyDigits, sectionName,
  type Budget, type BudgetAccount, type BudgetDays, type BudgetSection, type BudgetTotals,
} from './budget';
import { savedReportInput } from './savedReportInput';
import { refreshEpisode } from './scheduleEpisodes';
import { scheduleScenes } from './scriptReports';
import { episodeLabels, type Episode } from './seriesReports';
import { layOutSchedule, type ScheduledDay, type ScheduleScene, type ShootDay } from './shootingSchedule';

/** A script of the project as its budget needs it. */
export interface SeriesScript {
  scriptId: string;
  title: string;
  days: ShootDay[];
  scenes: ScheduleScene[];
  budget: Budget | null;
}

export function readSeriesScript(scriptId: string, title: string, content: Record<string, unknown> | null | undefined): SeriesScript {
  const input = savedReportInput(content);
  return { scriptId, title, days: input.shootingSchedule ?? [], scenes: scheduleScenes(input), budget: input.budget ?? null };
}

// ── Days ──

/** Every script's schedule laid out, with the other episodes' scenes as those scripts read now. */
function layOutSeries(scripts: readonly SeriesScript[]): Map<string, ScheduledDay[]> {
  return new Map(scripts.map((host) => {
    const days = scripts.reduce((list, other) => (other === host ? list : refreshEpisode(list, other)), host.days);
    return [host.scriptId, layOutSchedule(days, host.scenes).days];
  }));
}

function addDays(a: BudgetDays, b: BudgetDays): BudgetDays {
  const both = (x: Map<string, number>, y: Map<string, number>) => {
    const out = new Map(x);
    y.forEach((n, key) => out.set(key, (out.get(key) ?? 0) + n));
    return out;
  };
  return {
    shoot: a.shoot + b.shoot, work: both(a.work, b.work), workHold: both(a.workHold, b.workHold), location: both(a.location, b.location),
  };
}

/** One episode's days, from every schedule of the series. */
function daysIn(schedules: Map<string, ScheduledDay[]>, scriptId: string): BudgetDays {
  let total = budgetDays([]);
  for (const [host, days] of schedules) {
    // A scene from a script the project no longer has stays with the schedule it is on, so its day is not lost.
    const owner = (scene: ScheduleScene) => (scene.scriptId && schedules.has(scene.scriptId) ? scene.scriptId : host);
    total = addDays(total, budgetDays(days, (scene) => owner(scene) === scriptId, host === scriptId));
  }
  return total;
}

/** The open script's days: from its own schedule, and from the other episodes' when it is in a project with some. */
export function ownEpisodeDays(
  scriptId: string | null | undefined, schedule: ShootDay[], scenes: ScheduleScene[], others: readonly SeriesScript[],
): BudgetDays {
  if (!scriptId || others.length === 0) return budgetDays(layOutSchedule(schedule, scenes).days);
  return daysIn(layOutSeries([{ scriptId, title: '', days: schedule, scenes, budget: null }, ...others]), scriptId);
}

// ── Reports ──

interface EpisodeBudget { label: string; budget: Budget; totals: BudgetTotals }

/** The episodes that have a budget, added up. */
function episodeBudgets(episodes: readonly Episode[]): EpisodeBudget[] {
  const labels = episodeLabels(episodes.map((e) => e.title));
  const scripts = episodes.map((e, i) => readSeriesScript(e.id ?? `episode-${i}`, labels[i], e.doc as Record<string, unknown>));
  const schedules = layOutSeries(scripts);
  return scripts.flatMap(({ scriptId, title, budget }) =>
    (budget ? [{ label: title, budget, totals: budgetTotals(budget, daysIn(schedules, scriptId)) }] : []));
}

/** What both reports share. Amounts in several currencies are never added together. */
function seriesTable(episodes: readonly Episode[], budgets: readonly EpisodeBudget[]) {
  const currencies = [...new Set(budgets.map((b) => b.budget.currency))];
  const digits = Math.max(0, ...currencies.map(currencyDigits));
  const scale = 10 ** digits;
  return {
    oneCurrency: currencies.length < 2,
    sum: (list: number[]) => Math.round(list.reduce((a, b) => a + b, 0) * scale) / scale || 0,
    summary: [
      t('projects:seriesReports.budget.counted', { budgets: budgets.length, total: episodes.length }),
      ...(currencies.length === 1 ? [t('tools:budget.amountsIn', { currency: currencies[0] })] : []),
      ...(currencies.length > 1 ? [t('projects:seriesReports.budget.mixed')] : []),
    ].join(' · '),
    numberFormat: { minimumFractionDigits: digits, maximumFractionDigits: digits },
  };
}

/** One account in two episodes: the same built-in or copied account, or one with the same number and name. */
const sameAccount = (a: BudgetAccount, b: BudgetAccount) => a.section === b.section && (a.id === b.id
  || (a.code.trim() === b.code.trim() && accountName(a).trim().toLowerCase() === accountName(b).trim().toLowerCase()));

/** Every account with lines in any episode, by its total in each: the series' top sheet. */
export function seriesBudgetReport(episodes: Episode[]): ReportTable {
  const budgets = episodeBudgets(episodes);
  const { oneCurrency, sum, summary, numberFormat } = seriesTable(episodes, budgets);
  const row = (code: string, name: string, perEpisode: Array<number | ''>) =>
    [code, name, ...(oneCurrency ? [sum(perEpisode.map(Number))] : []), ...perEpisode];
  const rows: ReportTable['rows'] = [];
  const addSection = (section: BudgetSection) => {
    const accounts: Array<{ account: BudgetAccount; perEpisode: Array<number | ''> }> = [];
    budgets.forEach(({ totals }, e) => {
      for (const { account, total } of totals.sections.find((s) => s.section === section)!.accounts) {
        if (account.lines.length === 0) continue;
        let entry = accounts.find((x) => sameAccount(x.account, account));
        if (!entry) accounts.push(entry = { account, perEpisode: budgets.map(() => '') });
        entry.perEpisode[e] = sum([Number(entry.perEpisode[e]), total]);
      }
    });
    if (accounts.length === 0) return;
    accounts.sort((a, b) => Number(!a.account.code) - Number(!b.account.code)
      || a.account.code.localeCompare(b.account.code, undefined, { numeric: true }));
    for (const { account, perEpisode } of accounts) rows.push(row(account.code, accountName(account), perEpisode));
    rows.push(row('', t('tools:budget.sectionTotal', { section: sectionName(section) }),
      budgets.map(({ totals }) => totals.sections.find((s) => s.section === section)!.total)));
  };
  if (budgets.length > 0) {
    BUDGET_SECTIONS.forEach(addSection);
    rows.push(
      row('', t('tools:budget.subtotal'), budgets.map((b) => b.totals.subtotal)),
      row('', t('projects:seriesReports.budget.contingency'), budgets.map((b) => b.totals.contingency)),
      row('', t('tools:budget.grandTotal'), budgets.map((b) => b.totals.total)),
    );
  }
  return {
    title: t('projects:seriesReports.budget.label'),
    summary,
    columns: [
      t('tools:budget.code'), t('tools:budget.accountColumn'), ...(oneCurrency ? [t('projects:seriesReports.budget.seriesTotal')] : []),
      ...budgets.map((b) => (oneCurrency ? b.label : `${b.label} (${b.budget.currency})`)),
    ],
    rows,
    numberFormat,
    repeatColumns: oneCurrency ? 3 : 2,
  };
}

/** A row for each episode with a budget: its four parts, contingency and total, closing on the series. */
export function episodeBudgetsReport(episodes: Episode[]): ReportTable {
  const budgets = episodeBudgets(episodes);
  const { oneCurrency, sum, summary, numberFormat } = seriesTable(episodes, budgets);
  const figures = budgets.map(({ totals }) => [...totals.sections.map((s) => s.total), totals.contingency, totals.total]);
  const rows: ReportTable['rows'] = budgets.map((b, i) => [b.label, ...(oneCurrency ? [] : [b.budget.currency]), ...figures[i]]);
  if (oneCurrency && budgets.length > 1) {
    rows.push([t('projects:seriesReports.budget.seriesTotal'), ...figures[0].map((_, c) => sum(figures.map((f) => f[c])))]);
  }
  return {
    title: t('projects:seriesReports.budget.episodesLabel'),
    summary,
    columns: [
      t('projects:seriesReports.columns.episode'), ...(oneCurrency ? [] : [t('tools:budget.currency')]),
      ...BUDGET_SECTIONS.map(sectionName), t('projects:seriesReports.budget.contingency'), t('tools:budget.total'),
    ],
    rows,
    numberFormat,
  };
}
