/**
 * The Index Cards printed: one scene to a card, with its number in the
 * scene's colour, its heading, its length and screen time, and its synopsis
 * — to pin to a wall or shuffle on a table, as writers do with paper cards.
 *
 * The cards are a document for the PDF exporter, as the Outline and the Beat
 * Board are (utils/storyExport), laid out on a 5 × 3 inch page, so they get
 * the script's own typeface and every script the exporter can write. Printed
 * either on index card stock, one card a page, or four to a sheet of the
 * script's paper, outlined to cut along (pdfTwoUp, composeGrid).
 */
import type { JSONContent } from '@tiptap/react';
import type { PageLayout } from '../stores/editorStore';
import type { PDFExportOptions } from './pdfExporter';
import { collectReportScenes, formatEighths } from './scriptReports';
import { formatSceneDuration, type TimingOptions } from './scriptTiming';
import { blankLine, generalLine } from './storyExport';
import { t } from '../i18n';

export interface PrintCard {
  number: string;
  heading: string;
  synopsis: string;
  /** The scene's colour, as the board shows it; empty for none. */
  color: string;
  eighths: number;
  seconds: number;
}

export type CardPaper = 'cards' | 'sheet';

/** A standard index card, landscape, in inches. */
export const CARD_WIDTH = 5;
export const CARD_HEIGHT = 3;
const PT = 72;

/**
 * The page a card is drawn on before it is scaled to the card: as wide as a
 * script page, so the exporter's elements sit where they always do (1.5 in to
 * 7.5 in), at the card's proportions, in type large enough to come out at
 * about 11pt once 9 in becomes 5.
 */
const DRAWN_WIDTH = 9;
const DRAWN_HEIGHT = DRAWN_WIDTH * CARD_HEIGHT / CARD_WIDTH;
const DRAWN_FONT_PT = 20;

/** The script's scenes as cards, in order, measured as its Reports measure them. */
export function indexCards(doc: JSONContent, timing: TimingOptions): PrintCard[] {
  return collectReportScenes(doc, timing).map((scene) => {
    const attrs = doc.content?.[scene.nodeIndex]?.attrs ?? {};
    return {
      number: scene.number,
      heading: scene.heading,
      synopsis: typeof attrs.synopsis === 'string' ? attrs.synopsis.trim() : '',
      color: typeof attrs.sceneColor === 'string' ? attrs.sceneColor : '',
      eighths: scene.eighths,
      seconds: scene.seconds,
    };
  });
}

/** The cards as a document: each card opens its own page. */
export function indexCardDocument(cards: PrintCard[], options: { lengths: boolean }): JSONContent {
  const content: JSONContent[] = [];
  cards.forEach((card, i) => {
    const number: JSONContent = {
      type: 'text',
      // Padded, so the colour reads as a badge round the number.
      text: `\u00a0${card.number}\u00a0`,
      marks: [{ type: 'bold' }, ...(card.color ? [{ type: 'highlight', attrs: { color: card.color } }] : [])],
    };
    content.push({
      type: 'general',
      ...(i > 0 ? { attrs: { startsNewPage: true } } : {}),
      content: [number, { type: 'text', text: `  ${card.heading}`, marks: [{ type: 'bold' }] }],
    });
    if (options.lengths) {
      content.push(generalLine(t('story:cards.length', { pages: formatEighths(card.eighths), time: formatSceneDuration(card.seconds) }), ['italic']));
    }
    if (card.synopsis) {
      content.push(blankLine());
      content.push(generalLine(card.synopsis));
    }
  });
  return { type: 'doc', content };
}

/**
 * The page a card is drawn on (see DRAWN_WIDTH), without the script's header
 * and footer, which belong to the script and not to its cards.
 */
export function cardLayout(base: PageLayout): PageLayout {
  const empty = { left: '', center: '', right: '' };
  return {
    ...base,
    pageWidth: DRAWN_WIDTH,
    pageHeight: DRAWN_HEIGHT,
    topMargin: 36,
    bottomMargin: 36,
    headerMargin: 18,
    footerMargin: 18,
    leftMargin: 1.5,
    rightMargin: 1.5,
    fontSize: DRAWN_FONT_PT,
    headerContent: empty,
    footerContent: empty,
  };
}

/**
 * Where the cards go: on 3 × 5 card stock, one a sheet; or four to a
 * landscape sheet of the script's own paper, outlined to cut out.
 */
export function cardSheet(base: PageLayout, paper: CardPaper): NonNullable<PDFExportOptions['sheet']> {
  const cell = { cellWidth: CARD_WIDTH * PT, cellHeight: CARD_HEIGHT * PT };
  if (paper === 'cards') return { width: cell.cellWidth, height: cell.cellHeight, columns: 1, rows: 1, ...cell };
  const long = Math.max(base.pageWidth, base.pageHeight) * PT;
  const short = Math.min(base.pageWidth, base.pageHeight) * PT;
  return { width: long, height: short, columns: 2, rows: 2, ...cell };
}
