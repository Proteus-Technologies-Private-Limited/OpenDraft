/** Saving a report table as CSV or PDF, for the Reports dialog, the shooting schedule and call sheets, and other PDFs beside them. */
import type { ReportTable } from '../plugins/registry';
import { reportToCsv, reportToPdf } from './scriptReports';
import { sanitizeExportFilename } from './exportFilename';

// i18n-ignore: the file name is written to disk, so it stays as it always was
const fileBase = (scriptTitle: string, name: string) => `${sanitizeExportFilename(scriptTitle || 'Untitled')} - ${name}`;

/** Ask where to save the table and write it. False when the writer cancelled. */
export async function saveReport(table: ReportTable, kind: 'csv' | 'pdf', scriptTitle: string): Promise<boolean> {
  if (kind === 'pdf') return saveTablesPdf([table], sanitizeExportFilename(table.title), scriptTitle);
  const { saveFile } = await import('./fileOps');
  return !!await saveFile(reportToCsv(table), `${fileBase(scriptTitle, sanitizeExportFilename(table.title))}.csv`, [{ name: 'CSV', extensions: ['csv'] }]);
}

/** Ask where to save the tables, one after another, as a PDF called `name`. False when the writer cancelled. */
export async function saveTablesPdf(tables: ReportTable[], name: string, scriptTitle: string): Promise<boolean> {
  const [{ writerLanguage }, { tagPdfsOn }] = await Promise.all([import('./documentLanguage'), import('../stores/accessibilityStore')]);
  return savePdf(await reportToPdf(tables, scriptTitle, writerLanguage(null), tagPdfsOn()), name, scriptTitle);
}

/** Ask where to save a PDF called `name` and write it. False when the writer cancelled. */
export async function savePdf(bytes: Uint8Array, name: string, scriptTitle: string): Promise<boolean> {
  const { saveFile } = await import('./fileOps');
  return !!await saveFile(bytes, `${fileBase(scriptTitle, name)}.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]);
}
