/**
 * A series' budgets read together. Each episode's budget is its own script's
 * (utils/budget); this adds them up, account by account and episode by
 * episode, for Series Reports.
 *
 * Episodes can be shot in one block, on a schedule kept in one of them. An
 * episode's days are therefore looked for in every episode's schedule, and a
 * day shot for several is shared between those with a budget, so the series
 * total has it once.
 */
import type { ReportTable } from '../plugins/registry';
import { t } from '../i18n';
import {
  accountName, BUDGET_SECTIONS, budgetDays, budgetTotals, currencyDigits, sectionName, startingBudget, sumDates,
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

/** The episode a scene on this schedule is from. One of a script the project no longer has stays with the schedule it is on. */
const ownerOf = (scene: ScheduleScene, host: string, schedules: ReadonlyMap<string, unknown>) =>
  (scene.scriptId && schedules.has(scene.scriptId) ? scene.scriptId : host);

/**
 * The schedules with each scene on one of them only, so that it is paid for
 * once: its own episode's schedule when it is there, else the first that has
 * it. A day left without scenes goes; one that never had any stays.
 */
function withoutRepeats(schedules: Map<string, ScheduledDay[]>): Map<string, ScheduledDay[]> {
  /** The day's scenes, each with a key that is the same on every schedule. */
  const keyed = (d: ScheduledDay, host: string) => d.strips.flatMap((strip) => {
    if (strip.kind !== 'scene') return [];
    const { id, scene } = strip;
    const copy = d.day.episodeScenes?.[id];
    // One of several with its heading, or one to be checked, cannot be told from the others, so it is no repeat.
    const uid = scene.uid ?? copy?.uid ?? (copy?.repeated || copy?.check ? id : `${scene.number} ${scene.heading}`);
    const owner = ownerOf(scene, host, schedules);
    return [{ scene, owner, key: [owner, uid].join('\u0000') }];
  });
  // By id, so the open script's budget and the series' reports choose the same schedule.
  const hosts = [...schedules].sort(([a], [b]) => (a < b ? -1 : 1));
  const placed = new Map<string, string>();
  for (const [host, days] of hosts) {
    for (const { key, owner } of days.flatMap((d) => keyed(d, host))) {
      if (!placed.has(key) || owner === host) placed.set(key, host);
    }
  }
  return new Map([...schedules].map(([host, days]) => [host, days.flatMap((d) => {
    const scenes = keyed(d, host).filter(({ key }) => placed.get(key) === host).map(({ scene }) => scene);
    return scenes.length > 0 || d.scenes.length === 0 ? [{ ...d, scenes }] : [];
  })]));
}

/**
 * The days each episode with a budget pays for, from every schedule of the
 * series. A day is shared by page count between those of its episodes that
 * have a budget; when none has, the episode whose schedule it is on pays.
 */
function daysByEpisode(scripts: readonly SeriesScript[]): Map<string, BudgetDays> {
  const schedules = withoutRepeats(layOutSeries(scripts));
  const paying = scripts.filter((s) => s.budget).map((s) => s.scriptId);
  const length = (scenes: ScheduleScene[]) => scenes.reduce((n, s) => n + Math.max(s.eighths, 1), 0);
  return new Map(paying.map((scriptId) => [scriptId, sumDates([...schedules].flatMap(([host, days]) => budgetDays(days, (scenes) => {
    const paid = scenes.filter((s) => paying.includes(ownerOf(s, host, schedules)));
    if (paid.length === 0) return Number(host === scriptId);
    const mine = paid.filter((s) => ownerOf(s, host, schedules) === scriptId);
    return mine.length === paid.length ? 1 : length(mine) / length(paid);
  }).dates))]));
}

/** One script's days, whether or not it has a budget yet: from its own schedule, and from the other episodes' when it is in a project with some. */
export function ownEpisodeDays(script: Omit<SeriesScript, 'title'>, others: readonly SeriesScript[]): BudgetDays {
  if (others.length === 0) return budgetDays(layOutSchedule(script.days, script.scenes).days);
  return daysByEpisode([{ ...script, title: '', budget: script.budget ?? startingBudget() }, ...others]).get(script.scriptId)!;
}

// ── Reports ──

interface EpisodeBudget { label: string; budget: Budget; totals: BudgetTotals }

/** The episodes that have a budget, added up. */
function episodeBudgets(episodes: readonly Episode[]): EpisodeBudget[] {
  const labels = episodeLabels(episodes.map((e) => e.title));
  const scripts = episodes.map((e, i) => readSeriesScript(e.id ?? `episode-${i}`, labels[i], e.doc as Record<string, unknown>));
  const days = daysByEpisode(scripts);
  return scripts.flatMap(({ scriptId, title, budget }) =>
    (budget ? [{ label: title, budget, totals: budgetTotals(budget, days.get(scriptId)!) }] : []));
}

const hasCredit = (budgets: readonly EpisodeBudget[]) => budgets.some((b) => b.totals.credit !== 0);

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
    money: [],
  };
}

/** One account in two episodes: the same built-in or copied account, or one with the same number and name. */
const sameAccount = (a: BudgetAccount, b: BudgetAccount) => a.section === b.section && (a.id === b.id
  || (a.code.trim() === b.code.trim() && accountName(a).trim().toLowerCase() === accountName(b).trim().toLowerCase()));

/** Every account with lines in any episode, by its total in each: the series' top sheet. */
export function seriesBudgetReport(episodes: Episode[]): ReportTable {
  const budgets = episodeBudgets(episodes);
  const { oneCurrency, sum, summary, numberFormat, money } = seriesTable(episodes, budgets);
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
      ...(hasCredit(budgets) ? [
        row('', t('tools:budget.incentives'), budgets.map((b) => (b.totals.credit === 0 ? 0 : -b.totals.credit))),
        row('', t('tools:budget.netCost'), budgets.map((b) => b.totals.net)),
      ] : []),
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
    money,
    repeatColumns: oneCurrency ? 3 : 2,
  };
}

/** A row for each episode with a budget: its four parts, contingency and total, closing on the series. */
export function episodeBudgetsReport(episodes: Episode[]): ReportTable {
  const budgets = episodeBudgets(episodes);
  const { oneCurrency, sum, summary, numberFormat, money } = seriesTable(episodes, budgets);
  const credit = hasCredit(budgets);
  const figures = budgets.map(({ totals }) => [...totals.sections.map((s) => s.total), totals.contingency, totals.total,
    ...(credit ? [totals.credit === 0 ? 0 : -totals.credit, totals.net] : [])]);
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
      ...(credit ? [t('tools:budget.incentives'), t('tools:budget.netCost')] : []),
    ],
    rows,
    numberFormat,
    money,
  };
}
