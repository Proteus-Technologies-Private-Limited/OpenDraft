/**
 * A format's length check (FormattingTemplate.lengthTarget): the page range a
 * script of that type is expected to fall in, and whether Script Health warns
 * when it doesn't. Off unless the writer turns it on in Edit Document Format;
 * a built-in format's range is only the starting value it offers.
 *
 * A range may also carry the wider one contests accept (looseMinPages and
 * looseMaxPages). Outside the target but inside that is the lighter warning.
 */
import type { PageRange } from '../stores/formattingTypes';

export const MAX_LENGTH_PAGES = 2000;

/** The range a format offers when it names none of its own. */
export const DEFAULT_LENGTH_RANGE: PageRange = { minPages: 90, maxPages: 120 };

export type LengthPresetId = 'halfHourSingleCam' | 'multiCam' | 'oneHourNetwork' | 'oneHourCable'
  | 'oneHourStreaming' | 'animation11' | 'animation22';

/**
 * Typical lengths a writer can pick in Edit Document Format. TV targets are the
 * 2026 ones; the loose ranges are what the Black List accepts (half-hour 20 to
 * 45, multi-cam 35 to 65, one-hour 45 to 75). Animation runs about 1.5 pages a
 * minute, so an 11-minute episode is about 15 to 18 pages and a 22-minute one
 * 30 to 36.
 */
export const LENGTH_PRESETS: readonly { id: LengthPresetId; range: PageRange }[] = [
  { id: 'halfHourSingleCam', range: { minPages: 28, maxPages: 34, looseMinPages: 20, looseMaxPages: 45 } },
  { id: 'multiCam', range: { minPages: 45, maxPages: 55, looseMinPages: 35, looseMaxPages: 65 } },
  { id: 'oneHourNetwork', range: { minPages: 52, maxPages: 60, looseMinPages: 45, looseMaxPages: 75 } },
  { id: 'oneHourCable', range: { minPages: 55, maxPages: 65, looseMinPages: 45, looseMaxPages: 75 } },
  { id: 'oneHourStreaming', range: { minPages: 48, maxPages: 58, looseMinPages: 45, looseMaxPages: 75 } },
  { id: 'animation11', range: { minPages: 15, maxPages: 18, looseMinPages: 12, looseMaxPages: 22 } },
  { id: 'animation22', range: { minPages: 30, maxPages: 36, looseMinPages: 20, looseMaxPages: 45 } },
];

/** A stored or typed length target, or undefined when it is unreadable. A loose range that
 *  does not hold the target is dropped and the target kept. */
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
  const looseMinPages = pages(r.looseMinPages);
  const looseMaxPages = pages(r.looseMaxPages);
  const loose = looseMinPages >= 0 && looseMinPages <= minPages && looseMaxPages >= maxPages && looseMaxPages <= MAX_LENGTH_PAGES;
  return {
    minPages, maxPages,
    ...(loose ? { looseMinPages, looseMaxPages } : {}),
    ...(r.enabled === true ? { enabled: true } : {}),
  };
}

/** Whether Script Health checks the length for this format. */
export function lengthCheckOn(range: PageRange | undefined): range is PageRange {
  return !!range && range.enabled === true;
}

/** Where a page count falls: inside the target, outside it but inside the loose range, or beyond both. */
export function lengthLevel(range: PageRange, pages: number): 'ok' | 'loose' | 'beyond' {
  if (pages >= range.minPages && pages <= range.maxPages) return 'ok';
  const hasLoose = range.looseMinPages !== undefined && range.looseMaxPages !== undefined;
  return hasLoose && pages >= range.looseMinPages! && pages <= range.looseMaxPages! ? 'loose' : 'beyond';
}
