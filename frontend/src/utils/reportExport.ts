/** Saving a report table as CSV or PDF, for the Reports dialog, the shooting schedule and call sheets, and other PDFs beside them. */
import type { ReportTable } from '../plugins/registry';
import type { PdfCopy } from './pdfCopies';
import type { PdfSecurity } from './pdfSecurity';
import { reportToCsv, reportToPdf } from './scriptReports';
import { sanitizeExportFilename, uniqueExportFilename } from './exportFilename';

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
  return savePdf(await tablesPdf(tables, scriptTitle), name, scriptTitle);
}

async function tablesPdf(tables: ReportTable[], scriptTitle: string): Promise<Uint8Array> {
  const [{ writerLanguage }, { tagPdfsOn }] = await Promise.all([import('./documentLanguage'), import('../stores/accessibilityStore')]);
  return reportToPdf(tables, scriptTitle, writerLanguage(null), tagPdfsOn());
}

/**
 * Ask where to save the table as a watermarked or locked PDF: one file, or one
 * per recipient together in a .zip. False when the writer cancelled.
 */
export async function saveReportCopies(
  table: ReportTable, { copies, security }: { copies: PdfCopy[]; security: PdfSecurity | null }, scriptTitle: string,
): Promise<boolean> {
  const { stampOriginalPdf } = await import('./pdfWatermark');
  const pdf = await tablesPdf([table], scriptTitle);
  const render = (watermark: PdfCopy['watermark']) => stampOriginalPdf(pdf, { watermark, security });
  const name = sanitizeExportFilename(table.title);
  if (copies.length === 1) {
    const [{ watermark, recipient }] = copies;
    return savePdf(await render(watermark), recipient ? `${name} - ${sanitizeExportFilename(recipient)}` : name, scriptTitle);
  }
  const [{ zipPdfCopies }, { saveFile }] = await Promise.all([import('./pdfCopies'), import('./fileOps')]);
  const zip = await zipPdfCopies(copies, fileBase(scriptTitle, name), render);
  return !!await saveFile(zip, `${fileBase(scriptTitle, `${name} - Watermarked`)}.zip`, [{ name: 'ZIP', extensions: ['zip'] }]);
}

/** Ask where to save a .zip called `name` with a PDF for each of these people. False when the writer cancelled. */
export async function saveTablesZip(files: { person: string; table: ReportTable }[], name: string, scriptTitle: string): Promise<boolean> {
  const [{ default: JSZip }, { saveFile }] = await Promise.all([import('jszip'), import('./fileOps')]);
  const zip = new JSZip();
  const used = new Set<string>();
  // Two people with the same name must not overwrite each other.
  for (const { person, table } of files) zip.file(`${uniqueExportFilename(`${fileBase(scriptTitle, name)} - ${person}`, used)}.pdf`, await tablesPdf([table], scriptTitle));
  return !!await saveFile(await zip.generateAsync({ type: 'uint8array' }), `${fileBase(scriptTitle, name)}.zip`, [{ name: 'ZIP', extensions: ['zip'] }]);
}

/** Ask where to save a PDF called `name` and write it. False when the writer cancelled. */
export async function savePdf(bytes: Uint8Array, name: string, scriptTitle: string): Promise<boolean> {
  const { saveFile } = await import('./fileOps');
  return !!await saveFile(bytes, `${fileBase(scriptTitle, name)}.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]);
}
