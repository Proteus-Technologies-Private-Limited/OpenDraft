/**
 * Tools → Analytics → Budget Top Sheet…
 *
 * The production budget (utils/budget): accounts under above the line,
 * production, post-production and other, each opening to its lines, with the
 * running total on top. Lines can be added from the script's characters,
 * locations and tagged items, and can take their days from the Shooting
 * Schedule; in a project, the other episodes' schedules count too, and another
 * episode's budget can be the starting point. The fringes, incentives,
 * currencies and rates a line can use are lists of their own
 * (components/BudgetLists). Two more views show the same
 * budget by week (utils/budgetCashFlow) and against another one
 * (utils/budgetCompare). Exports the view shown, or every line, as CSV or PDF;
 * the PDF can carry a watermark, one copy per recipient (PdfSecurityDialog).
 * Amounts can be hidden on screen (stores/budgetAmountsStore); exports keep them.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '@tiptap/react';
import { FaChevronDown, FaChevronRight, FaStickyNote, FaTimes } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { useSettledEditorDoc, docJSON } from '../hooks/useEditorTransactions';
import type { ReportTable } from '../plugins/registry';
import { formatNumber } from '../i18n/format';
import { activeTimingOptions } from '../utils/scriptTiming';
import { scheduleScenes } from '../utils/scriptReports';
import { layOutSchedule, type ScheduleScene } from '../utils/shootingSchedule';
import { castOrder } from '../utils/callSheet';
import { ownEpisodeDays } from '../utils/seriesBudget';
import { readOtherEpisodes, type OtherEpisodes } from '../services/otherEpisodes';
import { saveReport, saveReportCopies } from '../utils/reportExport';
import { confirmAction } from '../utils/confirmAction';
import { uuid } from '../utils/uuid';
import { cashFlowTable } from '../utils/budgetCashFlow';
import { compareBudgets } from '../utils/budgetCompare';
import { lineAtRate, type RateItem } from '../utils/rateList';
import { useBudgetAmountsStore, useMoneyText } from '../stores/budgetAmountsStore';
import { useRateListStore } from '../stores/rateListStore';
import {
  ACCOUNT_FRINGE, accountName, addAccount, addScriptLines, amountOrNone, BUDGET_CURRENCIES, BUDGET_PAID, BUDGET_UNITS, budgetDetail, budgetForScript,
  budgetTotals, chargeLabel, convertBudget, exchangeText, followChoices, hasNotes, lineExchange, lineFringeIds, lineQuantity, linesToAdd,
  newBudgetLine, paidWhen, relabelBudget, sectionName, startingBudget, topSheet,
  type AccountTotal, type Budget, type BudgetAccount, type BudgetDays, type BudgetFollows, type BudgetIncentive, type BudgetLine,
  type BudgetPaid, type BudgetScript, type BudgetSourceKind, type BudgetUnit,
} from '../utils/budget';
import { BudgetCompare, type PickedBudget } from './BudgetCompare';
import { AmountsHiddenNote, HideAmountsButton } from './BudgetAmounts';
import { CurrencyList, FringeList, IncentiveList, MoneyBox, NumberBox, RateList, RatePicker } from './BudgetLists';
import PdfSecurityDialog, { type PdfSecurityRequest } from './PdfSecurityDialog';
import { ReportTableView } from './ReportTableView';
import '../styles/budget.css';

const VIEWS = ['budget', 'cashFlow', 'compare'] as const;
type View = (typeof VIEWS)[number];

const SCRIPT_KINDS: BudgetSourceKind[] = ['cast', 'location', 'tag'];

const BudgetDialog: React.FC<{ editor: Editor; onClose: () => void }> = ({ editor, onClose }) => {
  const { t, i18n } = useTranslation(['tools', 'common', 'projects', 'menu']);
  const saved = useEditorStore((s) => s.budget);
  const setBudget = useEditorStore((s) => s.setBudget);
  const schedule = useEditorStore((s) => s.shootingSchedule);
  const tags = useEditorStore((s) => s.tags);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const doc = useSettledEditorDoc(editor);
  const [view, setView] = useState<View>('budget');
  const [other, setOther] = useState<PickedBudget | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  /** Where a rate from the list is being chosen: a line, or a new one for the account. */
  const [picking, setPicking] = useState<{ accountId: string; lineId?: string } | null>(null);
  /** The line whose cap is being typed, so that its box stays while it is empty. */
  const [capping, setCapping] = useState<string | null>(null);
  /** The line whose note is being written, so its box stays while it is empty. */
  const [noting, setNoting] = useState<string | null>(null);
  const hasRates = useRateListStore((s) => s.rates.length > 0);
  const [everyLine, setEveryLine] = useState(false);
  /** Off until asked for: notes can hold what is still being negotiated. */
  const [withNotes, setWithNotes] = useState(false);
  const [busy, setBusy] = useState(false);
  const [securing, setSecuring] = useState(false);
  /** The project's other episodes; null while they are being read. */
  const [others, setOthers] = useState<OtherEpisodes | null>(null);
  const [reading, setReading] = useState({ done: 0, total: 0 });

  useEffect(() => {
    let cancelled = false;
    readOtherEpisodes((done, total) => { if (!cancelled) setReading({ done, total }); })
      .catch((err): OtherEpisodes => {
        console.error('[budget] could not list the project\'s scripts', err);
        return { scriptId: null, scripts: [], unread: [] };
      })
      .then((found) => { if (!cancelled) setOthers(found); });
    return () => { cancelled = true; };
  }, []);

  const budget = useMemo(() => saved ?? startingBudget(), [saved]);
  const { days, scenes, script } = useMemo((): { days: BudgetDays; scenes: ScheduleScene[]; script: BudgetScript } => {
    const s = useEditorStore.getState();
    const scenes = doc ? scheduleScenes({
      doc: docJSON(doc), characterProfiles: s.characterProfiles, tags, tagCategories: s.tagCategories,
      timing: activeTimingOptions(s.pageLayout),
    }) : [];
    const laidOut = layOutSchedule(schedule, scenes).days;
    return {
      days: ownEpisodeDays({ scriptId: others?.scriptId ?? '', days: schedule, scenes, budget: null }, others?.scripts ?? []),
      scenes,
      script: {
        cast: [...castOrder(laidOut), ...scenes.flatMap((scene) => scene.cast)],
        locations: scenes.map((scene) => scene.location),
        tags: tags.map((tag) => ({ categoryId: tag.categoryId, name: tag.name || tag.text || '' })),
      },
    };
  }, [doc, schedule, tags, others]);
  // Part of a day is another episode's; the margin is for thirds that add up to a whole.
  const sharesDays = [days.shoot, ...days.work.values(), ...days.location.values()].some((n) => Math.abs(n - Math.round(n)) > 1e-6);
  const totals = useMemo(() => budgetTotals(budget, days), [budget, days]);
  /** The table under the Cash flow and Compare views; null while there is nothing to compare with. */
  const table: ReportTable | null = view === 'cashFlow' ? cashFlowTable(budget, days)
    : view === 'compare' && other ? compareBudgets(budget, days, other) : null;
  const hidden = useBudgetAmountsStore((s) => s.hidden);
  const moneyText = useMoneyText();
  const money = (n: number) => moneyText(n, budget.currency);

  const currencies = useMemo(() => {
    const codes = BUDGET_CURRENCIES.includes(budget.currency) ? BUDGET_CURRENCIES : [budget.currency, ...BUDGET_CURRENCIES];
    let names: Intl.DisplayNames | null = null;
    try { names = new Intl.DisplayNames([i18n.language], { type: 'currency' }); } catch { /* the code alone will do */ }
    return codes.map((code) => {
      const name = names?.of(code);
      return { code, label: name && name !== code ? `${code} · ${name}` : code };
    });
  }, [budget.currency, i18n.language]);

  // Read at the moment of the change, so two edits in one tick do not undo each other.
  const current = () => useEditorStore.getState().budget ?? startingBudget();
  const edit = (patch: Partial<Budget>) => setBudget({ ...current(), ...patch });
  const editAccount = (id: string, change: (a: BudgetAccount) => BudgetAccount) =>
    edit({ accounts: current().accounts.map((a) => (a.id === id ? change(a) : a)) });
  const editLine = (accountId: string, lineId: string, patch: Partial<BudgetLine>) =>
    editAccount(accountId, (a) => ({ ...a, lines: a.lines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)) }));
  const change = (update: (b: Budget) => Budget) => setBudget(update(current()));
  const changeCurrency = async (to: string) => {
    const before = current();
    const converted = convertBudget(before, to);
    if (!converted && before.currencies.some((c) => c.rate > 0)
      && !(await confirmAction(t('budget.changeCurrencyConfirm', { from: before.currency, to })))) return;
    change((b) => convertBudget(b, to) ?? relabelBudget(b, to));
  };
  const pickRate = (item: RateItem) => {
    if (!picking) return;
    const { accountId, lineId } = picking;
    const { currency } = current();
    editAccount(accountId, (a) => ({
      ...a,
      lines: lineId ? a.lines.map((l) => (l.id === lineId ? lineAtRate(l, item, currency) : l)) : [...a.lines, lineAtRate(newBudgetLine(), item, currency)],
    }));
    setPicking(null);
  };
  const show = (id: string, on: boolean) => setOpen((prev) => {
    const next = new Set(prev);
    if (on) next.add(id); else next.delete(id);
    return next;
  });

  const removeAccount = async (account: BudgetAccount) => {
    if (account.lines.length > 0 && !(await confirmAction(t('budget.removeAccountConfirm', { account: accountName(account) })))) return;
    edit({ accounts: current().accounts.filter((a) => a.id !== account.id) });
  };
  const removeBudget = async () => {
    if (!(await confirmAction(t('budget.removeBudgetConfirm')))) return;
    setBudget(null);
    setOpen(new Set());
  };
  const addFromScript = (kind: BudgetSourceKind) => {
    const before = current();
    linesToAdd(before, script, kind).forEach(({ accountId }) => show(accountId, true));
    setBudget(addScriptLines(before, script, kind));
  };

  const budgeted = (others?.scripts ?? []).filter((s) => s.budget);
  const startFrom = async (id: string) => {
    const from = budgeted.find((s) => s.scriptId === id);
    if (!from?.budget) return;
    const ask = [t('budget.startFromConfirm', { title: from.title }), ...(saved ? [t('budget.startFromReplaces')] : [])].join('\n\n');
    if (await confirmAction(ask)) setBudget(budgetForScript(from.budget, script));
  };

  const shownTable = () => table ?? (everyLine ? budgetDetail(budget, days, withNotes) : topSheet(budget, days));
  const exportAs = async (kind: 'csv' | 'pdf') => {
    setBusy(true);
    try {
      const shown = shownTable();
      if (await saveReport(shown, kind, documentTitle)) showToast(t('reports.exported', { title: shown.title }), 'success');
    } catch (err) {
      console.error('[budget] export failed', err);
      showToast(t('reports.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  /** A failure is shown in the dialog that asked. */
  const exportCopies = async (request: PdfSecurityRequest): Promise<boolean> => {
    const shown = shownTable();
    if (!(await saveReportCopies(shown, request, documentTitle))) return false;
    showToast(request.copies.length > 1
      ? t('menu:toasts.watermarkedCopiesSaved', { count: request.copies.length })
      : t('reports.exported', { title: shown.title }), 'success');
    return true;
  };

  const cannotExport = !doc || !others || (view !== 'budget' && !table?.rows.length);

  /** A tick for each fringe or incentive a line can name; `named` when its heading has to be seen. */
  const ticks = (label: string, choices: ReadonlyArray<{ id: string; label: string }>, on: string[], onTick: (ids: string[]) => void, named = false) =>
    choices.length > 0 && (
      <div className="budget-line-extras" role="group" aria-label={label}>
        {named && <span aria-hidden="true">{label}</span>}
        {choices.map((c) => (
          <label key={c.id}>
            <input type="checkbox" checked={on.includes(c.id)}
              onChange={(e) => onTick(e.target.checked ? [...on, c.id] : on.filter((id) => id !== c.id))} />{c.label}
          </label>
        ))}
      </div>
    );

  /** One tick for all the account's lines; half-ticked while only some of them qualify. */
  const everyLineTick = (account: BudgetAccount, x: BudgetIncentive) => {
    const count = account.lines.filter((l) => l.incentives?.includes(x.id)).length;
    return (
      <label key={x.id}>
        <input type="checkbox" checked={count === account.lines.length} ref={(box) => { if (box) box.indeterminate = count > 0 && count < account.lines.length; }}
          onChange={(e) => {
            const on = e.target.checked;
            editAccount(account.id, (a) => ({ ...a, lines: a.lines.map((l) => {
              const rest = (l.incentives ?? []).filter((id) => id !== x.id);
              return { ...l, incentives: on ? [...rest, x.id] : rest };
            }) }));
          }} />{chargeLabel(x)}
      </label>
    );
  };

  const lineRow = (account: BudgetAccount, line: BudgetLine, total: number, uncapped: number, index: number) => {
    const change = (patch: Partial<BudgetLine>) => editLine(account.id, line.id, patch);
    const quantity = lineQuantity(line, days);
    const charged = lineFringeIds(line);
    const fringeChoices = [
      ...(account.fringe > 0 ? [{ id: ACCOUNT_FRINGE, label: t('budget.fringesAt', { percent: formatNumber(account.fringe) }) }] : []),
      ...budget.fringes.map((f) => ({ id: f.id, label: chargeLabel(f) })),
    ];
    const showCap = !!line.cap || capping === line.id;
    const noteOpen = !!line.note || noting === line.id;
    const noteLabel = t(line.note ? 'budget.note' : 'budget.addNote');
    const removeLabel = line.name.trim() ? t('castCrew.remove', { name: line.name.trim() }) : t('castCrew.removeRow', { number: index + 1 });
    return (
      <li key={line.id} className="budget-line">
        <input className="budget-line-name" value={line.name} placeholder={t('budget.line')} aria-label={t('budget.line')}
          onChange={(e) => change({ name: e.target.value })} />
        <NumberBox className="budget-count" value={line.count} min={0} label={t('budget.count')} onChange={(count) => change({ count })} />
        <span aria-hidden="true">×</span>
        {line.follows
          ? <span className={`budget-days${quantity === 0 ? ' budget-no-days' : ''}`}>{formatNumber(quantity)}</span>
          : <NumberBox className="budget-count" value={line.quantity} min={0} label={t('budget.quantity')} onChange={(q) => change({ quantity: q })} />}
        <select className="budget-unit" value={line.follows ? `follow:${line.follows}` : line.unit} aria-label={t('budget.unitColumn')} title={t('budget.unitColumn')}
          onChange={(e) => {
            const [unit, follows] = e.target.value.split(':');
            change(follows ? { follows: follows as BudgetFollows, unit: 'day' } : { follows: undefined, unit: unit as BudgetUnit, quantity });
          }}>
          <optgroup label={t('budget.typed')}>
            {BUDGET_UNITS.map((u) => <option key={u} value={u}>{t(`budget.unit.${u}`)}</option>)}
          </optgroup>
          <optgroup label={t('budget.fromSchedule')}>
            {followChoices(line).map((f) => <option key={f} value={`follow:${f}`}>{t(`budget.follows.${f}`)}</option>)}
          </optgroup>
        </select>
        <span aria-hidden="true">×</span>
        <MoneyBox className="budget-rate" value={line.rate} label={t('budget.rate')} onChange={(rate) => change({ rate })} />
        <span className="budget-figure">{money(total)}</span>
        {/* Pressing either must not take the focus from its box first: an empty box would close and open again. */}
        <button type="button" className={`budget-remove budget-note-button${noteOpen ? ' budget-noted' : ''}`} aria-label={noteLabel} title={noteLabel}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            if (line.note) e.currentTarget.closest('li')?.querySelector('textarea')?.focus();
            else setNoting(noteOpen ? null : line.id);
          }}><FaStickyNote aria-hidden="true" /></button>
        {/* While amounts are hidden a cap can be neither read nor typed, so it cannot be removed by a slip either. */}
        <button type="button" className="budget-remove budget-cap" aria-pressed={showCap} aria-label={t('budget.capLine')}
          title={t(hidden ? 'budget.showToChange' : 'budget.capLine')} disabled={hidden}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setCapping(showCap ? null : line.id);
            if (line.cap) change({ cap: undefined });
          }}><span aria-hidden="true">≤</span></button>
        <button type="button" className="budget-remove" aria-label={removeLabel} title={removeLabel}
          onClick={() => editAccount(account.id, (a) => ({ ...a, lines: a.lines.filter((l) => l.id !== line.id) }))}><FaTimes /></button>
        {line.follows && quantity === 0 && <span className="budget-note">{t('budget.noDays')}</span>}
        {line.currency && lineExchange(budget, line) === 0 && (
          <span className="budget-note">{exchangeText(budget, { code: line.currency, rate: 0 })}</span>
        )}
        {total < uncapped && <span className="budget-note">{t('budget.capped', { amount: money(uncapped) })}</span>}
        <div className="budget-line-more">
          {showCap && (
            <div className="budget-line-extras" onFocus={() => setCapping(line.id)} onBlur={() => setCapping(null)}>
              <label>{t('budget.lineCap')}
                <MoneyBox className="budget-limit" value={line.cap ?? 0} min={0} label={t('budget.lineCap')} autoFocus={capping === line.id}
                  onChange={(cap) => change({ cap: amountOrNone(cap) })} />
              </label>
            </div>
          )}
          {ticks(t('budget.lineFringes'), fringeChoices, charged, (fringes) => change({ fringes }))}
          {ticks(t('budget.qualifiesFor'), budget.incentives.map((x) => ({ id: x.id, label: chargeLabel(x) })), line.incentives ?? [], (incentives) => change({ incentives }), true)}
          {budget.currencies.length > 0 && (
            <div className="budget-line-extras">
              <label>{t('budget.currency')}
                <select value={line.currency ?? budget.currency} onChange={(e) => change({ currency: e.target.value })}>
                  {[budget.currency, ...budget.currencies.map((c) => c.code)].map((code) => <option key={code} value={code}>{code}</option>)}
                </select>
              </label>
            </div>
          )}
          {hasRates && (
            <button type="button" className="budget-link" onClick={() => setPicking({ accountId: account.id, lineId: line.id })}>{t('budget.useRate')}</button>
          )}
        </div>
        {noteOpen && (
          <textarea className="budget-line-note" rows={Math.min(5, (line.note ?? '').split('\n').length)} value={line.note ?? ''}
            placeholder={t('budget.note')} aria-label={t('budget.note')} autoFocus={!line.note}
            onFocus={() => setNoting(line.id)} onChange={(e) => change({ note: e.target.value })}
            onBlur={(e) => {
              setNoting(null);
              // Clearing the box removes the note.
              const note = e.target.value.trim() || undefined;
              if (note !== line.note) change({ note });
            }} />
        )}
        {picking?.lineId === line.id && <RatePicker account={account} onPick={pickRate} onClose={() => setPicking(null)} />}
      </li>
    );
  };

  const accountRow = ({ account, lines, uncapped, fringes, total }: AccountTotal) => {
    const isOpen = open.has(account.id);
    const name = accountName(account);
    return (
      <li key={account.id} className="budget-account">
        <button type="button" className="budget-account-head" aria-expanded={isOpen} onClick={() => show(account.id, !isOpen)}>
          {isOpen ? <FaChevronDown aria-hidden="true" /> : <FaChevronRight aria-hidden="true" />}
          <span className="budget-code">{account.code}</span>
          <span className="budget-account-name">{name}</span>
          {!isOpen && hasNotes([account]) && <FaStickyNote role="img" title={t('budget.notes')} />}
          <span className={`budget-figure${account.lines.length === 0 ? ' budget-empty' : ''}`}>
            {account.limit && total > account.limit && (
              <span className="budget-over">{t('budget.accountOver', { amount: money(total - account.limit) })}</span>
            )}
            {money(total)}
          </span>
        </button>
        {isOpen && (
          <div className="budget-account-body">
            <div className="budget-fields">
              <label>{t('budget.code')}
                <input className="budget-count" value={account.code} onChange={(e) => editAccount(account.id, (a) => ({ ...a, code: e.target.value }))} />
              </label>
              <label className="budget-field-name">{t('budget.accountColumn')}
                <input value={account.name} placeholder={name} onChange={(e) => editAccount(account.id, (a) => ({ ...a, name: e.target.value }))} />
              </label>
              <label>{t('budget.fringePercent')}
                <NumberBox className="budget-count" value={account.fringe} min={0} label={t('budget.fringePercent')}
                  onChange={(fringe) => editAccount(account.id, (a) => ({ ...a, fringe }))} />
              </label>
              <label>{t('budget.paid')}
                <select value={paidWhen(account)} onChange={(e) => editAccount(account.id, (a) => ({ ...a, paid: e.target.value as BudgetPaid }))}>
                  {BUDGET_PAID.map((when) => <option key={when} value={when}>{t(`budget.paidWhen.${when}`)}</option>)}
                </select>
              </label>
              <label>{t('budget.limit')}
                <MoneyBox className="budget-limit" value={account.limit ?? 0} min={0} label={t('budget.limit')}
                  onChange={(limit) => editAccount(account.id, (a) => ({ ...a, limit: amountOrNone(limit) }))} />
              </label>
              {fringes !== 0 && <span className="budget-figure">{money(fringes)}</span>}
            </div>
            {account.lines.length > 0 && (
              <>
                {budget.incentives.length > 0 && (
                  <div className="budget-line-extras" role="group" aria-label={t('budget.everyLineQualifies')}>
                    <span aria-hidden="true">{t('budget.everyLineQualifies')}</span>
                    {budget.incentives.map((x) => everyLineTick(account, x))}
                  </div>
                )}
                {/* Each box has its own label; this row is only for the eye. */}
                <div className="budget-line budget-line-heads" aria-hidden="true">
                  <span>{t('budget.line')}</span><span>{t('budget.count')}</span><span />
                  <span>{t('budget.quantity')}</span><span>{t('budget.unitColumn')}</span><span />
                  <span>{t('budget.rate')}</span><span className="budget-figure">{t('budget.total')}</span><span /><span />
                </div>
                <ul className="budget-lines">{account.lines.map((l, i) => lineRow(account, l, lines[i], uncapped[i], i))}</ul>
              </>
            )}
            <div className="budget-actions">
              <button type="button" className="budget-link" onClick={() => editAccount(account.id, (a) => ({ ...a, lines: [...a.lines, newBudgetLine()] }))}>
                {t('budget.addLine')}
              </button>
              {hasRates && (
                <button type="button" className="budget-link" onClick={() => setPicking({ accountId: account.id })}>{t('budget.addFromRates')}</button>
              )}
              <button type="button" className="budget-link" onClick={() => void removeAccount(account)}>{t('budget.removeAccount')}</button>
            </div>
            {picking?.accountId === account.id && !picking.lineId && <RatePicker account={account} onPick={pickRate} onClose={() => setPicking(null)} />}
          </div>
        )}
      </li>
    );
  };

  const weeksBox = (key: 'prepWeeks' | 'postWeeks') => (
    <label>{t(`budget.${key}`)}
      <NumberBox className="budget-count" value={budget[key]} min={0} label={t(`budget.${key}`)}
        onChange={(n) => edit({ [key]: Math.round(n) })} />
    </label>
  );

  return (
    <>
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box budget-dialog" role="dialog" aria-modal="true" aria-labelledby="budget-title"
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
        <div className="dialog-header" id="budget-title">{t('budget.title')}</div>
        <div className="budget-top">
          <div className="budget-views" role="group" aria-label={t('budget.title')}>
            {VIEWS.map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{t(`budget.view.${v}`)}</button>
            ))}
          </div>
          <div className="budget-amounts"><AmountsHiddenNote /><HideAmountsButton /></div>
        </div>
        <div className="dialog-body">
          {!others && reading.total > 0 && <p className="budget-intro" role="status">{t('projects:seriesReports.loading', reading)}</p>}
          {!!others?.unread.length && <p className="reports-error">{t('projects:seriesReports.leftOut', { titles: others.unread.join(', ') })}</p>}
          {sharesDays && <p className="budget-intro budget-shared">{t('budget.sharedDays')}</p>}
          {view === 'cashFlow' && (
            <>
              <p className="budget-intro">{t('budget.cashFlowIntro')}</p>
              <div className="budget-fields">{weeksBox('prepWeeks')}{weeksBox('postWeeks')}</div>
            </>
          )}
          {view === 'compare' && others && (
            <BudgetCompare other={other} onPick={setOther}
              series={others.scriptId ? [{ scriptId: others.scriptId, title: documentTitle, days: schedule, scenes, budget: saved }, ...others.scripts] : []} />
          )}
          {table && (
            <>
              <p className="budget-message" role="status">{table.summary}</p>
              {table.rows.length > 0 && <ReportTableView table={table} />}
            </>
          )}
          {view === 'budget' && <>
          <p className="budget-intro">{t('budget.intro')}</p>
          <div className="budget-fields">
            <label>{t('budget.currency')}
              <select className="budget-currency" value={budget.currency} onChange={(e) => void changeCurrency(e.target.value)}>
                {currencies.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
              </select>
            </label>
            <label>{t('budget.contingencyPercent')}
              <NumberBox className="budget-count" value={budget.contingency} min={0} label={t('budget.contingencyPercent')}
                onChange={(contingency) => edit({ contingency })} />
            </label>
            <label>{t('budget.limit')}
              <MoneyBox className="budget-limit" value={budget.limit ?? 0} min={0} label={t('budget.limit')}
                onChange={(limit) => edit({ limit: amountOrNone(limit) })} />
            </label>
            {budgeted.length > 0 && (
              <label>{t('budget.startFrom')}
                <select className="budget-currency" value="" onChange={(e) => void startFrom(e.target.value)}>
                  <option value="">{t('budget.chooseEpisode')}</option>
                  {budgeted.map((s) => <option key={s.scriptId} value={s.scriptId}>{s.title}</option>)}
                </select>
              </label>
            )}
            <div className="budget-from-script" role="group" aria-label={t('budget.fromScript')}>
              <span>{t('budget.fromScript')}</span>
              {SCRIPT_KINDS.map((kind) => {
                const count = linesToAdd(budget, script, kind).length;
                return (
                  <button key={kind} type="button" className="dialog-btn" disabled={count === 0} onClick={() => addFromScript(kind)}>
                    {t(`budget.add.${kind}`, { number: formatNumber(count) })}
                  </button>
                );
              })}
            </div>
          </div>
          {saved && (
            <div className="budget-private">
              <label>
                <input type="checkbox" checked={!!budget.leaveOut} onChange={(e) => edit({ leaveOut: e.target.checked })} />{t('budget.leaveOut')}
              </label>
              <button type="button" className="budget-link" onClick={() => void removeBudget()}>{t('budget.removeBudget')}</button>
            </div>
          )}
          <FringeList budget={budget} onChange={change} />
          <IncentiveList budget={budget} totals={totals.incentives} onChange={change} />
          <CurrencyList budget={budget} currencies={currencies} onChange={change} />
          <RateList currency={budget.currency} />
          {totals.sections.map((s) => (
            <section key={s.section} className="budget-section" aria-labelledby={`budget-section-${s.section}`}>
              <div className="budget-section-head">
                <h3 id={`budget-section-${s.section}`}>{sectionName(s.section)}</h3>
                <span className="budget-figure">{money(s.total)}</span>
              </div>
              <ul className="budget-accounts">{s.accounts.map(accountRow)}</ul>
              <button type="button" className="budget-link" onClick={() => {
                const id = uuid();
                setBudget(addAccount(current(), s.section, id));
                show(id, true);
              }}>{t('budget.addAccount')}</button>
            </section>
          ))}
          </>}
        </div>
        <dl className="budget-totals" aria-live="polite">
          <div><dt>{t('budget.subtotal')}</dt><dd>{money(totals.subtotal)}</dd></div>
          <div><dt>{t('budget.contingencyAt', { percent: formatNumber(budget.contingency) })}</dt><dd>{money(totals.contingency)}</dd></div>
          <div className="budget-grand"><dt>{t('budget.grandTotal')}</dt><dd>{money(totals.total)}</dd></div>
          {budget.limit && (totals.total > budget.limit
            ? <div className="budget-over"><dt>{t('budget.limitOver', { limit: money(budget.limit) })}</dt><dd>{money(totals.total - budget.limit)}</dd></div>
            : <div><dt>{t('budget.limitLeft', { limit: money(budget.limit) })}</dt><dd>{money(budget.limit - totals.total)}</dd></div>)}
          {totals.credit !== 0 && (
            <>
              <div><dt>{t('budget.incentives')}</dt><dd>{money(-totals.credit)}</dd></div>
              <div className="budget-grand"><dt>{t('budget.netCost')}</dt><dd>{money(totals.net)}</dd></div>
            </>
          )}
        </dl>
        <div className="dialog-footer">
          <button type="button" className="dialog-btn" disabled={busy || cannotExport} onClick={() => void exportAs('csv')}>{t('reports.exportCsv')}</button>
          <button type="button" className="dialog-btn" disabled={busy || cannotExport} onClick={() => void exportAs('pdf')}>{t('reports.exportPdf')}</button>
          <button type="button" className="dialog-btn" disabled={busy || cannotExport} title={t('menu:file.pdfWithWatermarkOrPasswordTip')}
            onClick={() => setSecuring(true)}>{t('menu:file.pdfWithWatermarkOrPassword')}</button>
          {view === 'budget' && (
            <label className="budget-every-line">
              <input type="checkbox" checked={everyLine} onChange={(e) => setEveryLine(e.target.checked)} />{t('budget.everyLine')}
            </label>
          )}
          {view === 'budget' && everyLine && hasNotes(budget.accounts) && (
            <label className="budget-every-line">
              <input type="checkbox" checked={withNotes} onChange={(e) => setWithNotes(e.target.checked)} />{t('budget.includeNotes')}
            </label>
          )}
          <div style={{ flex: 1 }} />
          <button type="button" className="dialog-btn dialog-btn-primary" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
    {/* Beside the budget, not inside it: closing this one must not close both. */}
    {securing && <PdfSecurityDialog onExport={exportCopies} onClose={() => setSecuring(false)} />}
    </>
  );
};

export default BudgetDialog;
