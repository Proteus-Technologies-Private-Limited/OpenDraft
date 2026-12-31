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

/** The pages each top-level block runs over (its first and last, counted from 1), and what each page has printed on it. */
export interface PageSpans {
  blocks: Array<[number, number]>;
  labels: string[];
}

export function pageSpans(doc: PMNode, layout: PageLayout): PageSpans {
  const { breaks, pageLabels } = computeBreaks(doc, layout, activeTemplateHints());
  const start = resolveHeaderFooter(layout).startingPageNumber;
  const blocks = blockStartPages(doc, breaks).map((page): [number, number] => [page, page]);
  // A break inside a block carries it on to the next page.
  for (const brk of breaks) {
    if ((brk.contentOffset || brk.dualRow !== undefined) && blocks[brk.nodeIndex]) blocks[brk.nodeIndex][1] = Math.max(blocks[brk.nodeIndex][1], brk.pageNumber);
  }
  const last = Math.max(1, ...blocks.map(([, end]) => end));
  return { blocks, labels: Array.from({ length: last }, (_, i) => String(pageLabels?.[i] ?? printedPageNumber(i + 1, start))) };
}
