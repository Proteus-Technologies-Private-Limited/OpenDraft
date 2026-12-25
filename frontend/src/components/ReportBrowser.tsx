/**
 * A list of reports, the chosen one previewed as a table, and its export to
 * CSV — for a spreadsheet or a scheduling program — or to a PDF to hand
 * round. Shared by a script's Reports (ReportsDialog) and a project's Series
 * Reports (SeriesReportsDialog); each says which reports it offers.
 */
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import type { ReportTable } from '../plugins/registry';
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
  build: () => ReportTable | Promise<ReportTable>;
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

/** Rows drawn in the preview. The export always carries every row. */
const PREVIEW_ROWS = 300;

const ReportBrowser: React.FC<Props> = ({ title, choices, initial, sourceTitle, pending, notice, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const [selected, setSelected] = useState(initial);
  const [built, setBuilt] = useState<{ choice: ReportChoice; table: ReportTable } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const choice = choices.find((c) => c.key === selected);
  // A report still being rebuilt keeps its last table in view, but another report's never stands in for it.
  const table = built && built.choice.key === selected ? built.table : null;
  const current = !!built && built.choice === choice;

  useEffect(() => {
    if (!choice || pending) return;
    let cancelled = false;
    setError(null);
    Promise.resolve()
      .then(() => choice.build())
      .then((result) => { if (!cancelled) setBuilt({ choice, table: result }); })
      .catch((err) => {
        console.error('[reports] could not build the report', err);
        if (!cancelled) {
          setBuilt(null);
          setError(t('reports.buildFailed', { message: err instanceof Error ? err.message : String(err) }));
        }
      });
    return () => { cancelled = true; };
  }, [choice, pending, t]);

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
            {!pending && !error && !table && <p className="reports-summary" role="status">{t('reports.building')}</p>}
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
                          {row.map((v, c) => <td key={c}>{String(v ?? '')}</td>)}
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
          <button onClick={() => { void exportAs('csv'); }} disabled={!ready || !current || busy}>{t('reports.exportCsv')}</button>
          <button className="dialog-primary" onClick={() => { void exportAs('pdf'); }} disabled={!ready || !current || busy}>{t('reports.exportPdf')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default ReportBrowser;
