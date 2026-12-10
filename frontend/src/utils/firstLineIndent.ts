/**
 * First-line indents: a paragraph whose first line starts further in than the
 * rest, as prose is set in a manuscript.
 *
 * The page is laid out on a character grid (utils/wrapText), and that grid
 * already keeps the leading spaces of a block as an indent on its first line —
 * it is how General keeps the indentation a writer types. So an indent is
 * measured and drawn as that many leading spaces, added where a block is laid
 * out and never stored in its text: the editor's page breaks, the PDF and the
 * page count all see the same columns, while the document, the exports that
 * carry text (Fountain, FDX, plain text) and the clipboard see none of them.
 *
 * Only the first line of a paragraph is indented, so the continuation of a
 * paragraph split across pages starts at the margin, as in print.
 */
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';

/** Characters to an inch on the layout grid (pagination's FD_CPI). */
const GRID_CPI = 10.33;

export interface FirstLineIndentSource {
  /** First-line indent in inches, keyed by template element id. */
  firstLineIndent?: Record<string, number>;
}

/** The indent for one element, in inches (0 for none). */
export function firstLineIndentIn(source: FirstLineIndentSource | null | undefined, elementId: string): number {
  const value = source?.firstLineIndent?.[elementId];
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/** The indent in grid columns at a font scale, for measuring and drawing. */
export function firstLineColumns(
  source: FirstLineIndentSource | null | undefined, elementId: string, scale = 1,
): number {
  const inches = firstLineIndentIn(source, elementId);
  return inches > 0 ? Math.max(1, Math.round((inches * GRID_CPI) / scale)) : 0;
}

/** Text as it is measured: the indent as leading spaces. */
export function withFirstLineIndent(text: string, columns: number): string {
  return columns > 0 ? ' '.repeat(columns) + text : text;
}

/** The active template's indents, for code that lays out the open script. */
export function activeFirstLineIndents(): FirstLineIndentSource | null {
  try {
    return useFormattingTemplateStore.getState().getActiveTemplate();
  } catch (err) {
    console.warn('[firstLineIndent] could not read the template, using none', err);
    return null;
  }
}
