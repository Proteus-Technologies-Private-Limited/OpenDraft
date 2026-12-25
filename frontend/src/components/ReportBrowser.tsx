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
import { isFigure, reportCellText, type ReportPart } from '../utils/scriptReports';
import { saveReport } from '../utils/reportExport';
import { showToast } from './Toast';
import { toLoadableUrl } from '../utils/imageAsset';

/** A row's picture in the preview, loaded the way the PDF loads it. */
const ReportThumb: React.FC<{ url: string | null | undefined }> = ({ url }) => {
  // The picture as a blob URL (the asset endpoint needs a token), let go when the row goes.
  const [loaded, setLoaded] = useState<{ url: string; src: string | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    let revoke = () => {};
    toLoadableUrl(url)
      .then((picture) => {
        if (cancelled) { picture?.revoke(); return; }
        revoke = picture?.revoke ?? revoke;
        setLoaded({ url, src: picture?.url ?? null });
      })
      .catch((err) => {
        console.warn('[reports] could not load a picture for the preview', err);
        if (!cancelled) setLoaded({ url, src: null });
      });
    return () => { cancelled = true; revoke(); };
  }, [url]);
  const src = loaded && loaded.url === url ? loaded.src : null;
  return <td className="reports-thumb">{src && <img src={src} alt="" />}</td>;
};

export interface ReportChoice {
  key: string;
  label: string;
  description?: string;
  /** The report, or only one of its parts. */
  build: (part?: string) => ReportTable | Promise<ReportTable>;
  /** The parts it can be narrowed to, such as each department's; offered in a list above it. */
  parts?: () => ReportPart[];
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

/** Rows drawn in the preview. The export always carries every row. */
const PREVIEW_ROWS = 300;

const ReportBrowser: React.FC<Props> = ({ title, choices, initial, sourceTitle, pending, notice, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const [selected, setSelected] = useState(initial);
  // The part chosen of each report that has parts, by the report's key; "" or none is all of it.
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [table, setTable] = useState<ReportTable | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const parts = useMemo(
    () => (pending ? [] : choices.find((c) => c.key === selected)?.parts?.() ?? []),
    [choices, selected, pending],
  );
  const part = parts.some((p) => p.id === chosen[selected]) ? chosen[selected] : '';

  useEffect(() => {
    const choice = choices.find((c) => c.key === selected);
    if (!choice || pending) return;
    let cancelled = false;
    setError(null);
    // A report can take a while to read; until then the one before it must not be exported in its place.
    setTable(null);
    Promise.resolve()
      .then(() => choice.build(part || undefined))
      .then((result) => { if (!cancelled) setTable(result); })
      .catch((err) => {
        console.error('[reports] could not build the report', err);
        if (!cancelled) {
          setTable(null);
          setError(t('reports.buildFailed', { message: err instanceof Error ? err.message : String(err) }));
        }
      });
    return () => { cancelled = true; };
  }, [choices, selected, part, pending, t]);

  const exportAs = async (kind: 'csv' | 'pdf') => {
    if (!table) return;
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
            {error && <p className="reports-error" role="alert">{error}</p>}
            {!pending && !table && !error && <p className="reports-summary" role="status">{t('common:loading')}</p>}
            {parts.length > 0 && (
              <label className="reports-part">
                <span>{t('reports.show')}</span>
                <select value={part} onChange={(e) => setChosen({ ...chosen, [selected]: e.target.value })}>
                  <option value="">{t('reports.everything')}</option>
                  {parts.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
              </label>
            )}
            {ready && (
              <>
                {table.summary && <p className="reports-summary">{table.summary}</p>}
                <div className="reports-table-wrap">
                  <table className="reports-table">
                    <thead>
                      <tr>
                        {table.rowImages && <th className="reports-thumb" aria-label={t('reports.picture')} />}
                        {table.columns.map((c, i) => <th key={i}>{c}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {table.rows.slice(0, PREVIEW_ROWS).map((row, r) => (
                        <tr key={r}>
                          {table.rowImages && <ReportThumb url={table.rowImages[r]} />}
                          {row.map((v, c) => <td key={c} className={isFigure(table, v) ? 'report-figure' : undefined}>{reportCellText(table, v)}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {table.rows.length === 0 && <p className="reports-empty">{t('reports.empty')}</p>}
                  {table.rows.length > PREVIEW_ROWS && (
                    <p className="reports-empty">{t('reports.previewLimit', { shown: PREVIEW_ROWS, total: table.rows.length })}</p>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:close')}</button>
          <button onClick={() => { void exportAs('csv'); }} disabled={!ready || busy}>{t('reports.exportCsv')}</button>
          <button className="dialog-primary" onClick={() => { void exportAs('pdf'); }} disabled={!ready || busy}>{t('reports.exportPdf')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default ReportBrowser;
