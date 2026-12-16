/**
 * The language an exported file declares (WCAG 3.1.1): the one the writer set
 * in Format › Genre & Pacing, or else the one the text makes clear
 * (pdfDocumentInfo.scriptLanguage), or none — a wrong language reads worse
 * than none.
 *
 * A saved script being exported from the project list carries its own
 * `_scriptProfile` beside the document (utils/savedScriptExport); the open
 * script's lives in the editor store. A document with no saved keys is the
 * open one.
 */
import type { JSONContent } from '@tiptap/react';
import { useEditorStore } from '../stores/editorStore';
import { SAVE_METADATA_KEYS } from './saveContent';
import { normalizeScriptProfile } from './scriptProfile';
import { scriptLanguage } from './pdfDocumentInfo';
import { jsonBlockText } from './nodeText';
import { languageTag } from './altText';

/** Languages offered in the picker; any other tag a file brings is kept and shown too. */
export const DOCUMENT_LANGUAGES = [
  'en', 'ar', 'bn', 'zh', 'nl', 'fa', 'fr', 'de', 'gu', 'he', 'hi', 'it', 'ja', 'kn', 'ko', 'ml', 'mr',
  'or', 'pl', 'pt', 'pa', 'ru', 'es', 'sv', 'ta', 'te', 'th', 'tr', 'ur',
] as const;

/** The language the writer set for this document, or null. */
export function writerLanguage(doc: JSONContent | null | undefined): string | null {
  const saved = doc as Record<string, unknown> | null | undefined;
  const fromFile = saved && SAVE_METADATA_KEYS.some((key) => key in saved);
  const profile = fromFile ? normalizeScriptProfile(saved._scriptProfile) : useEditorStore.getState().scriptProfile;
  return languageTag(profile?.language);
}

/** The language to declare for `doc`: the writer's, else the text's, else null. */
export function documentLanguage(doc: JSONContent | null | undefined): string | null {
  return writerLanguage(doc) ?? scriptLanguage((doc?.content ?? []).map((n) => jsonBlockText(n)).join('\n'));
}

/** A language's name in the interface language ("French", "Französisch"); the tag itself when there is none. */
export function languageName(tag: string, uiLanguage: string): string {
  try {
    return new Intl.DisplayNames([uiLanguage, 'en'], { type: 'language' }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}
