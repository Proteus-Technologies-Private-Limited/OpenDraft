/** A report's table on screen: the preview in Reports, and in dialogs that show one of their own. */
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ReportTable } from '../plugins/registry';
import { barShare, isFigure, reportCellText } from '../utils/scriptReports';
import { useBudgetAmountsStore } from '../stores/budgetAmountsStore';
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

/** A cell's text, with a bar as long as its figure where the table asks for one (ReportTable.barColumn). */
export const ReportCell: React.FC<{ table: ReportTable; value: string | number; column: number; hideMoney: boolean }> = ({ table, value, column, hideMoney }) => {
  const share = barShare(table, value, column);
  const text = reportCellText(table, value, hideMoney);
  if (share === null) return text;
  return (
    <span className="report-bar">
      <span className="report-bar-track" aria-hidden="true"><span style={{ width: `${share * 100}%` }} /></span>
      <span>{text}</span>
    </span>
  );
};

/** Rows drawn in the preview. The export always carries every row. */
const PREVIEW_ROWS = 300;
/** The longest name or number of a row kept on one line. */
const LEAD_LENGTH = 28;

export const ReportTableView: React.FC<{ table: ReportTable }> = ({ table }) => {
  const { t } = useTranslation(['tools']);
  const hideMoney = useBudgetAmountsStore((s) => s.hidden);
  // A column of figures has its heading over them.
  const figures = table.columns.map((_, i) => table.rows.length > 0 && isFigure(table, table.rows[0][i]));
  const cellClass = (value: string | number, column: number) => {
    if (isFigure(table, value)) return 'report-figure';
    // Beside many columns, what names a row would be squeezed to a word a line.
    return column < (table.repeatColumns ?? 0) && String(value).length <= LEAD_LENGTH ? 'reports-lead' : undefined;
  };
  return (
    <div className="reports-table-wrap">
      <table className="reports-table">
        <thead>
          <tr>
            {table.rowImages && <th className="reports-thumb" aria-label={t('reports.picture')} />}
            {table.columns.map((c, i) => <th key={i} className={figures[i] ? 'report-figure' : undefined}>{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {table.rows.slice(0, PREVIEW_ROWS).map((row, r) => (
            <tr key={r}>
              {table.rowImages && <ReportThumb url={table.rowImages[r]} />}
              {row.map((v, c) => <td key={c} className={cellClass(v, c)}><ReportCell table={table} value={v} column={c} hideMoney={hideMoney} /></td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {table.rows.length === 0 && <p className="reports-empty">{t('reports.empty')}</p>}
      {table.rows.length > PREVIEW_ROWS && (
        <p className="reports-empty">{t('reports.previewLimit', { shown: PREVIEW_ROWS, total: table.rows.length })}</p>
      )}
    </div>
  );
};
