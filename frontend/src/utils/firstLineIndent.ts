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

/** Characters to an inch on the layout grid (pagination's FD_CPI). */
const GRID_CPI = 10.33;

export interface FirstLineIndentSource {
  /** First-line indent in inches, keyed by template element id. */
  firstLineIndent?: Record<string, number>;
  /** The elements' columns, which an indent never fills (maxFirstLineIndent). */
  rules?: Record<string, { leftIndent?: number; rightIndent?: number } | undefined>;
}

/** The deepest first-line indent a template keeps, in inches. */
export const MAX_FIRST_LINE_INDENT = 3;
const UNSAFE_IDS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Indents as they are stored: element id to inches, above 0 and at most
 * MAX_FIRST_LINE_INDENT; undefined when none is left. Anything malformed is
 * dropped, never refused, so a bad value cannot stop a template loading.
 */
export function cleanFirstLineIndents(raw: unknown): Record<string, number> | undefined {
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return undefined; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: Record<string, number> = {};
  for (const [id, inches] of Object.entries(value as Record<string, unknown>)) {
    if (!id || UNSAFE_IDS.has(id) || typeof inches !== 'number' || !Number.isFinite(inches)) continue;
    if (inches > 0) out[id] = Math.min(MAX_FIRST_LINE_INDENT, inches);
  }
  return Object.keys(out).length ? out : undefined;
}

/** Of an element's first line, what an indent always leaves for its text, in inches. */
const MIN_FIRST_LINE_TEXT = 1;

/** The deepest first-line indent an element of this width takes, in inches. */
export function maxFirstLineIndent(rule: { leftIndent?: number; rightIndent?: number }): number {
  const width = (rule.rightIndent ?? NaN) - (rule.leftIndent ?? NaN);
  return Number.isFinite(width) ? Math.max(0, Math.min(MAX_FIRST_LINE_INDENT, width - MIN_FIRST_LINE_TEXT)) : MAX_FIRST_LINE_INDENT;
}

/**
 * The indent for one element, in inches (0 for none), kept within the element
 * when the source has its rule, so the first line always holds some text.
 */
export function firstLineIndentIn(source: FirstLineIndentSource | null | undefined, elementId: string): number {
  const value = source?.firstLineIndent?.[elementId];
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  const rule = source?.rules && Object.hasOwn(source.rules, elementId) ? source.rules[elementId] : undefined;
  return rule ? Math.min(value, maxFirstLineIndent(rule)) : value;
}

/** Every indent as firstLineIndentIn reads it, for a copy that no longer carries the rules. */
export function fittedFirstLineIndents(source: FirstLineIndentSource): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of Object.keys(source.firstLineIndent ?? {})) {
    const inches = firstLineIndentIn(source, id);
    if (inches > 0) out[id] = inches;
  }
  return out;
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
