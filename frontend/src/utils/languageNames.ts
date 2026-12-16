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
