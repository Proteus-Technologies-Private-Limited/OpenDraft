/** A saved script read as the reports read the open one, with its own settings. */
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_TAG_CATEGORIES, withBuiltInTagCategories, type CharacterProfile, type TagCategory, type TagItem } from '../stores/editorStore';
import type { ReportInput } from './scriptReports';
import { savedTimingOptions } from './scriptTiming';
import { normalizeBudget } from './budget';
import { normalizeShootLog } from './shootLog';
import { normalizeMusicCueSheet } from './musicCueSheet';
import { normalizeLineNotes } from './lineNotes';
import { normalizePromptBook } from './promptBook';
import { normalizeSchedule } from './shootingSchedule';

/** A value saved as such, or as JSON text, as some storage writes it. */
function savedValue(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return null; }
}
function savedList<T>(value: unknown): T[] {
  const list = savedValue(value);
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
    budget: normalizeBudget(savedValue(saved._budget)),
    shootLog: normalizeShootLog(saved._shootLog),
    musicCueSheet: normalizeMusicCueSheet(saved._musicCueSheet),
    lineNotes: normalizeLineNotes(saved._lineNotes),
    promptBook: normalizePromptBook(saved._promptBook),
  };
}
