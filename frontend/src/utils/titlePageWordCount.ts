/**
 * The word count a manuscript's title page carries ("about 85,000 words").
 *
 * The line is the writer's own text, so it reads in their language and their
 * phrasing; only the number in it is kept current. The editor rewrites that
 * number as the manuscript grows (editor/extensions/TitlePage.ts), so the page,
 * the PDF, Word and Final Draft all print the same count without anything
 * being worked out at export time.
 *
 * Rounded as editors and agents ask for it: to the nearest hundred for short
 * fiction, to the nearest thousand for a novel.
 */
import type { JSONContent } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';
import { jsonBlockText } from './nodeText';
import { findTitlePageRegion, titlePageNodeInfo } from './titlePageRegion';
import { isNonPrintingType } from './nonPrinting';

/** The title-page node field that carries the word count. */
export const WORD_COUNT_FIELD = 'wordCount';

/** Below this a piece is short fiction, counted to the nearest hundred. */
const NOVEL_WORDS = 20_000;

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

interface TextBlock {
  type: string;
  text: string;
  attrs?: Record<string, unknown>;
}

/** Index of the first top-level block after the title page. */
const bodyStart = (blocks: readonly TextBlock[]): number =>
  findTitlePageRegion(blocks.map((block) => titlePageNodeInfo(block.type, block.text, block.attrs))).length;

const jsonBlocks = (doc: JSONContent): TextBlock[] =>
  (doc.content ?? []).map((node) => ({ type: node.type ?? '', text: jsonBlockText(node), attrs: node.attrs }));

const wordsInBody = (blocks: readonly TextBlock[]): number => blocks
  .slice(bodyStart(blocks))
  .filter((block) => !isNonPrintingType(block.type))
  .reduce((words, block) => words + countWords(block.text), 0);

/** Words the printed body holds: no title page, no outline sections or notes. */
export function bodyWordCount(doc: PMNode): number {
  const blocks: TextBlock[] = [];
  doc.forEach((node) => { blocks.push({ type: node.type.name, text: node.textContent, attrs: node.attrs }); });
  return wordsInBody(blocks);
}

/** The same count for a document as an export holds it. */
export const jsonBodyWordCount = (doc: JSONContent): number => wordsInBody(jsonBlocks(doc));

/** Index of the first block after the title page, for a document as an export holds it. */
export const jsonBodyStart = (doc: JSONContent): number => bodyStart(jsonBlocks(doc));

/** The count as a title page states it. */
export function roundWordCount(words: number): number {
  if (words <= 0) return 0;
  const step = words < NOVEL_WORDS ? 100 : 1000;
  return Math.max(step, Math.round(words / step) * step);
}

// A grouped number ("85,000", "85.000", "85 000", "85'000", with the Arabic
// separator, or in Indian grouping, "1,50,000") or a plain one.
const NUMBER = /\d{1,3}(?:([,.'\u00a0\u202f\u066c ])\d{2,3})(?:\1\d{2,3})*|\d+/;

/**
 * The line with its number replaced by `count`, grouped with the separator the
 * writer's line already uses (a comma when it shows none). A line with no
 * number in it is the writer's choice, and is left as it is.
 */
export function withWordCount(line: string, count: number): string {
  const match = NUMBER.exec(line);
  if (!match) return line;
  const separator = match[1] ?? ',';
  const digits = String(Math.max(0, Math.round(count)));
  // A line grouped in twos above the thousands (1,50,000) keeps that grouping.
  const indian = !!match[1] && match[0].split(separator).slice(1, -1).some((group) => group.length === 2);
  const grouped = indian
    ? digits.replace(/\B(?=(\d{2})*\d{3}$)/g, separator)
    : digits.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
  return line.slice(0, match.index) + grouped + line.slice(match.index + match[0].length);
}

/** The count grouped as `locale` writes it, in Western digits so the editor can find it again. */
export function formatWordCount(count: number, locale?: string): string {
  try {
    return new Intl.NumberFormat(locale, { numberingSystem: 'latn' }).format(count);
  } catch {
    return withWordCount('0', count);
  }
}
