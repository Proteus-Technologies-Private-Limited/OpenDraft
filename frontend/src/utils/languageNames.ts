/**
 * A language tag's name in the interface language ("fr" → "French", or
 * "francés" in a Spanish interface), for the language a passage of the script
 * is marked as. Falls back to the tag itself where the platform cannot name it.
 */
import { i18next } from '../i18n';

export function languageName(tag: string, uiLanguage: string = i18next.language || 'en'): string {
  try {
    return new Intl.DisplayNames([uiLanguage, 'en'], { type: 'language' }).of(tag) || tag;
  } catch {
    return tag;
  }
}

/** The primary subtag, lower-cased: "pt-BR" and "pt_BR" → "pt". */
export function baseLanguage(tag: string | null | undefined): string {
  return String(tag ?? '').split(/[-_]/)[0].toLowerCase();
}

/** A plausible BCP 47 tag, or null: "fr", "pt-BR", "zh-Hant". */
export function cleanLanguageTag(tag: unknown): string | null {
  if (typeof tag !== 'string') return null;
  const trimmed = tag.trim().replace(/_/g, '-');
  return /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(trimmed) ? trimmed : null;
}
