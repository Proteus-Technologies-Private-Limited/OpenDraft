/**
 * The parts of a format that live outside its element rules and have no
 * storage column of their own: the starting outline, page settings, page time,
 * per-element line spacing, title page and picker labels.
 *
 * They were kept in memory but never stored, so the writer's own template lost
 * its acts and header the next time the app started. Every storage now keeps
 * them: SQLite as one JSON column, the backend as fields of the template file.
 */
import { createDefaultRule, type FormattingTemplate } from '../stores/formattingTypes';
import { parseTemplateSnapshot } from './templateSnapshot';

export const TEMPLATE_DETAIL_KEYS = [
  'pageLayout', 'starterDocument', 'pageTimeSeconds', 'lineHeightMultiplier', 'sceneNumbers', 'forSeries',
  'titlePageFields', 'titlePageLayout', 'scriptTypeGroup', 'scriptTypeTagline',
] as const satisfies readonly (keyof FormattingTemplate)[];

export type TemplateDetails = Pick<FormattingTemplate, (typeof TEMPLATE_DETAIL_KEYS)[number]>;

/** The details `source` has; the rest are left out, so JSON storage round-trips unchanged. */
export function templateDetails(source: Partial<FormattingTemplate>): TemplateDetails {
  return Object.fromEntries(TEMPLATE_DETAIL_KEYS
    .map((key) => [key, source[key]] as const)
    .filter(([, value]) => value !== undefined && value !== null && value !== '' && value !== false
      && !(Array.isArray(value) && value.length === 0))) as TemplateDetails;
}

/** Details for a storage column; NULL when there are none. */
export function serializeTemplateDetails(source: Partial<FormattingTemplate>): string | null {
  const details = templateDetails(source);
  return Object.keys(details).length ? JSON.stringify(details) : null;
}

/** Details back from storage, checked as a script's own format is. A damaged one costs itself, not the template. */
export function parseTemplateDetails(raw: unknown, rules: FormattingTemplate['rules']): TemplateDetails {
  if (typeof raw !== 'string' || !raw) return {};
  let details: TemplateDetails;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    details = templateDetails(value as Partial<FormattingTemplate>);
  } catch {
    return {};
  }
  const id = 'stored';
  // The rules only name the elements an outline may use.
  const named = Object.fromEntries(Object.keys(rules).map((key) => [key, createDefaultRule(key, key, true)]));
  const readable = Object.entries(details).filter(([key, value]) =>
    parseTemplateSnapshot({ id, name: id, mode: 'override', rules: named, [key]: value }, id) !== null);
  return Object.fromEntries(readable) as TemplateDetails;
}
