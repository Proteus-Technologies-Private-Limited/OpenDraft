/**
 * What stays behind when a script leaves as a file: the budget when the writer
 * leaves it out, and the distribution list unless the writer includes it.
 * Backups, and a file the writer opened and saves back to, keep both.
 */
import { keepsBudgetPrivate, withoutPrivateBudget } from './budget';

const includesDistribution = (content: Record<string, unknown> | null | undefined): boolean => {
  const list = content?._distribution;
  return !!list && typeof list === 'object' && (list as { includeInExports?: unknown }).includeInExports === true;
};

/**
 * Saved script content as it goes into an exported file. For an older version
 * of a script, `current` is the script as it is now, whose choices apply.
 */
export function exportedContent<T extends Record<string, unknown>>(content: T, current: Record<string, unknown> | null = content): T {
  const out = withoutPrivateBudget(content, keepsBudgetPrivate(current) || keepsBudgetPrivate(content));
  if (!('_distribution' in out) || includesDistribution(current)) return out;
  const without = { ...out };
  delete without._distribution;
  return without;
}
