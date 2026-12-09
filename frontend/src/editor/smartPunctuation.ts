/**
 * Smart punctuation as you type (Settings → Editing): curly quotes and
 * apostrophes, and an em dash for two hyphens. Off by default, since many
 * writers keep straight quotes in a Courier script.
 */

/**
 * Before an opening quote: the start of a line, a space, or an opening bracket
 * or quote. Not a dash: a line broken off — "Wait—" — closes the quote.
 */
const OPENS_AFTER = /(^|[\s([{/“‘])$/u;

/**
 * What to put in for a typed character, given the text before it on the
 * line: the text and how many characters before the cursor it replaces.
 * Null leaves the character as typed.
 */
export function smartPunctuation(before: string, typed: string): { text: string; replace: number } | null {
  if (typed === '"') return { text: OPENS_AFTER.test(before) ? '“' : '”', replace: 0 };
  if (typed === "'") return { text: OPENS_AFTER.test(before) ? '‘' : '’', replace: 0 };
  // A third hyphen after the dash is left alone, so "---" can still be typed as a dash and a hyphen.
  if (typed === '-' && before.endsWith('-') && !before.endsWith('--')) return { text: '—', replace: 1 };
  return null;
}
