/** The page each part of the script is printed on, for a report or an export to name. */
import type { Node as PMNode } from '@tiptap/pm/model';
import { activeTemplateHints, blockStartPages, computeBreaks } from '../editor/pagination';
import { printedPageNumber, resolveHeaderFooter, type PageLayout } from '../stores/editorStore';

/** The page each top-level block starts on, as the script prints it: a locked page's label, or counted from the starting page number. */
export function printedPages(doc: PMNode, layout: PageLayout): string[] {
  const { breaks, pageLabels } = computeBreaks(doc, layout, activeTemplateHints());
  const start = resolveHeaderFooter(layout).startingPageNumber;
  return blockStartPages(doc, breaks).map((page) => String(pageLabels?.[page - 1] ?? printedPageNumber(page, start)));
}
