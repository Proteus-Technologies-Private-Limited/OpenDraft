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
import { cleanLanguageTag } from './languageNames';


/** The language the writer set for this document, or null. */
export function writerLanguage(doc: JSONContent | null | undefined): string | null {
  const saved = doc as Record<string, unknown> | null | undefined;
  const fromFile = saved && SAVE_METADATA_KEYS.some((key) => key in saved);
  return fromFile ? savedLanguage(saved) : cleanLanguageTag(useEditorStore.getState().scriptProfile.language);
}

/** The language set in a saved script's own settings (`_scriptProfile`), or null: never the open script's. */
export function savedLanguage(metadata: Record<string, unknown>): string | null {
  return cleanLanguageTag(normalizeScriptProfile(metadata._scriptProfile)?.language);
}

/** The language to declare for `doc`: the writer's, else the text's, else null. */
export function documentLanguage(doc: JSONContent | null | undefined): string | null {
  return writerLanguage(doc) ?? scriptLanguage((doc?.content ?? []).map((n) => jsonBlockText(n)).join('\n'));
}
