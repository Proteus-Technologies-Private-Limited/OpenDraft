/**
 * What stays behind when a script leaves as a file: the budget when the writer
 * leaves it out, the distribution list, rights record and line notes unless the
 * writer includes them, and the self-check and the lock on the script's words
 * always. Backups, and a file the writer
 * opened and saves back to, keep them all.
 */
import { keepsBudgetPrivate, withoutPrivateBudget } from './budget';
import { exportedPluginData, hasPluginData, normalizePluginData, PLUGIN_DATA_KEY, WORDS_LOCK_KEY } from './pluginData';

/** Script keys that only go into an exported file when they say so themselves. The self-check never does. */
const LEFT_OUT = ['_distribution', '_rights', '_selfCheck', '_lineNotes'] as const;

const isIncluded = (content: Record<string, unknown> | null | undefined, key: string): boolean => {
  const saved = content?.[key];
  return !!saved && typeof saved === 'object' && (saved as { includeInExports?: unknown }).includeInExports === true;
};

/**
 * Saved script content as it goes into an exported file. For an older version
 * of a script, `current` is the script as it is now, whose choices apply.
 */
export function exportedContent<T extends Record<string, unknown>>(content: T, current: Record<string, unknown> | null = content): T {
  const out = withoutPrivateBudget(content, keepsBudgetPrivate(current) || keepsBudgetPrivate(content));
  const leave = LEFT_OUT.filter((key) => key in out && !isIncluded(current, key));
  const pluginData = PLUGIN_DATA_KEY in out ? normalizePluginData(out[PLUGIN_DATA_KEY]) : {};
  const locked = WORDS_LOCK_KEY in pluginData;
  if (!leave.length && !locked) return out;
  const without: Record<string, unknown> = { ...out };
  if (locked) {
    const kept = exportedPluginData(pluginData);
    if (hasPluginData(kept)) without[PLUGIN_DATA_KEY] = kept;
    else delete without[PLUGIN_DATA_KEY];
  }
  for (const key of leave) delete without[key];
  return without as T;
}
