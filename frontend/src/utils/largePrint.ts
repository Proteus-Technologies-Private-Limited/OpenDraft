/**
 * Large print: a script or sides for a reader with low vision, following
 * RNIB's clear print guidance — 18 point type in a plain sans-serif face,
 * black on white, one page to a sheet.
 *
 * The page stays the page the script is set on, with the same margins and
 * indents: only the type grows, so lines wrap sooner and the script runs to
 * more pages (utils/fontScale lays both the editor and the PDF out at the
 * larger size). Pages are therefore numbered afresh: a locked page's label
 * belongs to the standard layout, not to this one.
 */
import type { PageLayout } from '../stores/editorStore';
import type { PDFExportOptions } from './pdfExporter';
import { scriptFontSize } from './fontScale';

/** RNIB's large print size: 16 to 18 point; the larger one. */
export const LARGE_PRINT_PT = 18;
/** A plain sans-serif, as clear print asks for (drawn in Helvetica). */
export const LARGE_PRINT_FONT = 'Arial';

/** The layout at large print: the script's own size when that is larger already. */
export function largePrintLayout(layout: PageLayout): PageLayout {
  return { ...layout, fontSize: Math.max(scriptFontSize(layout), LARGE_PRINT_PT) };
}

/**
 * Export options for large print. The writer's own colours give way to black
 * on white; an actor's highlighted lines stay, being what the copy is for.
 * Pages are never shrunk two or more to a sheet.
 */
export function largePrintOptions(options: PDFExportOptions): PDFExportOptions {
  return {
    ...options,
    documentFont: LARGE_PRINT_FONT,
    textColors: false,
    pageLabels: null,
    sheet: null,
    ...(options.pageSelection ? { pageSelection: { ...options.pageSelection, twoUp: false } } : {}),
  };
}

/** Layout and options together, or both unchanged when large print is off. */
export function withLargePrint(largePrint: boolean, layout: PageLayout, options: PDFExportOptions): [PageLayout, PDFExportOptions] {
  return largePrint ? [largePrintLayout(layout), largePrintOptions(options)] : [layout, options];
}
