/** Saving a report table as CSV or PDF, for the Reports dialog and the shooting schedule. */
import type { ReportTable } from '../plugins/registry';
import { reportToCsv, reportToPdf } from './scriptReports';
import { sanitizeExportFilename } from './exportFilename';

/** Ask where to save the table and write it. False when the writer cancelled. */
export async function saveReport(table: ReportTable, kind: 'csv' | 'pdf', scriptTitle: string): Promise<boolean> {
  const { saveFile } = await import('./fileOps');
  // i18n-ignore: the file name is written to disk, so it stays as it always was
  const base = `${sanitizeExportFilename(scriptTitle || 'Untitled')} - ${table.title}`;
  return kind === 'csv'
    ? !!await saveFile(reportToCsv(table), `${base}.csv`, [{ name: 'CSV', extensions: ['csv'] }])
    : !!await saveFile(await reportToPdf(table, scriptTitle), `${base}.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]);
}
