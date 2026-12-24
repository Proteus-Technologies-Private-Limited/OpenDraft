/** A saved script read as the reports read the open one, with its own settings. */
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_TAG_CATEGORIES, withBuiltInTagCategories, type CharacterProfile, type TagCategory, type TagItem } from '../stores/editorStore';
import type { ReportInput } from './scriptReports';
import { savedTimingOptions } from './scriptTiming';
import { normalizeBudget } from './budget';
import { normalizeSchedule } from './shootingSchedule';

/** A list saved as such, or as JSON text, as some storage writes it. */
function savedList<T>(value: unknown): T[] {
  let list = value;
  if (typeof value === 'string') {
    try { list = JSON.parse(value); } catch { list = null; }
  }
  return Array.isArray(list) ? list as T[] : [];
}

export function savedReportInput(content: Record<string, unknown> | null | undefined): ReportInput {
  const saved = content ?? { type: 'doc', content: [] };
  const categories = savedList<TagCategory>(saved._tagCategories);
  return {
    doc: saved as JSONContent,
    characterProfiles: savedList<CharacterProfile>(saved._characterProfiles),
    tags: savedList<TagItem>(saved._tags),
    tagCategories: categories.length ? withBuiltInTagCategories(categories) : DEFAULT_TAG_CATEGORIES,
    timing: savedTimingOptions(saved),
    shootingSchedule: normalizeSchedule(savedList(saved._shootingSchedule)),
    budget: normalizeBudget(saved._budget),
  };
}
