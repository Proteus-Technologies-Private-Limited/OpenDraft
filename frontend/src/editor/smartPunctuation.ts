/**
 * Smart punctuation as you type (Settings → Editing): curly quotes and
 * apostrophes, and an em dash for two hyphens. Off by default, since many
 * writers keep straight quotes in a Courier script.
 */

/**
 * Before an opening quote: the start of a line, a space or line break, or an
 * opening bracket or quote.
 */
const OPENS_AFTER = /(^|[\s([{/“‘])$/u;

/**
 * After a dash a double quote can go either way: "Wait—" breaks a line off and
 * closes it, while —"Stop." starts one. It opens unless one is already open on
 * the line. Single quotes are not counted: an apostrophe is the same mark as a
 * closing one, so after a dash a single quote always closes.
 */
function opensDouble(before: string): boolean {
  if (OPENS_AFTER.test(before)) return true;
  return /[—–]$/u.test(before) && before.lastIndexOf('“') <= before.lastIndexOf('”');
}

/**
 * What to put in for a typed character, given the text before it on the
 * line (a line break as "\n"): the text and how many characters before the
 * cursor it replaces. Null leaves the character as typed.
 */
export function smartPunctuation(before: string, typed: string): { text: string; replace: number } | null {
  if (typed === '"') return { text: opensDouble(before) ? '“' : '”', replace: 0 };
  if (typed === "'") return { text: OPENS_AFTER.test(before) ? '‘' : '’', replace: 0 };
  // A third hyphen after the dash is left alone, so "---" can still be typed as a dash and a hyphen.
  if (typed === '-' && before.endsWith('-') && !before.endsWith('--')) return { text: '—', replace: 1 };
  return null;
}
