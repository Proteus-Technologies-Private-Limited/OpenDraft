/**
 * The Index Cards printed: one scene to a card, with its number in the
 * scene's colour, its heading, its length and screen time, and its synopsis
 * — to pin to a wall or shuffle on a table, as writers do with paper cards.
 *
 * The cards are a document for the PDF exporter, as the Outline and the Beat
 * Board are (utils/storyExport), drawn on a page at the card's proportions,
 * so they get the script's own typeface and every script the exporter can
 * write. Printed on index card stock (3 × 5 in) or A6 cards, one card a page,
 * or four 3 × 5 cards to a sheet of plain paper, outlined to cut along
 * (pdfTwoUp, composeGrid).
 */
import { scenePlaceNumber } from './scenePlace';
import type { JSONContent } from '@tiptap/react';
import type { PageLayout } from '../stores/editorStore';
import type { PDFExportOptions } from './pdfExporter';
import { collectReportScenes, formatEighths } from './scriptReports';
import { formatSceneDuration, type TimingOptions } from './scriptTiming';
import { blankLine, generalLine } from './storyExport';
import { parseCssColor, relativeLuminance } from './inkColor';
import { t } from '../i18n';

export interface PrintCard {
  /** The scene's place among the script's scene headings, empty ones included, as the outline counts it. */
  sceneIndex: number;
  /** The number the script locked, or else the scene's place, as the Index Cards view shows it. */
  number: string;
  heading: string;
  synopsis: string;
  /** The scene's colour, as the board shows it; empty for none. */
  color: string;
  eighths: number;
  seconds: number;
}

/** 3 × 5 index cards, A6 cards, or 3 × 5 cards four to a sheet of plain paper. */
export type CardPaper = 'cards' | 'a6' | 'sheet';

const PT = 72;
const MM = 1 / 25.4;
/** A card, landscape, in inches. */
const CARD_SIZE: Record<CardPaper, { width: number; height: number }> = {
  cards: { width: 5, height: 3 },
  a6: { width: 148 * MM, height: 105 * MM },
  sheet: { width: 5, height: 3 },
};

/**
 * The page a card is drawn on before it is scaled to the card: as wide as a
 * script page, so the exporter's elements sit where they always do (1.5 in to
 * 7.5 in), at the card's proportions, in type large enough to come out at
 * about 11pt once 9 in becomes 5.
 */
const DRAWN_WIDTH = 9;
const DRAWN_FONT_PT = 20;
const DRAWN_MARGIN_PT = 36;
/** A General line is 6 in wide: 60 characters of 12pt Courier, fewer in larger type. */
const DRAWN_COLUMNS = Math.floor(60 * 12 / DRAWN_FONT_PT);

/**
 * The script's scenes as cards, in order, measured as its Reports measure
 * them. They are numbered as the Index Cards view and the outline number them
 * — an empty heading still takes its place — so a card carries the number the
 * writer sees on screen, and the scenes chosen in the outline are the ones
 * printed.
 */
export function indexCards(doc: JSONContent, timing: TimingOptions): PrintCard[] {
  const placeOf = new Map<number, number>();
  (doc.content ?? []).forEach((node, nodeIndex) => {
    if (node.type === 'sceneHeading') placeOf.set(nodeIndex, placeOf.size);
  });
  return collectReportScenes(doc, timing).map((scene) => {
    const attrs = doc.content?.[scene.nodeIndex]?.attrs ?? {};
    const sceneIndex = placeOf.get(scene.nodeIndex) ?? scene.index;
    const locked = attrs.sceneNumber != null && String(attrs.sceneNumber).trim() ? String(attrs.sceneNumber) : '';
    return {
      sceneIndex,
      number: locked || scenePlaceNumber(sceneIndex),
      heading: scene.heading,
      synopsis: typeof attrs.synopsis === 'string' ? attrs.synopsis.trim() : '',
      color: typeof attrs.sceneColor === 'string' ? attrs.sceneColor : '',
      eighths: scene.eighths,
      seconds: scene.seconds,
    };
  });
}

/** Black or white, whichever reads better on `background`. */
export function numberInk(background: string): string {
  const rgb = parseCssColor(background);
  // Where black and white have equal contrast against the colour.
  return rgb && relativeLuminance(rgb) < 0.179 ? '#ffffff' : '#000000';
}

/** How many columns a character takes in the exporter's monospaced type: two for the wide East Asian ones. */
const columnsOf = (ch: string) => (/[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/.test(ch) ? 2 : 1);

/** `text` broken into lines of at most `width` columns, at spaces where it can be; typed line breaks kept. */
export function wrapLines(text: string, width: number): Array<{ text: string; endsParagraph: boolean }> {
  const lines: Array<{ text: string; endsParagraph: boolean }> = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    let used = 0;
    const push = () => { lines.push({ text: line, endsParagraph: false }); line = ''; used = 0; };
    for (const word of paragraph.split(/ +/).filter(Boolean)) {
      const w = [...word].reduce((n, ch) => n + columnsOf(ch), 0);
      if (used && used + 1 + w > width) push();
      if (w > width) {
        // A word longer than a line, or a script without spaces, breaks anywhere.
        for (const ch of word) {
          if (used + columnsOf(ch) > width) push();
          line += ch;
          used += columnsOf(ch);
        }
        continue;
      }
      line += (used ? ' ' : '') + word;
      used += (used ? 1 : 0) + w;
    }
    lines.push({ text: line, endsParagraph: true });
  }
  return lines;
}

/** The lines a card of `paper` holds, below a safety line for type wider than Courier. */
function linesPerCard(paper: CardPaper): number {
  const { width, height } = CARD_SIZE[paper];
  const drawnHeightPt = DRAWN_WIDTH * (height / width) * PT;
  return Math.floor((drawnHeightPt - DRAWN_MARGIN_PT * 2) / DRAWN_FONT_PT) - 1;
}

/** Lines of a synopsis put back together: lines of one paragraph joined by spaces, paragraphs by line breaks. */
const joinLines = (lines: Array<{ text: string; endsParagraph: boolean }>) =>
  lines.map((l, i) => l.text + (i === lines.length - 1 ? '' : l.endsParagraph ? '\n' : ' ')).join('');

/**
 * The cards as a document: each card opens its own page. A synopsis too long
 * for its card carries on to the next, which repeats the number and heading
 * marked as continued, so a loose card still says which scene it is.
 */
export function indexCardDocument(cards: PrintCard[], options: { lengths: boolean; paper: CardPaper }): JSONContent {
  const content: JSONContent[] = [];
  const room = linesPerCard(options.paper);
  const headingLine = (card: PrintCard, continued: boolean): JSONContent => {
    const number: JSONContent = {
      type: 'text',
      // Padded, so the colour reads as a badge round the number.
      text: `\u00a0${card.number}\u00a0`,
      marks: [
        { type: 'bold' },
        ...(card.color ? [{ type: 'highlight', attrs: { color: card.color } }, { type: 'textStyle', attrs: { color: numberInk(card.color) } }] : []),
      ],
    };
    const heading = continued ? `${card.heading} ${t('story:cards.continued')}` : card.heading;
    return {
      type: 'general',
      ...(content.length > 0 ? { attrs: { startsNewPage: true } } : {}),
      content: [number, { type: 'text', text: `  ${heading}`, marks: [{ type: 'bold' }] }],
    };
  };
  const headingRows = (card: PrintCard, continued: boolean) => {
    const heading = continued ? `${card.heading} ${t('story:cards.continued')}` : card.heading;
    return wrapLines(` ${card.number}   ${heading}`, DRAWN_COLUMNS).length;
  };
  for (const card of cards) {
    content.push(headingLine(card, false));
    let free = room - headingRows(card, false);
    if (options.lengths) {
      content.push(generalLine(t('story:cards.length', { count: card.eighths / 8, pages: formatEighths(card.eighths), time: formatSceneDuration(card.seconds) }), ['italic']));
      free--;
    }
    if (!card.synopsis) continue;
    let rest = wrapLines(card.synopsis, DRAWN_COLUMNS);
    let continued = false;
    while (rest.length > 0) {
      if (continued) {
        content.push(headingLine(card, true));
        free = room - headingRows(card, true);
      }
      // The blank line under the heading, then as much of the synopsis as fits.
      const take = Math.max(1, free - 1);
      content.push(blankLine());
      content.push(generalLine(joinLines(rest.slice(0, take))));
      rest = rest.slice(take);
      continued = true;
    }
  }
  return { type: 'doc', content };
}

/**
 * The page a card of `paper` is drawn on (see DRAWN_WIDTH), without the
 * script's header and footer, which belong to the script and not to its cards.
 */
export function cardLayout(base: PageLayout, paper: CardPaper): PageLayout {
  const empty = { left: '', center: '', right: '' };
  const { width, height } = CARD_SIZE[paper];
  return {
    ...base,
    pageWidth: DRAWN_WIDTH,
    pageHeight: DRAWN_WIDTH * (height / width),
    topMargin: DRAWN_MARGIN_PT,
    bottomMargin: DRAWN_MARGIN_PT,
    headerMargin: 18,
    footerMargin: 18,
    leftMargin: 1.5,
    rightMargin: 1.5,
    fontSize: DRAWN_FONT_PT,
    headerContent: empty,
    footerContent: empty,
  };
}

const LETTER = { width: 8.5, height: 11 };
const A4 = { width: 210 * MM, height: 297 * MM };

/**
 * The paper four cards go on when the script's own is too small for them (a
 * 2 × 2 grid of 3 × 5 cards needs 10 × 6 in): A4 for a script on ISO paper
 * (A5, say), Letter for any other. Null when the script's paper will do.
 */
export function sheetPaperFallback(base: PageLayout): 'A4' | 'Letter' | null {
  const long = Math.max(base.pageWidth, base.pageHeight);
  const short = Math.min(base.pageWidth, base.pageHeight);
  const { width, height } = CARD_SIZE.sheet;
  if (long >= width * 2 && short >= height * 2) return null;
  return Math.abs(long / short - Math.SQRT2) < 0.02 ? 'A4' : 'Letter';
}

/**
 * Where the cards go: on card stock, one a sheet; or four to a landscape
 * sheet of the script's own paper (or A4 or Letter when it is too small),
 * outlined to cut out.
 */
export function cardSheet(base: PageLayout, paper: CardPaper): NonNullable<PDFExportOptions['sheet']> {
  const card = CARD_SIZE[paper];
  const cell = { cellWidth: card.width * PT, cellHeight: card.height * PT };
  if (paper !== 'sheet') return { width: cell.cellWidth, height: cell.cellHeight, columns: 1, rows: 1, ...cell };
  const fallback = sheetPaperFallback(base);
  const page = fallback === 'A4' ? A4 : fallback === 'Letter' ? LETTER : { width: base.pageWidth, height: base.pageHeight };
  return {
    width: Math.max(page.width, page.height) * PT,
    height: Math.min(page.width, page.height) * PT,
    columns: 2, rows: 2, ...cell,
  };
}
