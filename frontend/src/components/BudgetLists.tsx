/**
 * The lists a budget's lines draw on (BudgetDialog): fringes and taxes, tax
 * incentives and other currencies, which are saved in the budget, and the
 * writer's own rate list, which stays on this device (stores/rateListStore).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaTimes } from 'react-icons/fa';
import { formatNumber } from '../i18n/format';
import { useRateListStore } from '../stores/rateListStore';
import { useBudgetAmountsStore, useMoneyText } from '../stores/budgetAmountsStore';
import { confirmAction } from '../utils/confirmAction';
import {
  accountName, currenciesUsed, exchangeText, HIDDEN_AMOUNT, newBudgetFringe, newBudgetIncentive, removeCharge,
  type Budget, type BudgetAccount, type BudgetCurrency, type BudgetFringe, type BudgetIncentive, type IncentiveTotal,
} from '../utils/budget';
import { csvDelimiter, csvText, findRates, mergeRates, rateTable, readRates, type RateItem } from '../utils/rateList';

/** A number box that keeps what is being typed ("", "1.") while the budget holds the number it reads as. */
export const NumberBox: React.FC<{ value: number; label: string; min?: number; onChange: (value: number) => void; className?: string; autoFocus?: boolean }> =
  ({ value, label, min, onChange, className, autoFocus }) => {
    const [typed, setTyped] = useState<string | null>(null);
    return (
      <input type="number" step="any" min={min} inputMode="decimal" className={className} aria-label={label} title={label} autoFocus={autoFocus}
        value={typed ?? value}
        onChange={(e) => {
          setTyped(e.target.value);
          const next = e.target.value === '' ? 0 : Number(e.target.value);
          if (Number.isFinite(next)) onChange(min === undefined ? next : Math.max(min, next));
        }}
        onBlur={() => setTyped(null)} />
    );
  };

/** A number box for an amount of money: covered, and not to be typed in, while amounts are hidden. */
export const MoneyBox: React.FC<React.ComponentProps<typeof NumberBox>> = (props) => {
  const { t } = useTranslation(['tools']);
  const hidden = useBudgetAmountsStore((s) => s.hidden);
  return hidden
    ? <input type="text" readOnly className={props.className} aria-label={props.label} title={t('budget.showToChange')} value={HIDDEN_AMOUNT} />
    : <NumberBox {...props} />;
};

interface LineNoteProps {
  note: string | undefined;
  onChange: (note: string | undefined) => void;
  onFocus: () => void;
  onBlur: () => void;
}

/** The note under a line. It can have amounts written in it, so it is covered with them, its length too. */
export const LineNote: React.FC<LineNoteProps> = ({ note, onChange, onFocus, onBlur }) => {
  const { t } = useTranslation(['tools']);
  const hidden = useBudgetAmountsStore((s) => s.hidden);
  if (hidden) {
    return <input type="text" readOnly className="budget-line-note" aria-label={t('budget.note')} title={t('budget.showToChange')} value={HIDDEN_AMOUNT} />;
  }
  return (
    <textarea className="budget-line-note" rows={Math.min(5, (note ?? '').split('\n').length)} value={note ?? ''}
      placeholder={t('budget.note')} aria-label={t('budget.note')} autoFocus={!note}
      onFocus={onFocus} onChange={(e) => onChange(e.target.value)}
      onBlur={(e) => {
        onBlur();
        // Clearing the box removes the note.
        const kept = e.target.value.trim() || undefined;
        if (kept !== note) onChange(kept);
      }} />
  );
};

interface ListProps {
  budget: Budget;
  /** Change the budget as it is at that moment. */
  onChange: (change: (budget: Budget) => Budget) => void;
}

const RemoveButton: React.FC<{ name: string; index: number; onClick: () => void }> = ({ name, index, onClick }) => {
  const { t } = useTranslation(['tools']);
  const label = name.trim() ? t('castCrew.remove', { name: name.trim() }) : t('castCrew.removeRow', { number: index + 1 });
  return <button type="button" className="budget-remove" aria-label={label} title={label} onClick={onClick}><FaTimes /></button>;
};

export const FringeList: React.FC<ListProps> = ({ budget, onChange }) => {
  const { t } = useTranslation(['tools']);
  const editFringe = (id: string, patch: Partial<BudgetFringe>) =>
    onChange((b) => ({ ...b, fringes: b.fringes.map((f) => (f.id === id ? { ...f, ...patch } : f)) }));
  return (
    <details className="budget-list">
      <summary>{t('budget.fringesAndTaxes', { number: formatNumber(budget.fringes.length) })}</summary>
      <p className="budget-intro">{t('budget.fringesIntro')}</p>
      <ul className="budget-lines">
        {budget.fringes.map((f, i) => (
          <li key={f.id} className="budget-fields">
            <label className="budget-field-name">{t('budget.fringeName')}
              <input value={f.name} onChange={(e) => editFringe(f.id, { name: e.target.value })} />
            </label>
            <label>{t('budget.fringeRate')}
              <NumberBox className="budget-count" value={f.percent} min={0} label={t('budget.fringeRate')} onChange={(percent) => editFringe(f.id, { percent })} />
            </label>
            <label>{t('budget.cutoff')}
              <MoneyBox className="budget-rate" value={f.cutoff} min={0} label={t('budget.cutoff')} onChange={(cutoff) => editFringe(f.id, { cutoff })} />
            </label>
            <RemoveButton name={f.name} index={i} onClick={() => onChange((b) => removeCharge(b, 'fringes', f.id))} />
          </li>
        ))}
      </ul>
      <button type="button" className="budget-link" onClick={() => onChange((b) => ({ ...b, fringes: [...b.fringes, newBudgetFringe()] }))}>
        {t('budget.addFringe')}
      </button>
    </details>
  );
};

export const IncentiveList: React.FC<ListProps & { totals: IncentiveTotal[] }> = ({ budget, totals, onChange }) => {
  const { t } = useTranslation(['tools']);
  const money = useMoneyText();
  const edit = (id: string, patch: Partial<BudgetIncentive>) =>
    onChange((b) => ({ ...b, incentives: b.incentives.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
  return (
    <details className="budget-list">
      <summary>{t('budget.incentivesCount', { number: formatNumber(budget.incentives.length) })}</summary>
      <p className="budget-intro">{t('budget.incentivesIntro')}</p>
      <ul className="budget-lines">
        {totals.map(({ incentive: x, qualifying, amount }, i) => (
          <li key={x.id} className="budget-fields">
            <label className="budget-field-name">{t('budget.fringeName')}
              <input value={x.name} onChange={(e) => edit(x.id, { name: e.target.value })} />
            </label>
            <label>{t('budget.fringeRate')}
              <NumberBox className="budget-count" value={x.percent} min={0} label={t('budget.fringeRate')} onChange={(percent) => edit(x.id, { percent })} />
            </label>
            <label>{t('budget.incentiveCap')}
              <MoneyBox className="budget-rate" value={x.cap} min={0} label={t('budget.incentiveCap')} onChange={(cap) => edit(x.id, { cap })} />
            </label>
            <RemoveButton name={x.name} index={i} onClick={() => onChange((b) => removeCharge(b, 'incentives', x.id))} />
            <div className="budget-line-extras">
              <label>
                <input type="checkbox" checked={x.fringes} onChange={(e) => edit(x.id, { fringes: e.target.checked })} />{t('budget.incentiveFringes')}
              </label>
              <span>{t('budget.incentiveResult', { qualifying: money(qualifying, budget.currency), amount: money(amount, budget.currency) })}</span>
            </div>
          </li>
        ))}
      </ul>
      <button type="button" className="budget-link" onClick={() => onChange((b) => ({ ...b, incentives: [...b.incentives, newBudgetIncentive()] }))}>
        {t('budget.addIncentive')}
      </button>
    </details>
  );
};

export const CurrencyList: React.FC<ListProps & { currencies: ReadonlyArray<{ code: string; label: string }> }> = ({ budget, currencies, onChange }) => {
  const { t } = useTranslation(['tools', 'common']);
  const used = currenciesUsed(budget);
  const setRate = (code: string, rate: number) =>
    onChange((b) => ({ ...b, currencies: b.currencies.map((c) => (c.code === code ? { ...c, rate } : c)) }));
  const missing = used.filter((c) => !(c.rate > 0));
  return (
    <details className="budget-list">
      <summary>{t('budget.currenciesCount', { number: formatNumber(budget.currencies.length) })}</summary>
      <p className="budget-intro">{t('budget.currenciesIntro', { currency: budget.currency })}</p>
      <ul className="budget-lines">
        {budget.currencies.map((c: BudgetCurrency) => {
          const label = t('budget.exchangeLabel', { code: c.code, currency: budget.currency });
          const inUse = used.includes(c);
          return (
            <li key={c.code} className="budget-exchange">
              <span aria-hidden="true">1 {c.code} =</span>
              <NumberBox className="budget-rate" value={c.rate} min={0} label={label} onChange={(rate) => setRate(c.code, rate)} />
              <span aria-hidden="true">{budget.currency}</span>
              {inUse
                ? <span className="budget-note">{t('budget.currencyInUse')}</span>
                : <RemoveButton name={c.code} index={0} onClick={() => onChange((b) => ({ ...b, currencies: b.currencies.filter((x) => x.code !== c.code) }))} />}
            </li>
          );
        })}
      </ul>
      {missing.length > 0 && <p className="budget-message">{missing.map((c) => exchangeText(budget, c)).join(' ')}</p>}
      <select value="" aria-label={t('budget.addCurrency')} onChange={(e) => {
        const code = e.target.value;
        onChange((b) => ({ ...b, currencies: [...b.currencies, { code, rate: 0 }] }));
      }}>
        <option value="" disabled>{t('budget.addCurrency')}</option>
        {currencies.filter(({ code }) => code !== budget.currency && !budget.currencies.some((c) => c.code === code))
          .map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
      </select>
    </details>
  );
};

export const RateList: React.FC<{ currency: string }> = ({ currency }) => {
  const { t } = useTranslation(['tools']);
  const { rates, setRates } = useRateListStore();
  const [message, setMessage] = useState('');

  const importCsv = async () => {
    try {
      const [{ openFileBytes }, { parseCsv }] = await Promise.all([import('../utils/fileOps'), import('../utils/avImport')]);
      const file = await openFileBytes([{ name: 'CSV', extensions: ['csv', 'tsv', 'txt'] }]);
      if (!file) return;
      const text = csvText(file.content);
      const delimiter = csvDelimiter(text);
      const read = readRates(parseCsv(text, delimiter), currency, delimiter);
      if (!read || read.items.length === 0) {
        setMessage(t('budget.ratesNotFound', { file: file.name }));
        return;
      }
      setRates(mergeRates(useRateListStore.getState().rates, read.items));
      setMessage([
        t('budget.ratesAdded', { count: read.items.length }), ...(read.skipped > 0 ? [t('budget.ratesSkipped', { count: read.skipped })] : []),
      ].join(' '));
    } catch (err) {
      console.error('[budget] could not import the rate list', err);
      setMessage(t('budget.ratesFailed'));
    }
  };
  const saveCsv = async () => {
    try {
      const [{ saveFile }, { reportToCsv }] = await Promise.all([import('../utils/fileOps'), import('../utils/scriptReports')]);
      const table = rateTable(rates);
      await saveFile(reportToCsv(table), `${table.title}.csv`, [{ name: 'CSV', extensions: ['csv'] }]);
    } catch (err) {
      console.error('[budget] could not save the rate list', err);
      setMessage(t('reports.exportFailed', { message: err instanceof Error ? err.message : String(err) }));
    }
  };
  const clear = async () => {
    if (!(await confirmAction(t('budget.clearRatesConfirm')))) return;
    setRates([]);
    setMessage('');
  };

  return (
    <details className="budget-list">
      <summary>{t('budget.rateList', { number: formatNumber(rates.length) })}</summary>
      <p className="budget-intro">{t('budget.rateListIntro', { currency })}</p>
      <div className="budget-actions">
        <button type="button" className="budget-link" onClick={() => void importCsv()}>{t('budget.importRates')}</button>
        {rates.length > 0 && <button type="button" className="budget-link" onClick={() => void saveCsv()}>{t('reports.exportCsv')}</button>}
        {rates.length > 0 && <button type="button" className="budget-link" onClick={() => void clear()}>{t('budget.clearRates')}</button>}
      </div>
      <p className="budget-message" role="status">{message}</p>
    </details>
  );
};

/** As many rates as the picker lists at once; a longer list is searched. */
const SHOWN_RATES = 40;

/** Choosing a rate for a line of this account. */
export const RatePicker: React.FC<{ account: BudgetAccount; onPick: (item: RateItem) => void; onClose: () => void }> = ({ account, onPick, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const rates = useRateListStore((s) => s.rates);
  const money = useMoneyText();
  const [search, setSearch] = useState('');
  const found = useMemo(() => findRates(rates, search, { code: account.code, name: accountName(account) }), [rates, search, account]);
  const label = t('budget.pickRate');
  const box = useRef<HTMLDivElement>(null);
  // It opens at the foot of what is on screen, where the rates would be out of sight.
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest' }); }, []);
  return (
    <div ref={box} className="budget-picker" role="group" aria-label={label}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <div className="budget-actions">
        <input type="search" autoFocus value={search} placeholder={label} aria-label={label} onChange={(e) => setSearch(e.target.value)} />
        <button type="button" className="budget-link" onClick={onClose}>{t('common:cancel')}</button>
      </div>
      <ul className="budget-lines">
        {found.slice(0, SHOWN_RATES).map((r, i) => (
          <li key={i}>
            <button type="button" className="budget-account-head" onClick={() => onPick(r)}>
              <span className="budget-account-name">{r.name}{r.account && <span className="budget-note"> · {r.account}</span>}</span>
              <span className="budget-figure">{[money(r.rate, r.currency), ...(r.unit ? [t(`budget.unit.${r.unit}`)] : [])].join(' · ')}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="budget-message" role="status">
        {found.length === 0 ? t('budget.noRates') : found.length > SHOWN_RATES && t('budget.moreRates', { shown: formatNumber(SHOWN_RATES), number: formatNumber(found.length) })}
      </p>
    </div>
  );
};
