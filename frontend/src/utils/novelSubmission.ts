/**
 * What a novel goes out with, for the Submission Package of a Manuscript: a
 * query letter that gives the book's word count, a synopsis on its own, and
 * the opening of the manuscript, as much of it as this agent asks for.
 *
 * Agents differ in how they want the pages: attached as a Word file or a PDF,
 * or pasted into the email or a form. So the synopsis and the opening are made
 * in whichever of the three the writer picks.
 */
import type { JSONContent } from '@tiptap/react';
import type { FormattingTemplate } from '../stores/formattingTypes';
import type { PaginationState } from '../editor/pagination';
import type { SubmissionDetails } from './submissionPackage';
import { MANUSCRIPT_SCENE_BREAK } from '../stores/templates/manuscriptTemplate';
import { runsText, scriptToBook } from './bookModel';
import { isNonPrintingType } from './nonPrinting';
import { jsonBlockText } from './nodeText';
import { elementIdOf } from './pageBreaks';
import { blankLine, generalLine } from './storyExport';
import { findTitlePageRegion, titlePageNodeInfo } from './titlePageRegion';
import { formatWordCount, roundWordCount } from './titlePageWordCount';
import { countWords } from './writingGoals';
import { i18next, t } from '../i18n';

export const OPENING_KINDS = ['chapters', 'pages', 'whole'] as const;
export type OpeningKind = (typeof OPENING_KINDS)[number];

/** How much of the manuscript goes out. */
export interface Opening {
  kind: OpeningKind;
  /** Chapters or pages; the whole manuscript has no use for it. */
  count: number;
}

export const NOVEL_FILE_TYPES = ['docx', 'pdf', 'txt'] as const;
export type NovelFileType = (typeof NOVEL_FILE_TYPES)[number];

/** A novel or another book, rather than a short story, which goes to magazines whole. */
export function isNovelTemplate(template: Pick<FormattingTemplate, 'scriptTypeGroup' | 'titlePageLayout'>): boolean {
  return template.scriptTypeGroup === 'Prose' && template.titlePageLayout !== 'shortStory';
}

/**
 * For each page after the first, the index of the block that starts it or runs
 * over onto it: where an excerpt that ends with the page before has to stop.
 */
export function pageEndBlocks(pagination: Pick<PaginationState, 'breaks'>): number[] {
  return pagination.breaks.filter((b) => !b.isTitlePage).map((b) => b.nodeIndex);
}

/** Index of the first block after the title page. */
function bodyStart(nodes: readonly JSONContent[]): number {
  const region = findTitlePageRegion(
    nodes.map((node) => titlePageNodeInfo(String(node.type ?? ''), jsonBlockText(node), node.attrs)),
  );
  return region.isReal ? region.length : 0;
}

const elementId = (node: JSONContent) => elementIdOf({ type: node.type, attrs: node.attrs });
const isChapter = (node: JSONContent) => elementId(node) === 'sceneHeading' && !!jsonBlockText(node).trim();
const HEADINGS = new Set(['sceneHeading', 'newAct', MANUSCRIPT_SCENE_BREAK]);
/** Nothing to read: an excerpt does not end on the next part's heading, a scene break or a blank line. */
const isHanging = (node: JSONContent) =>
  isNonPrintingType(node.type) || HEADINGS.has(elementId(node)) || !jsonBlockText(node).trim();

/**
 * The manuscript's title page and its opening. Pages are cut at the last
 * paragraph that ends within them, so the excerpt never stops mid-sentence and
 * never runs over what was asked for.
 */
export function openingDocument(doc: JSONContent, opening: Opening, pageEnds: readonly number[]): JSONContent {
  const nodes = doc.content ?? [];
  const start = bodyStart(nodes);
  let end = nodes.length;
  if (opening.kind === 'chapters') {
    let chapters = 0;
    const next = nodes.findIndex((node, i) => i >= start && isChapter(node) && ++chapters > opening.count);
    if (next >= 0) end = next;
  } else if (opening.kind === 'pages') {
    end = pageEnds[opening.count - 1] ?? end;
  }
  if (end >= nodes.length) return doc;
  let last = end;
  while (last > start && isHanging(nodes[last - 1])) last--;
  // One paragraph longer than the pages asked for: it is all there is to send.
  if (last === start) last = end + 1;
  return { ...doc, content: nodes.slice(0, last) };
}

/** Words in the manuscript's text, counted as its title page counts them. */
export function manuscriptWords(doc: JSONContent): number {
  const nodes = doc.content ?? [];
  return nodes.slice(bodyStart(nodes))
    .filter((node) => !isNonPrintingType(node.type))
    .reduce((sum, node) => sum + countWords(jsonBlockText(node)), 0);
}

/** A word count rounded and grouped as a manuscript gives it: "85,000". */
export const statedWords = (words: number) => formatWordCount(roundWordCount(words), i18next.language);

/** The document without text colours and highlights, which a PDF reading copy leaves out by an option of its own. */
export function withoutTextColours(node: JSONContent): JSONContent {
  return {
    ...node,
    ...(node.marks ? {
      marks: node.marks
        .filter((mark) => mark.type !== 'highlight')
        .map((mark) => (mark.type === 'textStyle' ? { ...mark, attrs: { ...mark.attrs, color: null } } : mark)),
    } : {}),
    ...(node.content ? { content: node.content.map(withoutTextColours) } : {}),
  };
}

/** The opening as plain text to paste: a blank line between paragraphs, and no lines broken by hand. */
export function openingText(doc: JSONContent, title: string): string {
  const parts = scriptToBook(doc, title).sections.flatMap((section) => [
    section.title,
    ...section.blocks.map((block) => (
      block.kind === 'sceneBreak' ? '#' : block.kind === 'closing' ? block.text : runsText(block.runs).trim()
    )),
  ]);
  return `${parts.filter(Boolean).join('\n\n')}\n`;
}

/** The synopsis as a document of its own: the book, its writer and its length, then the story. */
export function synopsisDocument(details: SubmissionDetails, words: number, anonymous: boolean): JSONContent {
  const length = words > 0 ? t('format:titlePage.wordCountValue', { words: statedWords(words) }) : '';
  const facts = [details.genre, length].filter(Boolean).join(' · ');
  const paragraphs = details.synopsis.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  return {
    type: 'doc',
    content: [
      generalLine(details.title.toUpperCase(), ['bold']),
      ...(details.author && !anonymous ? [generalLine(t('dialogs:submission.summary.writtenBy', { author: details.author }))] : []),
      ...(facts ? [generalLine(facts)] : []),
      blankLine(),
      generalLine(t('dialogs:submission.summary.synopsis').toUpperCase(), ['bold']),
      ...paragraphs.flatMap((line) => [blankLine(), generalLine(line)]),
    ],
  };
}

/** A document of plain lines as text to paste. */
export const linesText = (doc: JSONContent) => `${(doc.content ?? []).map(jsonBlockText).join('\n')}\n`;

export interface NovelLetterFacts {
  recipient: string;
  /** Words in the manuscript; 0 leaves them out. */
  words: number;
  synopsisIncluded: boolean;
  /** What of the manuscript is included, if any is. */
  opening: Opening | null;
}

/** A novel's query letter to start from: the book and its length, the story, comparable titles and the writer. */
export function novelQueryLetter(details: SubmissionDetails, facts: NovelLetterFacts): string {
  const recipient = facts.recipient.trim();
  const { opening } = facts;
  // The opening of a single chapter is its pages.
  const included = !opening ? '' : opening.kind === 'chapters' && opening.count === 1 ? 'pages' : opening.kind;
  const paragraphs = [
    recipient
      ? t('dialogs:submission.letterText.greeting', { name: recipient })
      : t('dialogs:submission.letterText.greetingBlank'),
    [
      details.genre
        ? t('dialogs:submission.novel.letterText.introGenre', { title: details.title, genre: details.genre })
        : t('dialogs:submission.novel.letterText.intro', { title: details.title }),
      facts.words > 0 ? t('dialogs:submission.novel.letterText.words', { words: statedWords(facts.words) }) : '',
    ].filter(Boolean).join(' '),
    details.logline,
    details.comparables ? t('dialogs:submission.letterText.comparables', { comparables: details.comparables }) : '',
    details.bio,
    [
      facts.synopsisIncluded ? t('dialogs:submission.novel.letterText.synopsisIncluded') : '',
      included ? t(`dialogs:submission.novel.letterText.included.${included}`) : '',
      included === 'whole' ? '' : t('dialogs:submission.novel.letterText.ask'),
      t('dialogs:submission.play.letterText.thanks'),
    ].filter(Boolean).join(' '),
    [t('dialogs:submission.letterText.closing'), details.author, details.contact].filter(Boolean).join('\n'),
  ];
  return `${paragraphs.filter(Boolean).join('\n\n')}\n`;
}

/** What the opening's file is called after the title and the writer; the whole manuscript has nothing to add. */
export function openingFileLabel(opening: Opening): string {
  if (opening.kind === 'whole') return '';
  const unit = opening.kind === 'chapters' ? 'Chapter' : 'Page';
  // i18n-ignore: file names are written to disk, in the form the other exports use
  return opening.count === 1 ? `First ${unit}` : `First ${opening.count} ${unit}s`;
}
