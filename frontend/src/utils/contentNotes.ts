/**
 * Content notes: a script note can name what readers may want to be warned
 * about in its text, in the same terms Book Details lists for a whole book, or
 * mark a portrayal for a sensitivity reader to look at. The report lists them
 * by scene or chapter (utils/contentNotesReport), and Book Details offers the
 * warnings they add up to.
 */
import type { JSONContent } from '@tiptap/core';
import { CONTENT_ADVICE, type ContentAdvice } from './bookDetails';
import { noteAnchors } from './noteAnchors';
import { t } from '../i18n';

/** `portrayal` is a question for a sensitivity reader, not a warning to publish. */
export const CONTENT_MARKS = [...CONTENT_ADVICE, 'portrayal'] as const;
export type ContentMark = typeof CONTENT_MARKS[number];

export const contentMarkLabel = (mark: ContentMark): string =>
  (mark === 'portrayal' ? t('collab:notes.contentPortrayal') : t(`tools:bookDetails.advice.${mark}`));

/** A note's marks in their fixed order; a saved value the app does not know is left out. */
export function readContentMarks(value: unknown): ContentMark[] {
  return Array.isArray(value) ? CONTENT_MARKS.filter((m) => value.includes(m)) : [];
}

/** The content warnings marked on text that is still in the script, in Book Details' order. */
export function markedAdvice(doc: JSONContent, notes: ReadonlyArray<{ id: string; contentMarks?: unknown }>): ContentAdvice[] {
  const anchors = noteAnchors(doc);
  const marked = new Set(notes.filter((n) => anchors.has(n.id)).flatMap((n) => readContentMarks(n.contentMarks)));
  return CONTENT_ADVICE.filter((a) => marked.has(a));
}
