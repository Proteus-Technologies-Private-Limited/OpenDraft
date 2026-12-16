import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';
import type {
  FormattingElementRule,
  FormattingTemplate,
} from '../stores/formattingTypes';
import type { ImportedLineSpacing } from './lineSpacing';
/** What an imported file's formatting may carry besides patches to the built-in elements. */
export interface ImportedFormatOptions {
  // i18n-ignore: stored as the format's name, as the file's own app would call it
  /** The format's name. Default: 'Imported Fade In formatting'. */
  name?: string;
  /** The file's own elements, whole, by id. */
  customRules?: Record<string, FormattingElementRule>;
  /** Elements that start a new page, added to Industry Standard's. */
  forceBreakBefore?: string[];
  /** Per-element line spacing, over Industry Standard's. */
  lineHeightMultiplier?: Record<string, number>;
}

/** Industry Standard with an imported file's formatting over it, as the script's own format. */
export function importedFormat(
  rules: Record<string, Partial<FormattingElementRule>>,
  options: ImportedFormatOptions = {},
): FormattingTemplate {
  const id = `osf-import:${crypto.randomUUID()}`;
  const merged = structuredClone(INDUSTRY_STANDARD_TEMPLATE.rules);
  for (const [type, patch] of Object.entries(rules))
    if (merged[type]) merged[type] = { ...merged[type], ...patch };
  for (const [type, rule] of Object.entries(options.customRules ?? {}))
    if (!merged[type]) merged[type] = rule;
  const breaks = [...new Set([...(INDUSTRY_STANDARD_TEMPLATE.forceBreakBefore ?? []), ...(options.forceBreakBefore ?? [])])];
  const spacing = { ...INDUSTRY_STANDARD_TEMPLATE.lineHeightMultiplier, ...options.lineHeightMultiplier };
  // An imported file may be a feature or a TV episode, so it claims no length target.
  const base: FormattingTemplate = { ...INDUSTRY_STANDARD_TEMPLATE };
  delete base.lengthTarget;
  return {
    ...base,
    id,
    // i18n-ignore: stored as the format's name
    name: options.name ?? 'Imported Fade In formatting',
    category: 'user',
    rules: merged,
    ...(breaks.length ? { forceBreakBefore: breaks } : {}),
    ...(Object.keys(spacing).length ? { lineHeightMultiplier: spacing } : {}),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}
export function restoreImportedFormat(value: unknown): void {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return;
    }
  }
  if (!value || typeof value !== 'object') return;
  const template = value as FormattingTemplate;
  if (
    typeof template.id !== 'string' ||
    !template.id.startsWith('osf-import:') ||
    !template.rules ||
    typeof template.rules !== 'object'
  )
    return;
  useFormattingTemplateStore.getState().restoreDocumentTemplate(template.id, template);
}

/**
 * The format an .fdx with line spacing opens in: Industry Standard, opened up
 * as the file's element settings say (utils/lineSpacing). Only built when the
 * file is not single-spaced, so an ordinary import is untouched.
 */
export function importedLineSpacingFormat(spacing: ImportedLineSpacing): FormattingTemplate {
  const ts = new Date().toISOString();
  return {
    ...structuredClone(INDUSTRY_STANDARD_TEMPLATE),
    id: `fdx-import:${crypto.randomUUID()}`,
    name: 'Imported Final Draft formatting', // i18n-ignore: stored as the format's name
    category: 'user',
    lineSpacing: spacing.lineSpacing,
    // An imported file may be a feature or a TV episode, so it claims no length target.
    lengthTarget: undefined,
    ...(Object.keys(spacing.lineHeightMultiplier).length > 0
      ? { lineHeightMultiplier: { ...spacing.lineHeightMultiplier } }
      : {}),
    createdAt: ts,
    updatedAt: ts,
  };
}
