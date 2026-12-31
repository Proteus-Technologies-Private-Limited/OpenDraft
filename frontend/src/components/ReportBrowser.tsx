/**
 * A list of reports, the chosen one previewed as a table, and its export to
 * CSV — for a spreadsheet or a scheduling program — or to a PDF to hand
 * round. Shared by a script's Reports (ReportsDialog) and a project's Series
 * Reports (SeriesReportsDialog); each says which reports it offers.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import type { ReportTable } from '../plugins/registry';
import type { ReportPart } from '../utils/scriptReports';
import { AmountsHiddenNote, HideAmountsButton } from './BudgetAmounts';
import { ReportTableView } from './ReportTableView';
import { saveReport } from '../utils/reportExport';
import { showToast } from './Toast';

export interface ReportChoice {
  key: string;
  label: string;
  description?: string;
  /** The report, or only one of its parts. */
  build: (part?: string) => ReportTable | Promise<ReportTable>;
  /** The parts it can be narrowed to, such as each department's; offered in a list above it. */
  parts?: () => ReportPart[];
  /** What that list calls the report itself; left out, "Everything". */
  whole?: string;
  /** Shown above the preview while this report is chosen: what it asks the writer. */
  controls?: React.ReactNode;
}

interface Props {
  title: string;
  choices: ReportChoice[];
  /** The report shown first. */
  initial: string;
  /** What the export names its file and prints under the title: the script, or the project. */
  sourceTitle: string;
  /** While set, the reports cannot be built yet and this says why (reading the scripts). */
  pending?: string;
  /** Said above the preview, such as what was left out. */
  notice?: string;
  onClose: () => void;
}

const ReportBrowser: React.FC<Props> = ({ title, choices, initial, sourceTitle, pending, notice, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const [selected, setSelected] = useState(initial);
  // The part chosen of each report that has parts, by the report's key; "" or none is all of it.
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [built, setBuilt] = useState<{ choice: ReportChoice; part: string; table: ReportTable } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const parts = useMemo(() => {
    if (pending) return [];
    try {
      return choices.find((c) => c.key === selected)?.parts?.() ?? [];
    } catch (err) {
      // Building the report meets the same trouble, and says so in place of the table.
      console.warn('[reports] could not list the parts of the report', err);
      return [];
    }
  }, [choices, selected, pending]);
  const part = parts.some((p) => p.id === chosen[selected]) ? chosen[selected] : '';

  const choice = choices.find((c) => c.key === selected);
  // A report still being rebuilt keeps its last table in view, but it cannot be exported until it is
  // ready, and the table of another report, or of another part of it, never stands in for it.
  const table = built && built.choice.key === selected && built.part === part ? built.table : null;
  const current = !!table && built?.choice === choice;

  useEffect(() => {
    if (!choice || pending) return;
    let cancelled = false;
    setError(null);
    Promise.resolve()
      .then(() => choice.build(part || undefined))
      .then((result) => { if (!cancelled) setBuilt({ choice, part, table: result }); })
      .catch((err) => {
        console.error('[reports] could not build the report', err);
        if (!cancelled) {
          setBuilt(null);
          setError(t('reports.buildFailed', { message: err instanceof Error ? err.message : String(err) }));
        }
      });
    return () => { cancelled = true; };
  }, [choice, part, pending, t]);

  const exportAs = async (kind: 'csv' | 'pdf') => {
    if (!table || !current) return;
    setBusy(true);
    try {
      const saved = await saveReport(table, kind, sourceTitle);
      if (saved) showToast(t('reports.exported', { title: table.title }), 'success');
    } catch (err) {
      console.error('[reports] export failed', err);
      showToast(t('reports.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const ready = !pending && table;
  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box reports-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="reports-dialog-title"
      >
        <div className="dialog-header" id="reports-dialog-title">{title}</div>
        <div className="dialog-body reports-body">
          <ul className="reports-list" role="listbox" aria-label={t('reports.listLabel')}>
            {choices.map((c) => (
              <li
                key={c.key}
                role="option"
                aria-selected={c.key === selected}
                tabIndex={c.key === selected ? 0 : -1}
                className={c.key === selected ? 'selected' : ''}
                onClick={() => setSelected(c.key)}
                onKeyDown={event => {
                  const index = choices.indexOf(c);
                  const next = event.key === 'ArrowDown' ? (index + 1) % choices.length
                    : event.key === 'ArrowUp' ? (index + choices.length - 1) % choices.length
                    : event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1
                    : event.key === 'Enter' || event.key === ' ' ? index : -1;
                  if (next >= 0) {
                    event.preventDefault();
                    setSelected(choices[next].key);
                    event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="option"]')[next]?.focus();
                  }
                }}
              >
                <span className="reports-list-label">{c.label}</span>
                {c.description && <span className="reports-list-desc">{c.description}</span>}
              </li>
            ))}
          </ul>
          <div className="reports-preview">
            {pending && <p className="reports-summary" role="status">{pending}</p>}
            {!pending && notice && <p className="reports-error">{notice}</p>}
            {!pending && choice?.controls}
            {error && <p className="reports-error" role="alert">{error}</p>}
            {parts.length > 0 && (
              <label className="reports-part">
                <span>{t('reports.show')}</span>
                <select value={part} onChange={(e) => setChosen({ ...chosen, [selected]: e.target.value })}>
                  <option value="">{choice?.whole ?? t('reports.everything')}</option>
                  {parts.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
              </label>
            )}
            {!pending && !error && !table && <p className="reports-summary" role="status">{t('reports.building')}</p>}
            {ready && (
              <>
                {table.summary && <p className="reports-summary">{table.summary}</p>}
                {table.money && <div className="budget-amounts"><HideAmountsButton /><AmountsHiddenNote /></div>}
                <ReportTableView table={table} />
                {!!table.notes?.length && (
                  <div className="reports-notes">{table.notes.map((note, i) => <p key={i}>{note}</p>)}</div>
                )}
              </>
            )}
          </div>
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:close')}</button>
          <button onClick={() => { void exportAs('csv'); }} disabled={!ready || !current || busy}>{t('reports.exportCsv')}</button>
          <button className="dialog-primary" onClick={() => { void exportAs('pdf'); }} disabled={!ready || !current || busy}>{t('reports.exportPdf')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default ReportBrowser;
