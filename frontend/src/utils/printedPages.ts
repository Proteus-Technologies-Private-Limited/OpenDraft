/** The page each part of the script is printed on, for a report or an export to name. */
import type { Node as PMNode } from '@tiptap/pm/model';
import { activeTemplateHints, blockStartPages, computeBreaks } from '../editor/pagination';
import { printedPageNumber, resolveHeaderFooter, type PageLayout } from '../stores/editorStore';

/** The page each top-level block starts on: as the script prints it (a locked page's label, or counted from the starting page number), and counted from 1. */
export function scriptPages(doc: PMNode, layout: PageLayout): { pages: string[]; pageOrder: number[] } {
  const { breaks, pageLabels } = computeBreaks(doc, layout, activeTemplateHints());
  const start = resolveHeaderFooter(layout).startingPageNumber;
  const pageOrder = blockStartPages(doc, breaks);
  return { pages: pageOrder.map((page) => String(pageLabels?.[page - 1] ?? printedPageNumber(page, start))), pageOrder };
}

/** The printed page each top-level block starts on. */
export const printedPages = (doc: PMNode, layout: PageLayout): string[] => scriptPages(doc, layout).pages;
