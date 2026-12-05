/**
 * A reading copy: the pages as a reader should see them, without the
 * writer's working marks — no scene or element numbers, revision marks,
 * coloured revised pages, text colours or printed notes; the title page
 * included. Layered over a script's own PDF options.
 */
import type { PDFExportOptions } from './pdfExporter';

export const READING_COPY: PDFExportOptions = {
  sceneNumbersVisible: false,
  elementNumbersVisible: false,
  includeTitlePage: true,
  showRevisionMarks: false,
  colorRevisedPages: false,
  revisionColor: '',
  textColors: false,
  footnotes: null,
  pageLabels: null,
};

/** A name laid across every page, light enough to read the script through. */
export function recipientWatermark(text: string): PDFExportOptions['watermark'] {
  const name = text.trim();
  return name ? { text: name, opacity: 0.15, style: 'diagonal' } : null;
}
