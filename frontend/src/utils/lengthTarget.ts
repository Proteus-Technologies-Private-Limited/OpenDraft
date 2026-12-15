/**
 * A format's length check (FormattingTemplate.lengthTarget): the page range a
 * script of that type is expected to fall in, and whether Script Health warns
 * when it doesn't. Off unless the writer turns it on in Edit Document Format;
 * a built-in format's range is only the starting value it offers.
 */
import type { PageRange } from '../stores/formattingTypes';

export const MAX_LENGTH_PAGES = 2000;

/** The range a format offers when it names none of its own. */
export const DEFAULT_LENGTH_RANGE: PageRange = { minPages: 90, maxPages: 120 };

/** A stored or typed length target, or undefined when it is unreadable. */
export function cleanLengthTarget(raw: unknown): PageRange | undefined {
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return undefined; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const r = value as Record<string, unknown>;
  const pages = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : NaN);
  const minPages = pages(r.minPages);
  const maxPages = pages(r.maxPages);
  if (!(minPages >= 0) || !(maxPages >= minPages) || maxPages > MAX_LENGTH_PAGES) return undefined;
  return { minPages, maxPages, ...(r.enabled === true ? { enabled: true } : {}) };
}

/** Whether Script Health checks the length for this format. */
export function lengthCheckOn(range: PageRange | undefined): range is PageRange {
  return !!range && range.enabled === true;
}
