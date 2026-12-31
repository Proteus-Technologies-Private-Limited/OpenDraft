// PDF exporter using jsPDF — renders screenplay with Final Draft formatting
// All constants match pagination.ts and screenplay.css for exact visual parity
import jsPDF from 'jspdf';
import type { JSONContent } from '@tiptap/react';
import { resolveMoresContds, resolveHeaderFooter, printedPageNumber, resolveHFFields } from '../stores/editorStore';
import {
  pdfEncryption,
  watermarkFor,
  type PdfSecurity,
  type PdfWatermark,
} from './pdfSecurity';
import { applyPdfPageColors, type PdfPageColors } from './pdfScreenColors';
import { signPdf, signedOrPlain, type AiStatement } from './contentCredentials';

export { pdfEncryption, watermarkFor, type PdfSecurity, type PdfWatermark };
import type { PageLayout, HeaderFooterContent } from '../stores/editorStore';
import { titlePageRuleId, type FormattingTemplate } from '../stores/formattingTypes';
import { highlightCharacterLines } from './characterHighlight';
import { getForceBreakIds, startsOwnPage, elementIdOf, laysItselfOut, withLayoutBreaks } from './pageBreaks';
import { getSpaceBefore, spaceBeforeFor } from './elementSpacing';
import { getLineSpacing, lineSpacingResolver } from './lineSpacing';
import { resolveImageUrl, loadImageData } from './imageAsset';
import { jsonBlockRuns } from './nodeText';
import { parseCssColor } from './inkColor';
import { lineRevision, revisionMarkXPt } from './revisionPdf';
import { blockRevision } from './revisionExport';
import {
  REVISION_COLORS, findRevisionColor, latestRevision, revisionMarkFor, revisionPaper, type RevisionSettings,
} from '../editor/revisionColors';
import type { WrapRun } from './wrapText';
import { visualRuns, wrapForDrawing } from './bidi';
import { sanitizeExportFilename } from './exportFilename';
import { findTitlePageRegion, titlePageNodeInfo } from './titlePageRegion';
import { titlePageAlignment, titlePageStyleField, titlePageTextLines, titlePageTextSize } from './customTitlePage';
import { IMAGE_LINE_HEIGHT_PX, imageHeightLines, PT_PER_PX } from './imageLines';
import { extractAvBodies } from './avDocument';
import { drawAvBody, avRowNodes, avFrameKey } from './avPdfTable';
import { readColumnConfig } from '../editor/extensions/AvBlock';
import {
  embedUnicodeFonts, embedSystemFonts, requiredUnicodeFaces, segmentByFace, unsupportedScripts,
  type ProgressHandler, type StyledText, type UnicodeFallbacks,
} from './pdfUnicodeFont';
import { embedCustomFonts, type EmbeddedFace } from './pdfCustomFonts';
import { layoutShaped, drawShaped, shapedWidth, shapedAsString } from './pdfShapedText';
import { genericFor } from './fonts';
import { isNonPrintingType } from './nonPrinting';
import { actScenesByPage, type ActScene } from './actScenePages';
import {
  dualChildBounds, dualCharsPerLine, dualColumnLeadLines, dualDialogueLineCount,
  dualRows, dualContinuations, fitDualRows, dualRowRuns, dualRefsInRows,
  type DualColumns,
} from './dualDialogue';
import {
  applyFootnoteMarkers,
  buildEndnotePages,
  packFootnotePage,
  FOOTNOTE_CPL,
  ENDNOTE_HEADING_LINES,
  type FootnoteEntry,
  type FootnotePlan,
  type NoteSlice,
} from './footnotes';
import { noteEntryLabel } from './noteNumbering';
import { getTextLines } from './wrapText';
import { firstLineColumns } from './firstLineIndent';
import { activeTemplate, printStyleResolver, type PrintStyle, type PrintStyleOf } from './printStyle';
import { SPLIT_PARAGRAPH_TYPES, paragraphFragments, originalTextOffset, sliceParagraphRuns } from './paragraphPagination';
import { withElementNumbers, elementNumberOf, numberingRulesOf } from './elementNumbers';
import { lockedPageOf, lockedPageLabels, type PageAnchor } from './lockedPages';
import { noteBlockText } from './noteContent';
import { composeGrid, composeTwoUp, type SheetGrid } from './pdfTwoUp';
import { addBookmarks, placeBookmarks, scriptBookmarks, setDocumentInfo, titlePageAuthor } from './pdfDocumentInfo';
import { documentLanguage } from './documentLanguage';
import { tagPdf, type PdfRole, type TagOptions } from './pdfTags';
import { tagPdfsOn } from '../stores/accessibilityStore';
import { cleanLanguageTag } from './languageNames';
import { exportAlt, readAltText } from './altText';
import { t } from '../i18n';
import { fontScaleOf, scaledCpl } from './fontScale';
import { besideSpeechIds, columnCharsPerLine, continuesBesideName, templateColumns } from './speechBeside';
import {
  ACT_BAND_X_IN, BAND_WIDTH_IN, SEQUENCE_BAND_X_IN, hasStructureBands, structureBands, type StructureBand,
} from './structureBands';
import type { FrontPage } from './frontPages';
import { drawFrontPages } from './frontPagesPdf';
import { drawLinedScript } from './linedScriptPdf';
import { drawPromptPage, marginNotes, wordSpot } from './promptCopyPdf';
import { hasMarks, type PromptBook } from './promptBook';
import { tramlines, type Setup, type Tramline } from './shootLog';

// --- Constants matching pagination.ts ---

const PTS_PER_INCH = 72;
const FD_CPI = 10.33; // Final Draft Courier characters per inch

/**
 * The grid the page is drawn on, which follows the script's font size (#270).
 *
 * At the standard 12pt these are Final Draft's: a 12pt line, a 12pt face and
 * a ≈6.97pt cell. A script set at another size scales all three by size / 12,
 * which is the same scale the editor paginates with (utils/fontScale), so the
 * two agree on where every line and page ends. They are set once per export by
 * `useFontScale`, before anything is measured, and put back afterwards; an
 * export is one synchronous layout between its font loads, and the app runs one
 * at a time.
 */
let FONT_PT = 12;
let FONT_SCALE = 1;
let LINE_HEIGHT_PT = 12;
let FD_CHAR_WIDTH_PT = PTS_PER_INCH / FD_CPI; // ≈6.97pt per character at 12pt

function setFontScale(scale: number): void {
  FONT_SCALE = scale;
  FONT_PT = 12 * scale;
  LINE_HEIGHT_PT = 12 * scale;
  FD_CHAR_WIDTH_PT = (PTS_PER_INCH / FD_CPI) * scale;
}

// Final Draft absolute indents from page edge (inches)
const FD_INDENTS: Record<string, [number, number]> = {
  sceneHeading: [1.50, 7.50], action: [1.50, 7.50], character: [3.50, 7.50],
  dialogue: [2.50, 6.00], parenthetical: [3.00, 5.50], transition: [5.50, 7.50],
  general: [1.50, 7.50], shot: [1.50, 7.50], newAct: [1.50, 7.50],
  endOfAct: [1.50, 7.50], lyrics: [2.50, 6.00], showEpisode: [1.50, 7.50],
  castList: [1.50, 7.50],
};

// Characters per line — matches pagination.ts exactly
const CHARS_PER_LINE: Record<string, number> = {};
for (const [type, [l, r]] of Object.entries(FD_INDENTS)) {
  CHARS_PER_LINE[type] = Math.round((r - l) * FD_CPI);
}
/** Characters to a line for an element at the script's font size. */
const charsPerLine = (typeName: string): number => {
  const indents = FD_INDENTS[typeName];
  return scaledCpl(CHARS_PER_LINE[typeName] || 62, FONT_SCALE, indents ? indents[1] - indents[0] : 6);
};

// Space before each element (in lines) now comes from the active formatting
// template via getSpaceBefore() — see utils/elementSpacing.ts, which pagination
// and the DOCX exporter read too.

/** The id an element's style is kept under: its type, or a custom element's own id. */
const elementKey = (n: { typeName: string; attrs?: Record<string, unknown> }) => elementIdOf({ type: n.typeName, attrs: n.attrs });

// Dialogue-family types
const DIALOGUE_BLOCK_TYPES = new Set(['dialogue', 'parenthetical', 'lyrics']);

// --- Text run types ---

/**
 * Line breaking lives in utils/wrapText, shared with editor pagination — the
 * two must produce identical line counts or the PDF paginates differently from
 * the editor.
 */
type TextRun = WrapRun;

interface NodeInfo {
  typeName: string;
  runs: TextRun[];
  plainText: string;
  attrs?: Record<string, unknown>;
  /** The original JSON node, kept only for `avBlock`: an AV body is a table,
   *  so the draw pass needs its rows and cells, not a flattened run list. */
  raw?: JSONContent;
  /** Index in the ORIGINAL document content. `nodes` drops the title page and
   *  the non-printing blocks, and the footnote plan is keyed on the original. */
  srcIndex: number;
  continuation?: boolean;
  fragmentFrom?: number;
  fragmentTo?: number;
  fragmentWrapped?: TextRun[][];
}

// --- Helpers ---


/** Styled runs for a node, with hard breaks flagged. See utils/nodeText. */
export function extractRuns(node: JSONContent): TextRun[] {
  const runs: TextRun[] = jsonBlockRuns(node).map((r) => ({
    text: r.text,
    bold: r.bold,
    italic: r.italic,
    underline: r.underline,
    isBreak: r.isBreak,
    fontFamily: r.fontFamily,
    ...(r.strike ? { strike: true } : {}),
    ...(r.color ? { color: r.color } : {}),
    ...(r.highlight ? { highlight: r.highlight } : {}),
    ...(r.revision ? { revised: true, revision: r.revision } : {}),
  }));
  // A block Revision Mode flagged for an edit that left no text to mark (a
  // deletion, a join, an element change) gets its asterisk on its first line.
  if (node.attrs?.revised) {
    const first = runs.find((r) => !r.isBreak && r.text.length > 0);
    if (first) {
      first.revised = true;
      first.revision = latestRevision([first.revision, String(node.attrs.revised)]) ?? undefined;
    }
  }
  return runs;
}

/** Apply the element's own face, bold, italic and underline (utils/printStyle) to runs */
function applyTypeStyles(runs: TextRun[], style: PrintStyle): TextRun[] {
  const { bold: forceBold, italic: forceItalic, underline: forceUnderline, lowercase, fontFamily } = style;
  if (!forceBold && !forceItalic && !forceUnderline && !lowercase && !fontFamily) return runs;
  return runs.map(r => ({
    ...r,
    text: lowercase ? r.text.toLowerCase() : r.text,
    bold: r.bold || forceBold,
    italic: r.italic || forceItalic,
    underline: r.underline || forceUnderline,
    fontFamily: r.fontFamily || fontFamily || undefined,
  }));
}

/**
 * Every string a block holds, however deeply it is nested, with the style it
 * will be drawn in.
 *
 * An AV body and a dual-dialogue block keep `runs` empty — a table and two
 * columns cannot be flattened into one line of text, so each gets a draw pass
 * of its own further down. Their text still has to be declared, or a face that
 * can write it is never embedded and a Hindi AV script or a Cyrillic
 * simultaneous speech comes out of the exporter blank.
 */
function collectNestedText(node: JSONContent, out: StyledText[], printStyle: PrintStyleOf, documentFont?: string): void {
  const content = node.content ?? [];
  if (content.some((child) => child.type === 'text')) {
    const runs = applyTypeStyles(extractRuns(node), printStyle(elementIdOf(node as { type?: string; attrs?: Record<string, unknown> })));
    for (const run of runs) {
      out.push({ text: run.text, bold: run.bold, italic: run.italic, sans: isSansFamily(run.fontFamily || documentFont) });
    }
  }
  for (const child of content) {
    if (child.type !== 'text') collectNestedText(child, out, printStyle, documentFont);
  }
}

function getPlainText(runs: TextRun[]): string {
  // A break contributes a newline, matching `leafText` on the editor side, so
  // the plain text this produces agrees with pagination's line counting.
  return runs.map((r) => (r.isBreak ? '\n' : r.text)).join('');
}

/**
 * Which of jsPDF's built-in faces to draw a family in.
 *
 * jsPDF embeds only the PDF Standard 14 — Courier, Times and Helvetica — so an
 * arbitrary family is rendered in the closest of those rather than shipping
 * megabytes of TTFs with the app.  Courier is the important one: a script in
 * any Courier must keep going through the untouched Final Draft path below.
 */
export function pdfFontFor(family: string | undefined): 'courier' | 'times' | 'helvetica' {
  if (!family || !family.trim()) return 'courier';
  switch (genericFor(family)) {
    case 'monospace': return 'courier';
    // A script face has no Standard 14 equivalent at all; Times is the less
    // wrong of the two, being the one with strokes of varying weight.
    case 'serif': case 'cursive': return 'times';
    default: return 'helvetica';
  }
}

/** Whether a family is drawn in Helvetica — Arial and every other sans-serif. */
function isSansFamily(family: string | undefined): boolean {
  return pdfFontFor(family) === 'helvetica';
}

/**
 * Everything the exporter needs to know about faces while it draws.
 *
 * `fallbacks` are the embedded fonts, present only when the script contains
 * text no built-in face can encode — see utils/pdfUnicodeFont.
 */
interface FontContext {
  documentFont?: string;
  /** Character spacing that stretches jsPDF's Courier to the Final Draft cell. */
  courierSpace: number;
  fallbacks: UnicodeFallbacks;
  /**
   * The writer's own installed fonts, whose bytes are in this document — keyed
   * by lowercased family name. Empty when the script uses none.
   */
  embedded: Map<string, EmbeddedFace>;
  /** Draw runs' text colours and highlights — PDFExportOptions.textColors. */
  textColors: boolean;
  /** An embedded face that stands in for the built-in one (a book's serif), still with the Unicode fallbacks. */
  face?: string;
  /** The characters `face` writes itself; the rest go to the Unicode fallbacks. */
  faceCovers?: (codePoint: number) => boolean;
}

/**
 * A piece of a run, resolved down to the face that draws it and how it is
 * spaced and measured there.
 */
interface DrawnPiece {
  /**
   * The text as the face needs it ordered — see utils/indic — or, for a face
   * HarfBuzz shapes, as it was typed.
   */
  text: string;
  face: string;
  charSpace: number;
  /** Whether its width is the character count on Final Draft's cell. */
  fdCell: boolean;
  /**
   * Set for a shaped face: the piece is shaped when it is drawn, in whichever
   * weight is current then, and this reordering is what is drawn instead if
   * it cannot be — see utils/pdfShapedText.
   */
  unshaped?: (text: string) => string;
}

/**
 * The run's own face: its family, or the document's, or the nearest built-in.
 *
 * An installed font is drawn in itself — it carries its own glyphs, so it needs
 * no Unicode fallback and no Standard 14 approximation.
 */
function baseFaceFor(family: string | undefined, fonts: FontContext): string {
  const named = family || fonts.documentFont;
  if (named && fonts.embedded.size > 0) {
    const own = fonts.embedded.get(named.trim().toLowerCase());
    if (own) return own.id;
  }
  return pdfFontFor(named);
}

/** Whether the run's own face is one of the writer's, which draws the lot itself. */
function isOwnFont(family: string | undefined, fonts: FontContext): boolean {
  const named = family || fonts.documentFont;
  return !!named && fonts.embedded.has(named.trim().toLowerCase());
}

/**
 * Break a piece of text into the faces that have to draw it.
 *
 * Usually one piece: a Latin script, or one of the writer's own fonts, which is
 * left to write whatever it carries. A script the built-in faces cannot encode
 * is split by the bundled font each part needs, so a Latin word inside a Hindi
 * line stays on Courier's cell rather than being pulled into a proportional
 * face with it.
 */
function drawnPieces(
  text: string,
  family: string | undefined,
  fonts: FontContext,
  opts: { freeFlow?: boolean } = {},
): DrawnPiece[] {
  const standard = baseFaceFor(family, fonts);
  const base = fonts.face ?? standard;
  const asBase = (s: string): DrawnPiece => ({
    text: s,
    face: base,
    charSpace: base === 'courier' ? fonts.courierSpace : 0,
    fdCell: base === 'courier',
  });

  const covers = fonts.face ? fonts.faceCovers : undefined;
  const pieces = isOwnFont(family, fonts)
    ? [asBase(text)]
    : covers ? coveredPieces(text, covers, asBase, (chunk) => drawnPieces(chunk, family, { ...fonts, face: undefined, faceCovers: undefined }))
    : segmentByFace(text, fonts.fallbacks, { latinBase: standard === 'courier', sansBase: standard === 'helvetica' }).map((segment): DrawnPiece => (segment.fallback
      ? {
        text: segment.fallback.shaped ? segment.text : segment.fallback.shape(segment.text),
        face: segment.fallback.id,
        charSpace: segment.fallback.charSpace,
        fdCell: segment.fallback.monospace,
        ...(segment.fallback.shaped ? { unshaped: segment.fallback.shape } : {}),
      }
      : asBase(segment.text)));

  // The title page is laid out free-flow rather than on the Final Draft cell,
  // and has been since it was written: nothing there is stretched to the cell
  // and nothing is measured by character count.
  if (opts.freeFlow) return pieces.map((piece) => ({ ...piece, charSpace: 0, fdCell: false }));
  return pieces;
}

/** Split `text` into what an embedded face writes itself and what goes to the fallbacks, in order. */
function coveredPieces(
  text: string,
  covers: (codePoint: number) => boolean,
  own: (s: string) => DrawnPiece,
  rest: (s: string) => DrawnPiece[],
): DrawnPiece[] {
  const out: DrawnPiece[] = [];
  let chunk = '';
  let inFace: boolean | null = null;
  const flush = () => {
    if (chunk) out.push(...(inFace ? [own(chunk)] : rest(chunk)));
    chunk = '';
  };
  for (const char of text) {
    const mine = covers(char.codePointAt(0)!);
    if (mine !== inFace) { flush(); inFace = mine; }
    chunk += char;
  }
  flush();
  return out;
}

/**
 * Draw one line of page furniture — a (MORE), a CONT'D, a scene number — in
 * the script's own face, or in the fallback when that face cannot write it.
 */
function drawPlain(
  pdf: jsPDF,
  text: string,
  x: number,
  y: number,
  fonts: FontContext,
  opts: { bold?: boolean } = {},
): void {
  drawPieces(pdf, drawnPieces(text, undefined, fonts), x, y, !!opts.bold, false);
}

/**
 * An element number (utils/elementNumbers), right-aligned 0.15" left of the
 * element's own text on its first line — the gap the scene numbers keep, and
 * the place the editor draws it. `topY` is where the element starts, as
 * renderElement is given it.
 */
function drawElementNumber(pdf: jsPDF, label: string, leftPt: number, topY: number, fonts: FontContext): void {
  pdf.setFontSize(FONT_PT);
  const x = leftPt - 0.15 * PTS_PER_INCH - measurePlain(pdf, label, fonts);
  drawPlain(pdf, label, x, topY + LINE_HEIGHT_PT, fonts);
}

/** How wide a piece of furniture draws, across every face it needs. */
function measurePlain(
  pdf: jsPDF,
  text: string,
  fonts: FontContext,
  opts: { bold?: boolean } = {},
): number {
  return measurePieces(pdf, drawnPieces(text, undefined, fonts), !!opts.bold, false);
}

/**
 * Draw the pieces of one run, left to right, and return where the cursor
 * ended up.
 */
function drawPieces(
  pdf: jsPDF,
  pieces: DrawnPiece[],
  x: number,
  y: number,
  bold: boolean,
  italic: boolean,
): number {
  let cursorX = x;
  for (const piece of pieces) {
    if (piece.text.length === 0) continue;
    setFontStyle(pdf, bold, italic, piece.face);
    // charSpace stretches a monospace face to Final Draft's cell; a
    // proportional one must be drawn at its own advances or the letters come
    // out scattered.
    //
    // `isInputVisual: false` switches off half of jsPDF's own bidi pass, which
    // runs on every text() call whether it is wanted or not.  Left at its
    // default it reverses Arabic a second time, undoing utils/bidi and
    // painting the line back in the order it was typed — and only Arabic, since
    // the same engine ignores Hebrew entirely, so the two scripts came out
    // contradicting each other.  The naming is inherited from Globalize and
    // reads backwards here; what the flag does is stop the reordering while
    // leaving text that is already in presentation forms untouched.  The
    // painted order is asserted end to end in pdfExporter.rtl.test.ts, so a
    // jsPDF upgrade that changes this fails there rather than in a writer's
    // PDF.
    if (piece.unshaped) {
      const run = layoutShaped(pdf, piece.text);
      if (run) {
        cursorX += drawShaped(pdf, run, cursorX, y);
        continue;
      }
      const text = piece.unshaped(piece.text);
      pdf.text(text, cursorX, y, { charSpace: piece.charSpace, isInputVisual: false });
      cursorX += pdf.getTextWidth(text);
      continue;
    }
    pdf.text(piece.text, cursorX, y, { charSpace: piece.charSpace, isInputVisual: false });
    cursorX += pieceWidth(pdf, piece);
  }
  return cursorX;
}

/**
 * A piece as one string to hand jsPDF directly — for text jsPDF itself has to
 * place, such as the rotated watermark. The current face must be the piece's.
 */
function pieceAsString(pdf: jsPDF, piece: DrawnPiece): string {
  if (!piece.unshaped) return piece.text;
  const run = layoutShaped(pdf, piece.text);
  return (run && shapedAsString(run)) ?? piece.unshaped(piece.text);
}

function setFontStyle(pdf: jsPDF, bold: boolean, italic: boolean, face = 'courier'): void {
  if (bold && italic) {
    pdf.setFont(face, 'bolditalic');
  } else if (bold) {
    pdf.setFont(face, 'bold');
  } else if (italic) {
    pdf.setFont(face, 'italic');
  } else {
    pdf.setFont(face, 'normal');
  }
}

/**
 * How wide a piece of text draws.
 *
 * A monospace face keeps Final Draft's fixed 10.33-CPI cell, which is what
 * every indent, centre and page-break calculation in the app is built on — and
 * the DejaVu fallback is monospace precisely so that stays true when a script
 * switches to it.  A proportional face has no such cell, so it is measured — it
 * still sits in the line box the monospace layout assigned, and since Times,
 * Helvetica and Noto Sans Devanagari are all narrower than Courier at the same
 * size, it fits inside it.
 *
 * `getTextWidth` reads whatever face is currently set, so a measured piece has
 * to have its own selected first.
 */
function pieceWidth(pdf: jsPDF, piece: DrawnPiece): number {
  if (piece.fdCell) return piece.text.length * FD_CHAR_WIDTH_PT;
  if (piece.unshaped) {
    const run = layoutShaped(pdf, piece.text);
    return run ? shapedWidth(pdf, run) : pdf.getTextWidth(piece.unshaped(piece.text));
  }
  return pdf.getTextWidth(piece.text);
}

/** Total width of a run's pieces, selecting each face it has to measure. */
function measurePieces(pdf: jsPDF, pieces: DrawnPiece[], bold: boolean, italic: boolean): number {
  let total = 0;
  for (const piece of pieces) {
    if (piece.text.length === 0) continue;
    if (!piece.fdCell) setFontStyle(pdf, bold, italic, piece.face);
    total += pieceWidth(pdf, piece);
  }
  return total;
}

/**
 * Lines of plain text in Helvetica, free-flow, for PDFs laid out on their own
 * terms rather than on the script's cell (the storyboard). Each line is put in
 * the order it is drawn and in the faces that can write it, Arabic and Hebrew
 * reordered and Indic scripts shaped, exactly as the script's own lines are.
 */
export interface FreeFlowText {
  /** How wide `line` (as typed) draws at the current font size. */
  measure(line: string, bold?: boolean, italic?: boolean): number;
  /** Draw `line` (as typed) with its left end at `x`, baseline at `y`. */
  draw(line: string, x: number, y: number, bold?: boolean, italic?: boolean): void;
}

export function freeFlowText(
  pdf: jsPDF, fallbacks: UnicodeFallbacks, family = 'Helvetica',
  face?: { id: string; covers: (codePoint: number) => boolean },
): FreeFlowText {
  const fonts: FontContext = {
    courierSpace: 0, fallbacks, embedded: new Map(), textColors: false,
    ...(face ? { face: face.id, faceCovers: face.covers } : {}),
  };
  const pieces = (line: string, bold: boolean, italic: boolean) => {
    const visual = visualRuns([{ text: line, bold, italic, underline: false }]).map((run) => run.text).join('');
    return drawnPieces(visual, family, fonts, { freeFlow: true });
  };
  return {
    measure: (line, bold = false, italic = false) => measurePieces(pdf, pieces(line, bold, italic), bold, italic),
    draw: (line, x, y, bold = false, italic = false) => { drawPieces(pdf, pieces(line, bold, italic), x, y, bold, italic); },
  };
}

/** A highlight's box, measured from the baseline: one 12pt line. */
const HIGHLIGHT_ASCENT_PT = 9.5;
const HIGHLIGHT_HEIGHT_PT = 12;
// ...and they grow with the script's font size, as the line does.

/**
 * Render a line of TextRun segments at (x, y), using FD Courier character spacing.
 */
function renderLine(
  pdf: jsPDF,
  lineRuns: TextRun[],
  x: number,
  y: number,
  fonts: FontContext,
): void {
  let cursorX = x;
  for (const run of lineRuns) {
    if (run.text.length === 0) continue;
    const pieces = drawnPieces(run.text, run.fontFamily, fonts);
    const ink = fonts.textColors && run.color ? parseCssColor(run.color) : null;
    const fill = fonts.textColors && run.highlight ? parseCssColor(run.highlight) : null;
    // Wrapping hangs the space after a word on the word itself, even when that
    // space was typed unformatted. A highlight or strikethrough that ran on
    // through it would cover a gap the editor leaves bare, so both stop at the
    // last letter. Measured in the run's own faces, as Tamil and the other
    // shaped scripts are proportional.
    const inkWidth = (fill || run.strike)
      ? (() => {
        const trimmed = run.text.replace(/ +$/, '');
        return trimmed === run.text
          ? measurePieces(pdf, pieces, run.bold, run.italic)
          : measurePieces(pdf, drawnPieces(trimmed, run.fontFamily, fonts), run.bold, run.italic);
      })()
      : 0;
    if (fill) {
      // Behind the text, so it is painted first. One line of 12pt type, from
      // just above the capitals to just below the descenders: neighbouring
      // runs' boxes meet edge to edge, as the editor's highlight does.
      const width = inkWidth;
      const prevFill = pdf.getFillColor();
      pdf.setFillColor(fill[0], fill[1], fill[2]);
      pdf.rect(cursorX, y - HIGHLIGHT_ASCENT_PT * FONT_SCALE, width, HIGHLIGHT_HEIGHT_PT * FONT_SCALE, 'F');
      pdf.setFillColor(prevFill);
    }
    // Restored afterwards rather than assumed black: a caller may be drawing
    // in its own ink (the greyed header of a revised page, say).
    const prevText = ink ? pdf.getTextColor() : '';
    const prevDraw = ink ? pdf.getDrawColor() : '';
    if (ink) {
      pdf.setTextColor(ink[0], ink[1], ink[2]);
      // The underline and strikethrough are drawn in the text's own colour.
      pdf.setDrawColor(ink[0], ink[1], ink[2]);
    }
    const nextX = drawPieces(pdf, pieces, cursorX, y, run.bold, run.italic);
    if (run.underline) {
      const ulY = y + 1.5 * FONT_SCALE;
      pdf.setLineWidth(0.5);
      pdf.line(cursorX, ulY, nextX, ulY);
    }
    if (run.strike) {
      // Through the middle of the lowercase letters.
      const stY = y - 3.5 * FONT_SCALE;
      pdf.setLineWidth(0.5);
      pdf.line(cursorX, stY, cursorX + inkWidth, stY);
    }
    if (ink) {
      pdf.setTextColor(prevText);
      pdf.setDrawColor(prevDraw);
    }
    cursorX = nextX;
    if (run.marker) {
      // Raised, small, and advancing nothing: it overhangs into the space that
      // follows, which is what the editor's marker decoration does and what
      // keeps this line the same length in both. See utils/footnotes.
      pdf.setFontSize(8 * FONT_SCALE);
      drawPieces(pdf, drawnPieces(run.marker, undefined, fonts), cursorX, y - 3.5 * FONT_SCALE, false, false);
      pdf.setFontSize(FONT_PT);
    }
  }
}

/** Width of a whole line, for centring and right alignment. */
function measureLine(pdf: jsPDF, lineRuns: TextRun[], fonts: FontContext): number {
  let total = 0;
  for (const run of lineRuns) {
    if (run.text.length === 0) continue;
    total += measurePieces(pdf, drawnPieces(run.text, run.fontFamily, fonts), run.bold, run.italic);
  }
  return total;
}

/** Whether every letter of a line sits on the Courier cell the page is laid out with. */
function onGrid(lineRuns: TextRun[], fonts: FontContext): boolean {
  return lineRuns.every((run) => drawnPieces(run.text, run.fontFamily, fonts).every((piece) => piece.fdCell));
}

/** Lines a title-page image occupies in the editor and the paginator. */
function titleImageLines(attrs: Record<string, unknown> | undefined): number {
  return Math.max(1, Number(attrs?.heightLines) || 8);
}

// --- Main export function ---

export interface PDFExportOptions {
  sceneNumbersVisible?: boolean;
  /**
   * White paper (absent or 'paper'), or the page colors of Dark Pages or
   * Midnight, for a PDF read on screen (utils/pdfScreenColors).
   */
  pageColors?: PdfPageColors;
  /** Sign the saved file (utils/contentCredentials), saying this about AI. Only exportPDF does it: a printed copy has nowhere to carry it. */
  contentCredentials?: AiStatement | null;
  /**
   * Print text in the colours the writer gave it, with its highlights behind
   * (#226). Absent or true prints them, as the Word export does; false prints
   * everything in black on white, for a script going out as a clean copy.
   * The writer's choice is remembered in settingsStore.pdfTextColors.
   */
  textColors?: boolean;
  /**
   * Print the numbers the active format puts on elements other than scene
   * headings (utils/elementNumbers). Absent or false prints none, so a caller
   * that has never heard of them exports exactly what it always did.
   */
  elementNumbersVisible?: boolean;
  /** Document title for header/footer {title} field */
  documentTitle?: string;
  /** Current revision color for {revision} field */
  revisionColor?: string;
  /**
   * Draw an asterisk in the right margin of every line Revision Mode marked.
   * Absent or true draws them — a script with no revisions is unaffected.
   */
  showRevisionMarks?: boolean;
  /** The mark printed beside a revised line — a custom character, or one per
   *  revision. Absent: an asterisk. */
  revisionSettings?: RevisionSettings | null;
  /**
   * Print each revised page on its revision's paper colour (the latest round
   * on the page). Absent or false: every page is white.
   */
  colorRevisedPages?: boolean;
  /**
   * Only the pages that carry a revision — what goes out to cast and crew
   * between full drafts. Throws when the script has none.
   */
  revisedPagesOnly?: boolean;
  /**
   * Printed labels while pages are locked ("12", "12A", "13-14"), from the
   * editor's pagination — which this exporter's own matches page for page.
   * Index 0 is script page 1. Null: pages are numbered. Absent: worked out
   * from the blocks the script anchors and where this layout puts them.
   */
  pageLabels?: string[] | null;
  /**
   * The document's typeface.  Omitted or any Courier keeps the Final Draft
   * Courier output untouched; anything else is what the writer chose, and the
   * script is drawn in the closest face jsPDF embeds.
   */
  documentFont?: string;
  /**
   * Printing script notes. Absent — the usual case — and this exporter is
   * byte-for-byte what it was before footnotes existed.
   */
  footnotes?: FootnotePlan | null;
  /**
   * Whether the title page is drawn at all. Absent or true keeps it.
   *
   * The writer's own preference, not the document's: rendered output — this,
   * print and DOCX — honours it, while the interchange formats (FDX, Fountain,
   * Fade In/OSF and .odraft) always carry the title-page data whatever it says.
   * Sending a script to a producer who wants the pages and nothing else should
   * not edit the script (issue #98).
   */
  includeTitlePage?: boolean;
  /**
   * The format to lay the script out by — its page breaks, spacing, line
   * spacing and element numbering — for a script that is not the one open in
   * the editor (a project's saved scripts). Absent: the editor's format.
   */
  template?: FormattingTemplate | null;
  /** With `template`: the scene heading spacing the script pins, in points. */
  sceneHeadingSpaceBefore?: number | null;
  /**
   * Told how a font fetch is going, for the faces that are not in the bundle.
   *
   * Only CJK is: those families are 5-10 MB, far too large to ship to every
   * user, so the first export of a Chinese, Japanese or Korean script fetches
   * one.  That takes long enough that saying nothing reads as a hang.  Every
   * other script is bundled and reports nothing at all.
   */
  onFontProgress?: ProgressHandler;
  /**
   * Text laid across every page — a recipient's name, "CONFIDENTIAL" — so a
   * leaked copy says whose it was. Absent or blank: no watermark.
   */
  watermark?: PdfWatermark | null;
  /**
   * A password to open the file, and what a reader may do once it is open.
   * Absent: an ordinary unencrypted PDF.
   */
  security?: PdfSecurity | null;
  /**
   * Only the pages holding certain elements — sides for an audition, or every
   * page a character speaks on. Pages keep the numbers they have in the full
   * script. Throws when nothing matches.
   */
  pageSelection?: PdfPageSelection | null;
  /**
   * Only the first this many script pages: the excerpt a contest or the Black
   * List asks for. The title page goes with them when it is printed. Absent or
   * 0: every page.
   */
  firstPages?: number | null;
  /**
   * Draw the numbers the header/footer template puts on the page. Absent or
   * true prints them; false leaves the rest of the furniture (title, revision,
   * date) in place and drops only `{page}` and `{pages}`.
   */
  pageNumbers?: boolean;
  /**
   * Write a tagged PDF for screen readers (utils/pdfTags). Absent: the
   * Settings › Accessibility switch decides. Pages put two or more to a sheet
   * are never tagged.
   */
  tagged?: boolean;
  /**
   * Put the finished pages in a grid of cells on each sheet, each page scaled
   * to its cell — index cards, one or four to a sheet. See pdfTwoUp.
   * Absent: one page per sheet, as laid out.
   */
  sheet?: SheetGrid | null;
  /**
   * Characters whose cues, parentheticals and dialogue are highlighted, each
   * in its own colour (utils/characterHighlight) — an actor's copy. Drawn even
   * when `textColors` is false, which then drops only the writer's own colours.
   */
  highlightCharacters?: readonly string[];
  /**
   * Draw the act and sequence colour bands in the left margin
   * (utils/structureBands). Absent or false draws none.
   */
  structureBands?: boolean;
  /**
   * The cast, songs, sets and revision history (utils/frontPages), between the title
   * page and page 1. Like the title page they carry no number and are not
   * counted. Absent or empty draws none.
   */
  frontPages?: readonly FrontPage[] | null;
  /** The setups to line the script with (utils/linedScriptPdf). Absent or empty draws none. */
  linedSetups?: readonly Setup[] | null;
  /**
   * Make a prompt copy: the pages a little smaller, with this book's cues and
   * moves beside them (utils/promptCopyPdf). Absent or empty leaves them as they are.
   */
  promptBook?: PromptBook | null;
}

export interface PdfPageSelection {
  /**
   * Whether the top-level element at this index of the document belongs in the
   * selection. A page is kept when anything on it does. For an AV table, `row`
   * asks about one of its rows.
   */
  keep: (srcIndex: number, row?: number) => boolean;
  /**
   * Strike through what is on a kept page but not selected — the rest of the
   * page around an audition scene — as sides are printed.
   */
  crossOutOthers?: boolean;
  /** The error thrown when no page is kept. */
  emptyMessage?: string;
  /**
   * Two pages side by side on each landscape sheet, scaled to fit — sides as
   * they are handed out on set. Each page keeps its own numbers. See pdfTwoUp.
   */
  twoUp?: boolean;
}

/** Resolve dynamic field placeholders in header/footer text. Shared with the
 *  editor and the settings preview so all three render a template identically. */
const resolveFields = resolveHFFields;

/** A rendered PDF: the bytes, and what to call the file they belong in. */
export interface RenderedPDF {
  bytes: Uint8Array;
  filename: string;
  /**
   * Something the writer has to be told about the file they just got.
   *
   * Two things qualify: a bundled face that would not load, which leaves the
   * script it was for blank on the page — the shape issue #128 was reported
   * in, a PDF that had simply lost its dialogue, and it must never be silent
   * again, on any platform — and a title page too long for its sheet, whose
   * overflowing lines and images are left out — and setups lined on a guess.
   */
  warning?: string;
  /**
   * The script pages that carry revision marks, in page order, each with its
   * printed number ("12", "12A") and every revision on it. Empty when nothing
   * is revised or marks were not drawn.
   */
  revisedPages?: RevisedPage[];
  /** The printed number of the page a top-level block of the script starts on ("12", "12A"); '' on the title page. */
  pageLabelOf?: (nodeIndex: number) => string;
}

/** A revised page: its printed number and the revision colours on it. */
export interface RevisedPage {
  label: string;
  colors: string[];
}

/**
 * What to tell the writer about `fallbacks`, or nothing when all is well.
 *
 * Two different failures, and the difference matters to whoever reads it. A
 * face that would not load is a bad day — the network, a blocked request — and
 * exporting again may well fix it. A script with no face at all will not fix
 * itself, and the writer is better off knowing that now than after sending the
 * file to a producer.
 */
function fallbackWarning(fallbacks: UnicodeFallbacks): string | undefined {
  const parts: string[] = [];

  if (fallbacks.missing.length > 0) {
    parts.push(t('messages:pdfFonts.missing', { fonts: fallbacks.missing.join(t('messages:pdfFonts.and')) }));
  }

  if (fallbacks.unsupported.length > 0) {
    const names = fallbacks.unsupported.join(t('messages:pdfFonts.and'));
    parts.push(t('messages:pdfFonts.unsupported', { scripts: names }));
  }

  return parts.length > 0 ? parts.join(' ') : undefined;
}

/** The cues and moves whose place on the PDF is a guess, for the stage manager to check. */
function marksWarning(notes: ReturnType<typeof marginNotes>): string | undefined {
  const count = notes.filter((note) => note.check).length;
  return count > 0 ? t('tools:promptBook.checkPlaces', { count }) : undefined;
}

/** The setups whose lines on the PDF are a guess, by slate, for the writer to check. */
function setupsWarning(lines: readonly Tramline[]): string | undefined {
  const slates = lines.filter((line) => line.check).map((line) => line.slate || '?');
  return slates.length > 0 ? t('tools:shootLog.checkSetups', { slates: slates.join(', ') }) : undefined;
}

/**
 * jsPDF turns a `format` to portrait unless told otherwise, so a page wider
 * than it is tall — a landscape layout, an index card — has to say so.
 * Portrait pages say nothing, as they always did.
 */
const landscapeOption = (width: number, height: number) => (width > height ? { orientation: 'landscape' as const } : {});

/**
 * Lay the script out as a PDF and hand back the bytes.
 *
 * Split out from exportPDF because the file is no longer only ever destined
 * for disk: on iOS and Android it is also what File → Print sends to the
 * system printer (issues #97, and Android's silent Print), and those want the
 * bytes rather than a save dialog. Everything about the document itself —
 * pagination, fonts, headers, footnotes — lives here, so print and export can
 * never drift apart.
 */
export async function renderPDF(doc: JSONContent, title: string, layout: PageLayout, options?: PDFExportOptions): Promise<RenderedPDF> {
  setFontScale(fontScaleOf(layout));
  try {
    return await renderPDFAtScale(doc, title, layout, options);
  } finally {
    setFontScale(1);
  }
}

async function renderPDFAtScale(doc: JSONContent, title: string, layout: PageLayout, options?: PDFExportOptions): Promise<RenderedPDF> {
  const filename = `${sanitizeExportFilename(title)}.pdf`;

  // Labels for numbered elements, on a copy. The very same document comes back
  // when nothing is numbered, so nothing below can tell the difference.
  const unnumbered = doc;
  doc = withElementNumbers(doc, {
    visible: options?.elementNumbersVisible !== false,
    // Omitted options preserve stored references without enabling counters.
    ...(options?.elementNumbersVisible === undefined ? { rules: {} }
      : options.template ? { rules: numberingRulesOf(options.template.rules) } : {}),
    sceneNumbersVisible: options?.sceneNumbersVisible === true,
    // An inline number (PANEL 3) prints as the start of its line.
    inlineAsText: true,
  });

  const highlighting = !!options?.highlightCharacters?.length;
  if (highlighting) {
    doc = highlightCharacterLines(doc, options!.highlightCharacters!, { clean: options!.textColors === false, cues: unnumbered });
  }

  if (!doc || !doc.content || doc.content.length === 0) {
    const pdf = new jsPDF({
      unit: 'pt',
      format: [layout.pageWidth * PTS_PER_INCH, layout.pageHeight * PTS_PER_INCH],
      ...landscapeOption(layout.pageWidth, layout.pageHeight),
    });
    return { bytes: new Uint8Array(pdf.output('arraybuffer')), filename };
  }

  const pageWidthPt = layout.pageWidth * PTS_PER_INCH;
  // Which revision each sheet carries, for coloured paper and revised-only
  // output: every mark drawn records the latest round on its sheet.
  const sheetRevisions = new Map<number, string>();
  // Every round on each sheet, for the revision cover sheet's page lists.
  const sheetColors = new Map<number, Set<string>>();
  const revisionMarkX: RevisionMarker | null = options?.showRevisionMarks === false ? null : {
    x: revisionMarkXPt(pageWidthPt),
    settings: options?.revisionSettings ?? null,
    onMark: (color) => {
      const latest = latestRevision([sheetRevisions.get(pageNumber), color]);
      sheetRevisions.set(pageNumber, latest ?? sheetRevisions.get(pageNumber) ?? '');
      if (color) {
        const set = sheetColors.get(pageNumber) ?? new Set<string>();
        set.add(findRevisionColor(color)?.name ?? color);
        sheetColors.set(pageNumber, set);
      }
    },
  };
  const pageHeightPt = layout.pageHeight * PTS_PER_INCH;
  const topMarginPt = layout.topMargin;
  const bottomMarginPt = layout.bottomMargin;
  const usableBottomPt = pageHeightPt - bottomMarginPt;
  // "Mores & Continueds" config for page-break (MORE)/(CONT'D) markers.
  const mc = resolveMoresContds(layout);
  // Line spacing (utils/lineSpacing): how far apart each element's lines are
  // drawn, from the same template the editor paginates with.
  const lineSpacing = options?.template ? lineSpacingResolver(options.template) : getLineSpacing();
  const template = options?.template ?? activeTemplate();
  const firstLineIndents = template;
  // Each element's case, weight and alignment, for this render only (utils/printStyle).
  const printStyle = printStyleResolver(template);
  // A format that sets the speech beside the name prints on its own columns;
  // every other format keeps the standard screenplay ones (utils/speechBeside).
  const columns = templateColumns(template);
  const besideIds = besideSpeechIds(template);
  /** An element's column, in inches from the page's left edge. */
  const indentsOf = (typeName: string, elementId: string): [number, number] =>
    columns?.[elementId] ?? FD_INDENTS[typeName] ?? FD_INDENTS.general;
  /** Characters to a line in that column — the measure pagination uses. */
  const cplOf = (typeName: string, elementId: string): number => {
    const column = columns?.[elementId];
    return column
      ? scaledCpl(columnCharsPerLine(column), FONT_SCALE, column[1] - column[0])
      : charsPerLine(typeName);
  };
  /** The pitch of an element's lines, in points — 12 at standard spacing. */
  const lineHeightPtOf = (n: { typeName: string; attrs?: Record<string, unknown> }): number =>
    LINE_HEIGHT_PT * lineSpacing.multiplierOf({ type: n.typeName, attrs: n.attrs });

  const encryption = pdfEncryption(options?.security);
  /** A new page's arguments: its size, and for a landscape page its orientation. */
  const pageFormat: [[number, number]] | [[number, number], 'landscape'] = pageWidthPt > pageHeightPt
    ? [[pageWidthPt, pageHeightPt], 'landscape']
    : [[pageWidthPt, pageHeightPt]];
  const pdf = new jsPDF({
    unit: 'pt',
    format: [pageWidthPt, pageHeightPt],
    ...landscapeOption(pageWidthPt, pageHeightPt),
    ...(encryption ? { encryption } : {}),
  });
  // Tagged for screen readers (utils/pdfTags): headings, paragraphs and
  // pictures in reading order; headers, page numbers and marks are skipped.
  // Pages composed onto sheets keep no structure, so those files are not.
  // Only when the writer turned it on (Settings › Accessibility), since it
  // reaches into jsPDF's internals and makes every file PDF 1.4.
  const tags = !(options?.tagged ?? tagPdfsOn()) || options?.pageSelection?.twoUp || options?.sheet
    ? null
    : tagPdf(pdf, { language: documentLanguage(doc), title });
  // Revision marks drawn inside a tag wait for it to close, so they are artifacts.
  let pendingMarks: Array<() => void> | null = null;
  if (tags && revisionMarkX) revisionMarkX.place = (draw) => (pendingMarks ? pendingMarks.push(draw) : draw());
  const withMarksAfter = (draw: () => void): void => {
    pendingMarks = [];
    try {
      draw();
    } finally {
      const marks = pendingMarks;
      pendingMarks = null;
      marks.forEach((mark) => mark());
    }
  };
  const tag = (role: PdfRole, draw: () => void, opts?: TagOptions): void =>
    (tags ? withMarksAfter(() => tags.tag(role, draw, opts)) : draw());
  /** A picture: described, or skipped when the writer marked it decorative. */
  const tagPicture = (attrs: Record<string, unknown> | undefined, draw: () => void): void => {
    const alt = readAltText(attrs);
    if (!tags || alt.decorative) draw();
    else tags.tag('Figure', draw, exportAlt(alt));
  };

  // Printing notes reach a file only when the writer asked them to. One flag,
  // read from the same resolver the editor reads, so turning it off restores
  // exactly today's output.
  const plan = options?.footnotes && options.footnotes.settings.includeInExports
    ? options.footnotes
    : null;

  const documentFont = options?.documentFont;
  pdf.setFontSize(FONT_PT);

  // Character spacing adjustment: make jsPDF Courier match FD Courier (10.33 CPI).
  // Measured on Courier itself, since that is what it is applied to.
  pdf.setFont('courier', 'normal');
  const courierSpace = FD_CHAR_WIDTH_PT - pdf.getTextWidth('M');
  pdf.setFont(pdfFontFor(documentFont), 'normal');

  // Build the body node list, separating the title-page region: the leading run
  // of titlePage + image nodes. The title page renders its nodes in DOCUMENT
  // ORDER (free-flow / WYSIWYG), matching the editor and DOCX.
  const nodes: NodeInfo[] = [];
  interface TitleItem {
    kind: 'text' | 'image';
    field?: string;
    text?: string;
    titleSize?: number;
    font?: string;
    attrs?: Record<string, unknown>;
  }
  const titleItems: TitleItem[] = [];

  // Where the title page ends. Shared with the paginator, the DOCX exporter and
  // the Title Page dialog so all four agree even when something stray sits above
  // the title (issue #52) — see utils/titlePageRegion.
  const docNodes = doc.content;
  const region = findTitlePageRegion(
    docNodes.map(node => titlePageNodeInfo(node.type || 'general', getPlainText(extractRuns(node)), node.attrs)),
  );
  // Excluding the title page has to drop the region outright. It cannot lean on
  // the `!hasTitlePage` path below: that one exists for a region that was never
  // a title page in the first place, so it keeps whatever carries text as body
  // content — which here would print the title as the first line of page 1.
  const excludeTitlePage = options?.includeTitlePage === false;
  const hasTitlePage = region.isReal && !excludeTitlePage;
  const dropTitleRegion = region.isReal && excludeTitlePage;

  docNodes.forEach((node, index) => {
    const typeName = node.type || 'general';

    if (dropTitleRegion && index < region.length) return;

    // Fountain's Sections and Notes are outline, not script. The spec is
    // explicit that they stay in the file and off the printed page, and
    // pagination already counts them as nothing — so the PDF must not draw
    // them, or the file would run longer than the page count on screen.
    if (isNonPrintingType(typeName)) return;

    if (hasTitlePage && index < region.length) {
      if (typeName === 'screenplayImage') {
        titleItems.push({ kind: 'image', attrs: (node.attrs || {}) as Record<string, unknown> });
      } else {
        const titleRuns = extractRuns(node);
        // A node absorbed into the region that is not a title-page node is a
        // stray blank line; render it as a spacer, never as the title.
        const field = typeName === 'titlePage' ? ((node.attrs?.field as string) || 'title') : 'blank';
        titleItems.push({
          kind: 'text',
          field,
          text: getPlainText(titleRuns),
          titleSize: Number(node.attrs?.tpTitleFontSize) || 12,
          attrs: node.attrs,
          // The title page is where a display face earns its keep, so the line
          // is drawn in the font its text carries rather than the document's.
          // One font per line: the page is flattened to plain text here, as it
          // has been since it was laid out free-flow.
          font: titleRuns.find((r) => r.text.trim() && r.fontFamily)?.fontFamily
            ?? printStyle(titlePageRuleId(titlePageStyleField(field))).fontFamily ?? undefined,
        });
      }
      return;
    }

    // Nothing worth a title page: the region's nodes are body content after all.
    // Blank title-page spacers are dropped rather than printed as a screenful of
    // empty lines, but anything carrying text is kept — the old code threw the
    // whole region away and lost it.
    if (!hasTitlePage && typeName === 'titlePage' && getPlainText(extractRuns(node)).trim() === '') {
      return;
    }

    // An AV body is a table and cannot be flattened into a run list — it gets
    // its own draw pass below, which needs the node itself. Dual dialogue is
    // two columns and cannot either: flattening it asked `jsonBlockRuns` for
    // the text of a node whose children are columns, which is none, so the
    // block came out of the exporter empty and the speeches were simply
    // missing from the PDF.
    if (typeName === 'avBlock' || typeName === 'dualDialogue') {
      nodes.push({ typeName, runs: [], plainText: '', attrs: node.attrs as Record<string, unknown> | undefined, raw: node, srcIndex: index });
      return;
    }

    const rawRuns = extractRuns(node);
    const elementId = elementIdOf({ type: typeName, attrs: node.attrs as Record<string, unknown> | undefined });
    const styled = applyTypeStyles(rawRuns, printStyle(elementId));
    // References anchored in this block. A superscript rides beside the text
    // and advances nothing; a bracketed one is spliced in as real characters,
    // padded to the width the editor reserved — see utils/footnotes.
    const refs = plan?.refsByNode.get(index);
    const marked = refs && refs.length > 0
      ? applyFootnoteMarkers(styled, refs, plan!.settings.markerStyle, plan!.markerWidth)
      : styled;
    // A first-line indent is drawn and measured as leading spaces, exactly as
    // pagination counts it; fragment offsets step back over it below.
    const indent = firstLineColumns(firstLineIndents, elementId, FONT_SCALE);
    const runs: TextRun[] = indent > 0
      ? [{ text: ' '.repeat(indent), bold: false, italic: false, underline: false }, ...marked]
      : marked;
    const text = getPlainText(runs);
    const cpl = cplOf(typeName, elementId);
    const pageLines = Math.floor((pageHeightPt - topMarginPt - bottomMarginPt) / LINE_HEIGHT_PT);
    const cueLines =
      (typeName === 'dialogue' || typeName === 'lyrics') && mc.dialogueBreakContd ? 1 : 0;
    // Measured in 12pt lines, as the editor measures it: a paragraph drawn at
    // double spacing fills a page with half as many lines of text.
    const lineMul = lineSpacing.multiplierOf({ type: typeName, attrs: node.attrs as Record<string, unknown> | undefined });
    const oversized = SPLIT_PARAGRAPH_TYPES.has(typeName) && getTextLines(text, cpl) * lineMul + cueLines > pageLines;
    if (oversized) {
      const fragments = paragraphFragments(text, cpl);
      fragments.forEach((fragment, part) => {
        const attrs =
          part > 0
            ? {
                ...node.attrs,
                startsNewPage: false,
                lockedPage: null,
                lockedPageMid: false,
                elementNumber: null,
              }
            : node.attrs;
        nodes.push({
          typeName,
          runs: sliceParagraphRuns(runs, fragment.from, fragment.to),
          plainText: fragment.text,
          attrs,
          srcIndex: index,
          fragmentWrapped: fragment.lines.flatMap((line) =>
            wrapForDrawing(
              sliceParagraphRuns(runs, line.from, line.to),
              Infinity,
              printStyle(elementId).uppercase,
            ),
          ),
          continuation: part > 0,
          fragmentFrom: originalTextOffset(plan, index, Math.max(0, fragment.from - indent)),
          fragmentTo: originalTextOffset(plan, index, Math.max(0, fragment.to - indent)),
        });
      });
    } else
      nodes.push({
        typeName,
        runs,
        plainText: getPlainText(rawRuns),
        attrs: node.attrs as Record<string, unknown> | undefined,
        srcIndex: index,
      });
  });

  // Header and footer text, resolved once the page count is known but written
  // from strings that are already fixed here.
  const hf = resolveHeaderFooter(layout);
  const hContent = options?.pageNumbers === false ? withoutPageFields(hf.headerContent) : hf.headerContent;
  const fContent = options?.pageNumbers === false ? withoutPageFields(hf.footerContent) : hf.footerContent;
  const docTitle = options?.documentTitle || title;
  const revColor = options?.revisionColor || '';

  // Anything the built-in faces cannot encode — Cyrillic, Greek, and the rest —
  // is drawn in an embedded font instead. Which styles of it to embed is known
  // only from the text itself, so every string this export will draw is
  // collected first, with the style it will be drawn in.
  const drawn: StyledText[] = [];
  for (const node of nodes) {
    for (const run of node.runs) {
      drawn.push({ text: run.text, bold: run.bold, italic: run.italic, sans: isSansFamily(run.fontFamily || documentFont) });
    }
    // A dialogue block broken across a page repeats the character name.
    if (node.typeName === 'character') drawn.push({ text: node.plainText, sans: isSansFamily(documentFont) });
    // A block that draws itself carries its text below the run list.
    if (node.raw) collectNestedText(node.raw, drawn, printStyle, documentFont);
  }
  for (const it of titleItems) {
    if (it.kind === 'text') drawn.push({ text: it.text || '', bold: it.field === 'title', sans: isSansFamily(it.font || documentFont) });
  }
  for (const page of options?.frontPages ?? []) {
    // The title and heading are drawn in capitals, which can need other letters.
    drawn.push({ text: page.title.toUpperCase(), bold: true }, { text: docTitle.toUpperCase(), bold: true });
    for (const column of page.columns) {
      if (column.heading) drawn.push({ text: column.heading, bold: true });
      for (const row of column.rows) drawn.push({ text: row.text, bold: row.bold }, { text: row.value ?? '' }, { text: row.number ?? '' }, { text: row.page ?? '' });
    }
  }
  if (plan) {
    // Every string this export will draw has to be declared here or a face
    // that cannot encode it is never embedded — the dagger and the section
    // sign in the symbol format are outside Latin-1, and so is most citation
    // text that is not English.
    for (const ref of plan.refs) drawn.push({ text: ref.label });
    for (const entry of plan.entries) {
      drawn.push({ text: entry.entryLabel });
      for (const b of entry.blocks) drawn.push({ text: noteBlockText(b) });
    }
  }
  // Only a script that has revisions draws a mark; asking for a custom mark's
  // face otherwise fetches a font no page uses.
  if (revisionMarkX && docNodes.some((n) => blockRevision(n) !== null)) {
    drawn.push({ text: revisionMarkFor(revisionMarkX.settings, null), bold: true });
    for (const c of REVISION_COLORS) drawn.push({ text: revisionMarkFor(revisionMarkX.settings, c.name), bold: true });
  }
  // From the script as written: a number at the start of a line is not among the words a setup keeps.
  const setupLines = options?.linedSetups?.length ? tramlines(unnumbered, options.linedSetups) : [];
  for (const line of setupLines) drawn.push({ text: line.slate, bold: true });
  const promptCopy = hasMarks(options?.promptBook);
  const promptNotes = marginNotes(options?.promptBook, unnumbered);
  for (const note of promptNotes) drawn.push({ text: note.label, bold: true, sans: true }, { text: note.text, sans: true });
  const watermark = options?.watermark?.text?.trim() ? options.watermark : null;
  if (watermark) drawn.push({ text: watermark.text.trim(), bold: watermark.style !== 'footer' });
  drawn.push(
    { text: mc.moreText }, { text: mc.contdText },
    { text: docTitle }, { text: revColor }, { text: new Date().toLocaleDateString() },
    ...[hContent, fContent].flatMap((c) => [{ text: c.left }, { text: c.center }, { text: c.right }]),
  );

  // Page furniture, notes and the rest are drawn in the script's own face.
  for (const item of drawn) if (item.sans === undefined) item.sans = isSansFamily(documentFont);

  // Fonts the writer installed themselves are embedded outright, so a script
  // set in one exports as that font rather than as the nearest built-in.
  const usedFamilies = new Set<string>();
  if (documentFont) usedFamilies.add(documentFont);
  for (const node of nodes) {
    for (const run of node.runs) if (run.fontFamily) usedFamilies.add(run.fontFamily);
  }
  for (const it of titleItems) if (it.font) usedFamilies.add(it.font);

  const fonts: FontContext = {
    documentFont,
    courierSpace,
    // The bundled faces first, then — on the desktop app — an installed font
    // for whatever they cannot write (symbols, emoji, rare scripts).
    fallbacks: await embedSystemFonts(
      pdf,
      await embedUnicodeFonts(pdf, requiredUnicodeFaces(drawn), FD_CHAR_WIDTH_PT, {
        unsupported: unsupportedScripts(drawn),
        onProgress: options?.onFontProgress,
      }),
      drawn,
    ),
    embedded: embedCustomFonts(pdf, usedFamilies),
    textColors: options?.textColors !== false || highlighting,
  };

  let currentY = topMarginPt;
  let pageNumber = 1;
  let isFirstElement = true;

  /**
   * Where each element was drawn: its sheet and its vertical extent. Only
   * kept when a page selection needs it — to know which sheets hold the
   * selected elements, and what on them to cross out.
   */
  const placements: Placement[] | null = options?.pageSelection || options?.structureBands || setupLines.length || promptCopy ? [] : null;
  /** The sheet each top-level block starts on, for locked page labels, and the one it ends on, for bookmarks. */
  const firstSheet = new Map<number, number>();
  const lastSheet = new Map<number, number>();
  const place = (srcIndex: number, top: number, bottom: number, lines?: PlacedLine[]): void => {
    if (!firstSheet.has(srcIndex)) firstSheet.set(srcIndex, pageNumber);
    lastSheet.set(srcIndex, pageNumber);
    placements?.push({ srcIndex, sheet: pageNumber, top, bottom, ...(lines?.length ? { lines } : {}) });
  };

  /** Told to the writer with the file when part of the title page was left off. */
  let titlePageWarning: string | undefined;

  // Pre-load title-page images (rendered in document order).
  const titleImgData = new Map<number, { dataUrl: string; wPt: number; hPt: number; lines: number }>();
  if (hasTitlePage) {
    const contentW = pageWidthPt - (layout.leftMargin + layout.rightMargin) * PTS_PER_INCH;
    for (let k = 0; k < titleItems.length; k++) {
      const it = titleItems[k];
      if (it.kind !== 'image') continue;
      const url = resolveImageUrl(it.attrs || {});
      if (!url) continue;
      const d = await loadImageData(url);
      if (!d) continue;
      const widthPx = Number(it.attrs?.width) || 0;
      let wPt = widthPx > 0 ? widthPx * 0.75 : Math.min(d.width * 0.75, contentW * 0.6);
      wPt = Math.min(wPt, contentW);
      const aspect = d.height / (d.width || 1);
      const hPt = wPt * aspect;
      // The lines the editor and the paginator give it, never fewer than it
      // needs to be drawn without running into the line below.
      const lines = Math.max(titleImageLines(it.attrs), imageHeightLines(wPt / PT_PER_PX, aspect));
      titleImgData.set(k, { dataUrl: d.dataUrl, wPt, hPt, lines });
    }
  }

  // Render the title page in document order (free-flow), top-to-bottom.
  if (hasTitlePage) {
    const centerX = pageWidthPt / 2;
    const leftX = layout.leftMargin * PTS_PER_INCH;
    const rightX = pageWidthPt - layout.rightMargin * PTS_PER_INCH;
    const bottom = pageHeightPt - bottomMarginPt;
    let y = topMarginPt;
    let dropped = 0;
    let droppedImages = 0;
    for (let k = 0; k < titleItems.length; k++) {
      const it = titleItems[k];
      if (it.kind === 'image') {
        const im = titleImgData.get(k);
        // Advance by whole 12pt lines, as the editor counts the image — not by
        // its drawn height, which left every line below it up to a line and a
        // half higher in the PDF than on screen. A picture that could not be
        // loaded keeps its space, as the editor's placeholder does.
        const advance = (im?.lines ?? titleImageLines(it.attrs)) * IMAGE_LINE_HEIGHT_PX * PT_PER_PX;
        if (im && y + im.hPt <= bottom) {
          const align = (it.attrs?.align as string) || 'center';
          const x = align === 'left' ? leftX : align === 'right' ? rightX - im.wPt : centerX - im.wPt / 2;
          tagPicture(it.attrs, () => pdf.addImage(im.dataUrl, 'PNG', x, y, im.wPt, im.hPt));
        } else if (im) {
          droppedImages++;
        }
        y += advance;
      } else {
        const isTitle = it.field === 'title';
        const custom = it.attrs?.tpCustom === true;
        const align = titlePageAlignment(it.field ?? 'blank', it.attrs?.tpAlign);
        const customSize = titlePageTextSize(it.field ?? 'blank', it.titleSize);
        const lineH = custom || isTitle ? customSize : LINE_HEIGHT_PT;
        pdf.setFontSize(custom || isTitle ? customSize : FONT_PT);
        const centeredX = custom ? (leftX + rightX) / 2 : centerX;
        const x = align === 'left' ? leftX : align === 'right' ? rightX : centeredX;
        const value = isTitle ? (it.text || '').toUpperCase() : (it.text || '');
        const lines = custom
          ? titlePageTextLines(value, layout.pageWidth - layout.leftMargin - layout.rightMargin, customSize)
          : value.split('\n');
        for (const line of lines) {
          // Per line, so a Cyrillic title above a Latin credit each get a face
          // that can write them — and a line that needs two faces is drawn and
          // aligned piece by piece, since jsPDF's own `align` can only measure
          // one. Measured widths, free-flow: the same numbers jsPDF's `align`
          // was reaching for when this drew every line in a single face.
          if (line && y + lineH <= bottom) {
            const pieces = drawnPieces(line, it.font, fonts, { freeFlow: true });
            const w = measurePieces(pdf, pieces, isTitle, false);
            const startX = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
            tag(isTitle ? 'H1' : 'P', () => drawPieces(pdf, pieces, startX, y + lineH, isTitle, false));
          } else if (line) {
            dropped++;
          }
          y += lineH;
        }
        pdf.setFontSize(FONT_PT);
        // No inter-element gap. The title page is built as a fixed number of
        // 12pt lines (see buildTitlePageBlocks), and an extra 4pt per element
        // added up to a third of a page over ~50 of them — enough that the
        // draft, contact, copyright and notes block ran off the bottom and was
        // silently skipped by the bounds check above (issue #52).
      }
    }
    if (dropped > 0 || droppedImages > 0) {
      // The Title Page dialog refuses a custom page that runs past the bottom
      // margin, so this is a page laid out some other way — an import, or a
      // standard page with tall images. The writer has to hear about it: the
      // PDF is missing part of its title page.
      console.warn(
        `[pdf] title page overflow in "${title}": ${dropped} text line(s) and ${droppedImages} image(s) `
        + `past the bottom margin (${bottom.toFixed(1)}pt) were not drawn; content reached ${y.toFixed(1)}pt `
        + `over ${titleItems.length} title-page block(s).`,
      );
      titlePageWarning = t('format:titlePage.pdfOverflow');
    }

    // Start the screenplay on a fresh sheet. This is physical page 2 of the
    // file; it is script page 1, and the header/footer pass below numbers it
    // that way so the PDF agrees with the page count in the editor.
    pdf.addPage(...pageFormat);
    pageNumber = 2;
    currentY = topMarginPt;
  }

  let frontSheets = 0;
  if (options?.frontPages?.length) {
    const pieces = (text: string, bold: boolean) => drawnPieces(
      visualRuns([{ text, bold, italic: false, underline: false }]).map((run) => run.text).join(''), undefined, fonts);
    pdf.setFontSize(FONT_PT);
    frontSheets = drawFrontPages(options.frontPages, docTitle, {
      left: layout.leftMargin * PTS_PER_INCH,
      right: pageWidthPt - layout.rightMargin * PTS_PER_INCH,
      top: topMarginPt,
      bottom: usableBottomPt,
      lineHeight: LINE_HEIGHT_PT,
    }, {
      measure: (text, bold) => measurePieces(pdf, pieces(text, bold), bold, false),
      draw: (text, x, y, bold) => { drawPieces(pdf, pieces(text, bold), x, y, bold, false); },
      tag,
      newSheet: () => { pdf.addPage(...pageFormat); },
    });
    pdf.addPage(...pageFormat);
    pageNumber += frontSheets;
    currentY = topMarginPt;
  }

  // Footnotes owed by the page being laid out, and any lines carried in from
  // the page before. The usable bottom moves up to make room for them, so the
  // reserve is taken from the same place the editor takes it — the content
  // area — and the two page counts stay equal.
  const drawFootnotes = !!plan;
  let pageEntries: FootnoteEntry[] = [];
  /** Parts of a note still to be drawn, continuing onto the next page. */
  let pendingSlices: NoteSlice[] = [];
  const linesPerPage = Math.floor((pageHeightPt - topMarginPt - bottomMarginPt) / LINE_HEIGHT_PT);
  /**
   * The foot of the text area, for deciding what fits.
   *
   * The editor gives a page `linesPerPage` whole 12pt lines; the sheet usually
   * has a sliver more (A4 holds 58.16). At standard spacing every element ends
   * on a whole line, so the sliver never fits anything and the two agree. Line
   * spacing ends elements on eighths of a line, and an element ending in the
   * sliver would fit here and not on screen — so then the foot is the
   * editor's. Left alone at standard spacing so those PDFs stay as they were.
   */
  const textBottomPt = lineSpacing.standard
    ? usableBottomPt
    : Math.min(usableBottomPt, topMarginPt + linesPerPage * LINE_HEIGHT_PT);

  function reserveLines(): number {
    if (!drawFootnotes) return 0;
    return packFootnotePage(pendingSlices, pageEntries, linesPerPage).reserve;
  }

  /** Where the script has to stop on this page. */
  function bottomPt(): number {
    return textBottomPt - reserveLines() * LINE_HEIGHT_PT;
  }

  /**
   * Every line a note occupies, so a slice of it can be drawn on its own.
   * The label opens the first line, exactly as `footnoteEntryLines` measured it.
   */
  function noteLines(entry: FootnoteEntry, label: string | null): TextRun[][] {
    const out: TextRun[][] = [];
    const wrap = (text: string, bold = false) => {
      for (const line of wrapForDrawing(
        [{ text, bold, italic: false, underline: false }], FOOTNOTE_CPL, false,
      )) out.push(line as TextRun[]);
    };
    let first = true;
    if (entry.title) {
      wrap(label ? `${label} ${entry.title}` : entry.title, true);
      first = false;
    }
    for (const b of entry.blocks) {
      if (b.kind === 'image') continue; // measured by height, not drawn here
      const text = noteBlockText(b);
      wrap(label && first ? `${label} ${text}` : text);
      first = false;
    }
    if (out.length === 0 && label) wrap(label);
    return out;
  }

  /**
   * Draw this page's footnotes, bottom-aligned on the content area's edge.
   *
   * Only this page's share of each note is drawn — a note longer than the room
   * the page can spare continues at the foot of the next one, which is both
   * what Word does and what stops it overflowing into the script.
   */
  function flushFootnotes(): void {
    if (!drawFootnotes) return;
    const fill = packFootnotePage(pendingSlices, pageEntries, linesPerPage);
    pendingSlices = fill.pending;
    pageEntries = [];
    if (fill.reserve === 0) return;

    const leftPt = FD_INDENTS.action[0] * PTS_PER_INCH;
    let y = usableBottomPt - (fill.reserve - 1) * LINE_HEIGHT_PT;

    // A blank line, then Word's short rule — drawn on a continuation page too.
    const ruleY = y - LINE_HEIGHT_PT * 0.4;
    pdf.setLineWidth(0.5);
    pdf.line(leftPt, ruleY, leftPt + 2 * PTS_PER_INCH, ruleY);
    y += LINE_HEIGHT_PT;

    for (const slice of fill.slices) {
      const entry = plan!.entryById.get(slice.noteId);
      if (!entry) continue;
      const label = !slice.isStart
        ? null
        : plan!.settings.numbering === 'restartEachPage'
          ? noteEntryLabel(plan!.settings.startAt + Math.max(0, fill.slices.indexOf(slice)), plan!.settings.numberFormat)
          : entry.entryLabel;
      const lines = noteLines(entry, label);
      tag('Note', () => {
        for (const line of lines.slice(slice.fromLine, slice.fromLine + slice.lines)) {
          renderLine(pdf, line, leftPt, y, fonts);
          y += LINE_HEIGHT_PT;
        }
      });
    }
  }

  function newPage(): void {
    flushFootnotes();
    pdf.addPage(...pageFormat);
    pageNumber++;
    currentY = topMarginPt;
  }

  // Pre-load inserted images (async) so the render loop below stays synchronous.
  const contentWidthPt = pageWidthPt - (layout.leftMargin + layout.rightMargin) * PTS_PER_INCH;
  const imageMap = new Map<number, { dataUrl: string; wPt: number; hPt: number; align: string }>();
  for (let k = 0; k < nodes.length; k++) {
    if (nodes[k].typeName !== 'screenplayImage') continue;
    const attrs = (nodes[k].attrs || {}) as Record<string, unknown>;
    const url = resolveImageUrl(attrs);
    if (!url) continue;
    const d = await loadImageData(url);
    if (!d) continue;
    const widthPx = Number(attrs.width) || 0;
    let wPt = widthPx > 0 ? widthPx * 0.75 : Math.min(d.width * 0.75, contentWidthPt * 0.9);
    wPt = Math.min(wPt, contentWidthPt);
    const hPt = wPt * (d.height / (d.width || 1));
    imageMap.set(k, { dataUrl: d.dataUrl, wPt, hPt, align: (attrs.align as string) || 'center' });
  }

  // Storyboard frames, preloaded for the same reason inserted images are: the
  // render loop below is synchronous.
  const avImageMap = new Map<string, { dataUrl: string; width: number; height: number }>();
  for (const n of nodes) {
    if (n.typeName !== 'avBlock' || !n.raw) continue;
    for (const rn of avRowNodes(n.raw)) {
      if (!rn.image) continue;
      const attrs = (rn.image.attrs || {}) as Record<string, unknown>;
      const key = avFrameKey(attrs as { src?: string | null; assetId?: string | null; scratchId?: string | null });
      if (!key || avImageMap.has(key)) continue;
      const url = resolveImageUrl(attrs);
      if (!url) continue;
      const d = await loadImageData(url);
      if (d) avImageMap.set(key, { dataUrl: d.dataUrl, width: d.width, height: d.height });
    }
  }

  // Element ids the active template requires to start a new page (e.g. TV newAct).
  const forceBreakIds = withLayoutBreaks(options?.template ? new Set(options.template.forceBreakBefore ?? []) : getForceBreakIds(), layout);
  // Blank lines before each element, from the same template the editor
  // paginates with — resolved once so the whole document uses one answer.
  const spaceBeforeLines = options?.template
    ? spaceBeforeFor(options.template, options.sceneHeadingSpaceBefore)
    : getSpaceBefore();

  /**
   * Blank lines above an element, in points.
   *
   * Keyed by the element's template id, not its node type — a custom element
   * is `customElement` to the schema and `sceneCharacters` (say) to the
   * template that gives it its spacing. Reading the node type dropped that
   * spacing here while the editor kept it, so a script using a custom element
   * paginated differently in the file (issue #123).
   */
  const spaceBeforePtOf = (n: NodeInfo): number =>
    (n.continuation ? 0 : spaceBeforeLines[elementIdOf({ type: n.typeName, attrs: n.attrs })] ?? 0) * LINE_HEIGHT_PT;

  /** True when this node must open a fresh page (template rule or manual flag). */
  function mustStartNewPage(node: NodeInfo, previous: NodeInfo | undefined): boolean {
    if (isFirstElement || currentY <= topMarginPt || node.continuation) return false;
    const after = previous ? elementIdOf({ type: previous.typeName, attrs: previous.attrs }) : null;
    return startsOwnPage({ type: node.typeName, attrs: node.attrs }, forceBreakIds, { lockedPages: true, after });
  }

  const hasActs = (doc.content ?? []).some((n) => n.type === 'newAct');
  /** What an element is to a screen reader: acts and scenes are headings, under the title; the rest paragraphs. */
  const roleOf = (n: NodeInfo): PdfRole =>
    n.typeName === 'newAct' ? 'H2' : n.typeName === 'sceneHeading' ? (hasActs ? 'H3' : 'H2') : 'P';
  /**
   * How an element is read: a numbered scene heading with its number, which
   * is drawn in the margins, and a line marked as another language in it.
   */
  const tagOptions = (n: NodeInfo): TagOptions => {
    const lang = cleanLanguageTag(n.attrs?.lang);
    return {
      ...(n.typeName === 'sceneHeading' && options?.sceneNumbersVisible && n.attrs?.sceneNumber
        ? { actualText: `${String(n.attrs.sceneNumber)} ${n.plainText.trim()}` }
        : {}),
      ...(lang ? { lang } : {}),
    };
  };

  /** A scene heading's number, either side of it, when numbers are shown. */
  function drawSceneNumbers(node: NodeInfo, topY: number): void {
    if (node.typeName !== 'sceneHeading' || !options?.sceneNumbersVisible || !node.attrs?.sceneNumber) return;
    const sceneNum = String(node.attrs.sceneNumber);
    const y = topY + LINE_HEIGHT_PT; // baseline of first line
    pdf.setFontSize(FONT_PT);
    // Left side: just inside left margin
    const leftNumX = 1.0 * PTS_PER_INCH;
    drawPlain(pdf, sceneNum, leftNumX, y, fonts, { bold: true });
    // Right side: near right margin, right-aligned
    const rightNumX = 7.75 * PTS_PER_INCH
      - measurePlain(pdf, sceneNum, fonts, { bold: true }); // bold like scene heading
    drawPlain(pdf, sceneNum, rightNumX, y, fonts, { bold: true });
  }

  // Process each node
  const refsForNode = (node: NodeInfo) =>
    (plan?.refsByNode.get(node.srcIndex) ?? []).filter(
      (ref) =>
        node.fragmentFrom === undefined ||
        ((ref.charOffset > node.fragmentFrom || !node.continuation) &&
          ref.charOffset <= node.fragmentTo!),
    );
  const claimNotes = (node: NodeInfo): FootnoteEntry[] => {
    const added: FootnoteEntry[] = [];
    if (drawFootnotes)
      for (const ref of refsForNode(node)) {
        if (!plan!.footnoteIds.has(ref.noteId)) continue;
        const entry = plan!.entryById.get(ref.noteId);
        if (entry && !pageEntries.includes(entry)) {
          pageEntries.push(entry);
          added.push(entry);
        }
      }
    return added;
  };
  let i = 0;
  while (i < nodes.length) {
    const node = nodes[i];
    const typeName = node.typeName;
    const forcedBreak = mustStartNewPage(node, nodes[i - 1]);

    // Decided jointly with the block, exactly as the paginator decides it: if
    // the block plus its own notes will not fit, both move to the next page and
    // the reservation returns to what it was.
    const claimed = claimNotes(node);
    /**
     * Break the page for this block. The block's own notes travel with it
     * rather than being drawn on the page it has just left — which is exactly
     * why the reservation cannot oscillate.
     */
    const breakForBlock = () => {
      for (const e of claimed) {
        const at = pageEntries.indexOf(e);
        if (at >= 0) pageEntries.splice(at, 1);
      }
      newPage();
      for (const e of claimed) pageEntries.push(e);
    };

    // Dual dialogue — two speeches side by side, each in half the text column.
    // Drawn by its own pass for the same reason an AV body is: it is not one
    // run of text, and flattening it lost both speeches entirely.
    if (typeName === 'dualDialogue' && node.raw) {
      const columns = (node.raw.content ?? []).map((column) =>
        (column.content ?? []).map((child) => {
          const childType = String(child.type ?? 'dialogue');
          const runs = extractRuns(child);
          return {
            type: childType,
            text: getPlainText(runs),
            runs: applyTypeStyles(runs, printStyle(childType)),
            number: elementNumberOf(child),
          };
        }));
      const heightPt = dualDialogueLineCount(columns as DualColumns) * LINE_HEIGHT_PT;
      const sbPt = isFirstElement ? 0 : spaceBeforePtOf(node);

      if (heightPt > linesPerPage * LINE_HEIGHT_PT) {
        // Undo the whole-block claim: each fragment brings only the notes
        // anchored in its own rows, leaving later notes on their proper sheet.
        for (const entry of claimed) pageEntries.splice(pageEntries.indexOf(entry), 1);
        const refsForBlock = plan?.refsByNode.get(node.srcIndex) ?? [];
        const rows = dualRows(columns, refsForBlock, plan?.markerCells);
        let childOffset = 0;
        const markedRuns = columns.map((column) =>
          column.map((child) => {
            const local = refsForBlock
              .filter(
                (ref) =>
                  ref.charOffset > childOffset && ref.charOffset <= childOffset + child.text.length,
              )
              .map((ref) => ({ ...ref, charOffset: ref.charOffset - childOffset }));
            childOffset += child.text.length;
            return plan
              ? applyFootnoteMarkers(child.runs, local, plan.settings.markerStyle, plan.markerWidth)
              : child.runs;
          }),
        );
        const refs = plan?.refsByNode.get(node.srcIndex) ?? [];
        const notesForRows = (from: number, to: number) =>
          dualRefsInRows(refs, rows, from, to)
            .filter((ref) => plan!.footnoteIds.has(ref.noteId))
            .map((ref) => plan!.entryById.get(ref.noteId))
            .filter((entry): entry is FootnoteEntry => !!entry);
        const roomWith = (from: number, to: number) => {
          const saved = pageEntries.slice();
          if (drawFootnotes)
            for (const entry of notesForRows(from, to))
              if (!pageEntries.includes(entry)) pageEntries.push(entry);
          const room = Math.floor((bottomPt() - currentY) / LINE_HEIGHT_PT + 1e-7);
          pageEntries.splice(0, pageEntries.length, ...saved);
          return room;
        };
        if (forcedBreak) newPage();
        if (!isFirstElement && currentY > topMarginPt) currentY += sbPt;
        // Each speech is one element, read whole, left column then right,
        // however its lines are drawn row by row across the two.
        const dualElements = tags ? columns.map((children) => children.map(() => tags.element('P'))) : null;
        let from = 0;
        while (from < rows.length) {
          let to = fitDualRows(
            columns,
            rows,
            from,
            roomWith(from, from),
            mc.dialogueBreakContd,
            (end) => roomWith(from, end),
          );
          if (to === from) {
            if (
              currentY >
              topMarginPt +
                (from > 0 && mc.dialogueBreakContd && dualContinuations(columns, rows, from).size > 0
                  ? LINE_HEIGHT_PT
                  : 0)
            ) {
              newPage();
              continue;
            }
            to = Math.min(
              rows.length,
              from + Math.max(1, roomWith(from, from + 1) - (mc.dialogueBreakContd ? 1 : 0)),
            );
          }
          if (drawFootnotes)
            for (const entry of notesForRows(from, to))
              if (!pageEntries.includes(entry)) pageEntries.push(entry);
          const top = currentY;
          for (let r = from; r < to; r++) {
            for (const cell of rows[r]) {
              const child = columns[cell.column][cell.child];
              const [left, right] = dualChildBounds(cell.column, cell.type);
              const runs = dualRowRuns(markedRuns[cell.column][cell.child], cell.drawFrom, cell.drawTo);
              const draw = () => renderElement(
                pdf,
                wrapForDrawing(runs, Infinity, printStyle(cell.type).uppercase),
                left * PTS_PER_INCH,
                right * PTS_PER_INCH,
                currentY,
                printStyle(cell.type).align,
                fonts,
                revisionMarkX,
              );
              const element = dualElements?.[cell.column][cell.child];
              if (tags && element) withMarksAfter(() => tags.mark(element, draw));
              else draw();
              if (child.number && cell.from === 0)
                drawElementNumber(pdf, child.number, left * PTS_PER_INCH, currentY, fonts);
            }
            currentY += LINE_HEIGHT_PT;
          }
          place(node.srcIndex, top, currentY);
          if (to < rows.length) {
            const speakers = dualContinuations(columns, rows, to);
            if (mc.dialogueBreakContd && speakers.size > 0) {
              for (const col of speakers.keys())
                drawPlain(
                  pdf,
                  mc.moreText,
                  dualChildBounds(col, 'character')[0] * PTS_PER_INCH,
                  currentY + LINE_HEIGHT_PT,
                  fonts,
                );
            }
            newPage();
            if (mc.dialogueBreakContd && speakers.size > 0) {
              for (const [col, speaker] of speakers)
                drawPlain(
                  pdf,
                  `${speaker} ${mc.contdText}`,
                  dualChildBounds(col, 'character')[0] * PTS_PER_INCH,
                  currentY + LINE_HEIGHT_PT,
                  fonts,
                );
              currentY += LINE_HEIGHT_PT;
            }
          }
          from = to;
        }
        isFirstElement = false;
        i++;
        continue;
      }

      if (forcedBreak || (currentY + sbPt + heightPt > bottomPt() && currentY > topMarginPt)) {
        breakForBlock();
      }
      if (!isFirstElement && currentY > topMarginPt) currentY += sbPt;

      const top = currentY;
      columns.forEach((children, col) => {
        // Each column's own first cue sits a line below the top of the block,
        // which is the margin the stylesheet gives it.
        let y = top + dualColumnLeadLines(children as DualColumns[number]) * LINE_HEIGHT_PT;
        for (const child of children) {
          const [leftIn, rightIn] = dualChildBounds(col, child.type);
          const wrapped = wrapForDrawing(
            child.runs, dualCharsPerLine(child.type), printStyle(child.type).uppercase,
          );
          tag('P', () => renderElement(
            pdf, wrapped, leftIn * PTS_PER_INCH, rightIn * PTS_PER_INCH, y, printStyle(child.type).align, fonts,
            revisionMarkX,
          ));
          if (child.number) drawElementNumber(pdf, child.number, leftIn * PTS_PER_INCH, y, fonts);
          y += wrapped.length * LINE_HEIGHT_PT;
        }
      });
      // The taller column decides how far the page has filled.
      currentY = top + heightPt;
      place(node.srcIndex, top, currentY);
      isFirstElement = false;
      i++;
      continue;
    }

    // AV body — a table, drawn by its own pass with row-level pagination and a
    // repeated header. See utils/avPdfTable.
    if (typeName === 'avBlock' && node.raw) {
      if (forcedBreak) breakForBlock();
      const avStartSheet = pageNumber;
      const avStartY = currentY;
      const bodies = extractAvBodies({ type: 'doc', content: [node.raw] });
      const body = bodies[0];
      let rowsPlaced = false;
      if (body) {
        const cfg = readColumnConfig(node.attrs);
        const repeatHeaders = (node.attrs as { repeatHeaders?: boolean } | undefined)?.repeatHeaders !== false;
        drawAvBody(
          {
            pdf,
            drawLine: (line, xPt, yPt) => {
              tag('P', () => renderLine(pdf, line as TextRun[], xPt, yPt, fonts));
              // Same margin as the rest of the script — not beside the cell.
              drawRevisionMark(pdf, line as TextRun[], yPt, fonts, revisionMarkX);
            },
            charWidthPt: FD_CHAR_WIDTH_PT,
            lineHeightPt: LINE_HEIGHT_PT,
            leftPt: layout.leftMargin * PTS_PER_INCH,
            contentWidthPt,
            topMarginPt,
            bottomMarginPt,
            pageHeightPt,
            getY: () => currentY,
            setY: (y) => { currentY = y; },
            newPage,
            images: avImageMap,
            rowPlaced: placements ? (row, top, bottom) => {
              rowsPlaced = true;
              placements.push({ srcIndex: node.srcIndex, sheet: pageNumber, top, bottom, row });
            } : undefined,
          },
          body,
          avRowNodes(node.raw),
          { widths: cfg.widths, repeatHeaders },
        );
      }
      // Its rows are placed one by one, so a selection can keep or strike each.
      // A table with no rows is placed sheet by sheet: from where it started
      // to the foot of each page, and the last down to where it ended.
      if (!firstSheet.has(node.srcIndex)) firstSheet.set(node.srcIndex, avStartSheet);
      if (placements && !rowsPlaced) {
        for (let sheet = avStartSheet; sheet <= pageNumber; sheet++) {
          placements.push({
            srcIndex: node.srcIndex,
            sheet,
            top: sheet === avStartSheet ? avStartY : topMarginPt,
            bottom: sheet === pageNumber ? currentY : usableBottomPt,
          });
        }
      }
      isFirstElement = false;
      i++;
      continue;
    }

    // Inserted image — place it, paginating if it doesn't fit.
    if (typeName === 'screenplayImage') {
      const img = imageMap.get(i);
      if (img) {
        const sbPt = isFirstElement ? 0 : LINE_HEIGHT_PT;
        if (forcedBreak) {
          breakForBlock();
        } else if (currentY + sbPt + img.hPt > pageHeightPt - bottomMarginPt && currentY > topMarginPt) {
          breakForBlock();
        } else {
          currentY += sbPt;
        }
        const contentLeft = layout.leftMargin * PTS_PER_INCH;
        const contentRight = pageWidthPt - layout.rightMargin * PTS_PER_INCH;
        let x = contentLeft;
        if (img.align === 'center') x = (contentLeft + contentRight) / 2 - img.wPt / 2;
        else if (img.align === 'right') x = contentRight - img.wPt;
        const imageY = currentY;
        tagPicture(node.attrs, () => pdf.addImage(img.dataUrl, 'PNG', x, imageY, img.wPt, img.hPt));
        place(node.srcIndex, currentY, currentY + img.hPt);
        currentY += img.hPt;
        isFirstElement = false;
      }
      i++;
      continue;
    }
    const styleKey = elementKey(node);
    const indents = indentsOf(typeName, styleKey);
    const leftPt = indents[0] * PTS_PER_INCH;
    const rightPt = indents[1] * PTS_PER_INCH;
    const maxChars = cplOf(typeName, styleKey);
    const forceUpper = printStyle(styleKey).uppercase;

    const spaceBeforePt = isFirstElement ? 0 : spaceBeforePtOf(node);

    const wrappedLines = node.fragmentWrapped ?? wrapForDrawing(node.runs, maxChars, forceUpper);
    const lineHeightPt = lineHeightPtOf(node);
    /** Half the extra room line spacing adds, above each line — the screen
     *  centres a line in its taller line box the same way. 0 at standard. */
    const leadPt = (lineHeightPt - LINE_HEIGHT_PT) / 2;
    const elementHeightPt = wrappedLines.length * lineHeightPt;
    const totalHeightPt = spaceBeforePt + elementHeightPt;

    /**
     * The block this element opens, measured once — the same grouping
     * `computeBreaks` paginates the editor with, because a group that fits on
     * screen has to be a group that fits in the file.
     *
     * Part 0 is the element itself. A character name takes the paragraphs that
     * follow it; a scene heading takes the element after it so it is never left
     * alone at a page foot, and when that element is a character it takes the
     * whole speech, not just the name.
     */
    interface BlockPart {
      nodeIndex: number; sbPt: number; wrapped: TextRun[][]; lines: number; heightPt: number;
      /** The text alone, without the space before: `lines` at the element's pitch. */
      textPt: number; lineHeightPt: number;
    }
    const measure = (at: number): BlockPart => {
      const n = nodes[at];
      const w = n.fragmentWrapped ?? wrapForDrawing(
        n.runs, cplOf(n.typeName, elementKey(n)), printStyle(elementKey(n)).uppercase,
      );
      const sb = spaceBeforePtOf(n);
      const lh = lineHeightPtOf(n);
      return {
        nodeIndex: at, sbPt: sb, wrapped: w, lines: w.length,
        heightPt: sb + w.length * lh, textPt: w.length * lh, lineHeightPt: lh,
      };
    };
    const parts: BlockPart[] = [{
      nodeIndex: i, sbPt: spaceBeforePt, wrapped: wrappedLines,
      lines: wrappedLines.length, heightPt: totalHeightPt,
      textPt: elementHeightPt, lineHeightPt,
    }];
    /** Index in `parts` of the character name, when this block is a speech. */
    let speechAt = -1;

    // Never absorb an element that opens its own page — it has to be laid out
    // separately so its forced break is honoured.
    // ...and never one that is drawn by a pass of its own: it is not a run of
    // text, so a block holding it would measure it as nothing and draw it as
    // nothing. See laysItselfOut.
    const absorbable = (at: number) => at < nodes.length
      && (nodes[at].continuation || !startsOwnPage({ type: nodes[at].typeName, attrs: nodes[at].attrs }, forceBreakIds, { lockedPages: true }))
      && !laysItselfOut(nodes[at].typeName);

    if (typeName === 'character' && i + 1 < nodes.length) {
      speechAt = 0;
    } else if (typeName === 'sceneHeading' && absorbable(i + 1)) {
      parts.push(measure(i + 1));
      if (nodes[i + 1].typeName === 'character' && i + 2 < nodes.length) speechAt = 1;
    }

    if (speechAt >= 0) {
      let j = parts[speechAt].nodeIndex + 1;
      while (j < nodes.length && DIALOGUE_BLOCK_TYPES.has(nodes[j].typeName) && absorbable(j)) {
        parts.push(measure(j));
        j++;
      }
      // Nothing was said after all — there is no speech to split.
      if (parts.length - 1 === speechAt) speechAt = -1;
    }

    // A speech beside its name (utils/speechBeside) starts on the name's line:
    // lifted by the name's height and at least as tall as the name — the
    // arithmetic pagination counts the pair with.
    if (speechAt >= 0 && besideIds.size > 0) {
      const first = parts[speechAt + 1];
      const firstNode = nodes[first.nodeIndex];
      if (besideIds.has(firstNode.typeName) && !firstNode.continuation) {
        const nameTextPt = parts[speechAt].textPt;
        first.sbPt = -nameTextPt;
        first.textPt = Math.max(nameTextPt, first.textPt);
        first.heightPt = first.sbPt + first.textPt;
      }
    }

    const oversizedSpeech = parts.some(part => nodes[part.nodeIndex].fragmentFrom !== undefined);
    let blockHeightPt = parts.reduce((h, p) => h + p.heightPt, 0);

    /** Draw one measured part of the block at the cursor. */
    const drawPart = (part: BlockPart, withSpaceBefore = true): void => {
      const dNode = nodes[part.nodeIndex];
      const own = oversizedSpeech || dNode.fragmentFrom !== undefined ? claimNotes(dNode) : [];
      if (
        speechAt < 0 && dNode.fragmentFrom !== undefined &&
        currentY + (withSpaceBefore ? part.sbPt : 0) + part.textPt > bottomPt() &&
        currentY > topMarginPt
      ) {
        for (const entry of own) pageEntries = pageEntries.filter((e) => e !== entry);
        newPage();
        pageEntries.push(...own);
        withSpaceBefore = false;
      }
      const dIndents = indentsOf(dNode.typeName, elementKey(dNode));
      if (withSpaceBefore) currentY += part.sbPt;
      const partLines: PlacedLine[] | undefined = promptNotes.length ? [] : undefined;
      tag(roleOf(dNode), () => renderElement(
        pdf, part.wrapped, dIndents[0] * PTS_PER_INCH, dIndents[1] * PTS_PER_INCH,
        currentY, printStyle(elementKey(dNode)).align, fonts, revisionMarkX, part.lineHeightPt, partLines,
      ), tagOptions(dNode));
      const partLead = (part.lineHeightPt - LINE_HEIGHT_PT) / 2;
      const partNumber = elementNumberOf(dNode);
      if (partNumber) drawElementNumber(pdf, partNumber, dIndents[0] * PTS_PER_INCH, currentY + partLead, fonts);
      // A heading kept with the one before it — the scene after an OMITTED —
      // is drawn here, and is numbered like any other.
      drawSceneNumbers(dNode, currentY + partLead);
      place(dNode.srcIndex, currentY, currentY + part.textPt, partLines);
      currentY += part.textPt;
    };

    /**
     * Where to break a speech that will not fit — the index of the last part
     * staying on this page, or -1 to move the whole block down.
     *
     * This is the rule `computeBreaks` paginates the editor with, and it has to
     * stay that rule: any other answer puts the (MORE) on a different line on
     * screen than in the file (issue #123). Final Draft keeps at least two
     * lines of dialogue on each side of the turn, so the page is filled as far
     * as it will go and then backed off a paragraph at a time until what is
     * carried over is worth carrying.
     */
    const chooseDialogueSplit = (): number => {
      const MIN_DIALOGUE_LINES = 2;
      const remaining = bottomPt() - currentY - (oversizedSpeech && mc.dialogueBreakContd ? LINE_HEIGHT_PT : 0);
      // The name, and the scene heading above it when one introduces the
      // speech: nothing down to there can be divided.
      let headPt = 0;
      for (let p = 0; p <= speechAt; p++) headPt += parts[p].heightPt;
      if (remaining < headPt + MIN_DIALOGUE_LINES * LINE_HEIGHT_PT) return -1;
      /** Dialogue lines left in the speech after a break following part `p`. */
      const linesAfter = (p: number): number => {
        let n = 0;
        for (let q = p + 1; q < parts.length; q++) n += parts[q].lines;
        return n;
      };
      const fittedEntries = pageEntries.slice();
      const addEntries = (part: BlockPart) => {
        if (!oversizedSpeech || !plan) return;
        for (const ref of refsForNode(nodes[part.nodeIndex])) {
          const entry = plan.footnoteIds.has(ref.noteId) ? plan.entryById.get(ref.noteId) : null;
          if (entry && !fittedEntries.includes(entry)) fittedEntries.push(entry);
        }
      };
      for (let p = 0; p <= speechAt; p++) addEntries(parts[p]);
      let fittedPt = headPt;
      let fittedLines = 0;
      let chosen = -1;
      for (let p = speechAt + 1; p < parts.length; p++) {
        addEntries(parts[p]);
        const room = oversizedSpeech && plan
          ? textBottomPt - packFootnotePage(pendingSlices, fittedEntries, linesPerPage).reserve * LINE_HEIGHT_PT
            - currentY - (mc.dialogueBreakContd ? LINE_HEIGHT_PT : 0)
          : remaining;
        if (fittedPt + parts[p].heightPt > room) break;
        fittedPt += parts[p].heightPt;
        fittedLines += parts[p].lines;
        // The fullest boundary that satisfies both sides wins; a fuller one
        // that would leave a single line behind is passed over for it.
        if (fittedLines >= MIN_DIALOGUE_LINES && linesAfter(p) >= MIN_DIALOGUE_LINES) chosen = p;
      }
      return chosen;
    };

    const dropOpeningSpace = () => {
      blockHeightPt -= parts[0].sbPt;
      parts[0].heightPt -= parts[0].sbPt;
      parts[0].sbPt = 0;
    };
    /**
     * A speech of several paragraphs taller than a whole page even with its
     * name at the top of one: like an oversized paragraph it has to turn again
     * on the page it is moved to, or the rest is drawn below the foot of the
     * sheet and lost. The same test as `computeBreaks` makes, in lines.
     */
    const tallSpeech = speechAt >= 0 && !oversizedSpeech
      && blockHeightPt - parts[0].sbPt > linesPerPage * LINE_HEIGHT_PT + 0.01;
    if (forcedBreak) {
      // The break is satisfied; an oversized speech still needs pagination.
      breakForBlock();
      if (oversizedSpeech || tallSpeech) dropOpeningSpace();
    }
    if (
      (!forcedBreak || oversizedSpeech || tallSpeech) && currentY + blockHeightPt > bottomPt() &&
      (currentY > topMarginPt || oversizedSpeech || tallSpeech)
    ) {
      let splitAfter = speechAt >= 0 ? chooseDialogueSplit() : -1;
      if ((oversizedSpeech || tallSpeech) && speechAt >= 0 && splitAfter < 0 && currentY > topMarginPt) {
        breakForBlock();
        dropOpeningSpace();
        splitAfter = speechAt >= 0 ? chooseDialogueSplit() : -1;
      }

      if (splitAfter > 0) {
        /**
         * Whether (MORE) can go on the line under the last one drawn. A speech
         * that fills the page to its last line leaves no such line inside the
         * text area, and the label used to be dropped there — the next page
         * still opened with CONT'D, and the editor, which sets (MORE) in the
         * bottom margin, still showed it. The margin has room for it unless
         * this page's footnotes are printed in it.
         */
        const moreFits = () => currentY + LINE_HEIGHT_PT <= bottomPt() || reserveLines() === 0;
        // The head, then the paragraphs that stay on this page.
        for (let p = 0; p <= splitAfter; p++) drawPart(parts[p]);
        isFirstElement = false;

        const charIndents = indentsOf('character', 'character');
        const charLeftPt = charIndents[0] * PTS_PER_INCH;
        const charName = nodes[parts[speechAt].nodeIndex].plainText.trim().toUpperCase();
        if (mc.dialogueBreakContd && moreFits()) {
          drawPlain(pdf, mc.moreText, charLeftPt, currentY + LINE_HEIGHT_PT, fonts);
        }

        if (oversizedSpeech) newPage();
        else breakForBlock();

        /** Open the continued page: the CONT'D line costs a line only when it
         *  is actually printed, which is how the editor counts it too. In a
         *  format that sets the speech beside the name, the speech goes on
         *  from the label's own line (utils/speechBeside `continuesBesideName`)
         *  and the label costs nothing — the editor's pagination asks the same. */
        const openContinuation = (continuing: number) => {
          if (!mc.dialogueBreakContd) return;
          const label = `${charName} ${mc.contdText}`;
          drawPlain(pdf, label, charLeftPt, currentY + LINE_HEIGHT_PT, fonts);
          const next = nodes[parts[continuing]?.nodeIndex];
          if (next && continuesBesideName(besideIds, next.typeName, label, cplOf('character', 'character'))) return;
          currentY += LINE_HEIGHT_PT;
        };
        openContinuation(splitAfter + 1);

        let drawnHere = false;
        for (let p = splitAfter + 1; p < parts.length; p++) {
          // A speech longer than a whole page turns again, paragraph by
          // paragraph, as `computeBreaks` turns it. The editor used to lay the
          // whole remainder out in one run instead, so a monologue ran off the
          // foot of the page on screen and the file put the rest elsewhere.
          const arriving = oversizedSpeech ? claimNotes(nodes[parts[p].nodeIndex]) : [];
          const morePt =
            oversizedSpeech && mc.dialogueBreakContd && p < parts.length - 1 ? LINE_HEIGHT_PT : 0;
          if (drawnHere && currentY + parts[p].heightPt + morePt > bottomPt()) {
            // Incoming notes travel with their paragraph; they must not shrink
            // the sheet we are about to close or erase room reserved for MORE.
            for (const entry of arriving) pageEntries = pageEntries.filter((e) => e !== entry);
            if (mc.dialogueBreakContd && moreFits()) {
              drawPlain(pdf, mc.moreText, charLeftPt, currentY + LINE_HEIGHT_PT, fonts);
            }
            if (oversizedSpeech) newPage();
            else breakForBlock();
            pageEntries.push(...arriving);
            openContinuation(p);
            drawnHere = false;
          }
          // The first paragraph after a turn sits at the top of the page, with
          // no space above it — as every element pushed to a new page does.
          drawPart(parts[p], drawnHere);
          drawnHere = true;
        }

        i = parts[parts.length - 1].nodeIndex + 1;
        continue;
      }
      // Either it is not a speech, or no boundary leaves enough on both sides:
      // the whole block moves down together — unless it is a tall speech that
      // already opens its page, which a break would only put an empty page in
      // front of (`computeBreaks` lays it out where it is too).
      if (!(tallSpeech && currentY <= topMarginPt)) breakForBlock();
    }

    // Space before — unless the element has just landed at the top of a page.
    // The editor drops it there: its page-break decoration sets the element's
    // margin-top outright rather than adding to it, so on screen nothing ever
    // stands above the first element of a page. Only a *forced* break used to
    // be treated that way here, so every ordinary page turn started its page
    // one or two lines lower in the file than on screen — and being a whole
    // line, the error stayed for the rest of the page and moved its last
    // element off it (issue #123).
    if (!isFirstElement && currentY > topMarginPt) {
      currentY += spaceBeforePt;
    }

    // Render the element
    const placedLines: PlacedLine[] | undefined = promptNotes.length ? [] : undefined;
    tag(roleOf(node), () => renderElement(pdf, wrappedLines, leftPt, rightPt, currentY, printStyle(styleKey).align, fonts, revisionMarkX, lineHeightPt, placedLines), tagOptions(node));
    const number = elementNumberOf(node);
    if (number) drawElementNumber(pdf, number, leftPt, currentY + leadPt, fonts);

    drawSceneNumbers(node, currentY + leadPt);

    place(node.srcIndex, currentY, currentY + elementHeightPt, placedLines);
    currentY += elementHeightPt;
    isFirstElement = false;

    // Whatever else the block holds — the speech under a character name, or
    // the element a scene heading was kept with — follows it on this page.
    if (parts.length > 1) {
      for (let p = 1; p < parts.length; p++) drawPart(parts[p]);
      i = parts[parts.length - 1].nodeIndex + 1;
      continue;
    }

    i++;
  }

  // The last page has no break after it, so nothing has drawn its footnotes yet.
  flushFootnotes();


  // Endnote mode: the notes collect on their own sheets at the end of the
  // script, packed by the same helper the editor draws from, so the two agree
  // on how many sheets there are and what is on each.
  // Whatever the script ran out of room to continue finishes on the sheets at
  // the end, exactly as the editor lays it out.
  if (plan && (plan.endnoteEntries.length > 0 || pendingSlices.length > 0)) {
    const endnoteLeftPt = FD_INDENTS.action[0] * PTS_PER_INCH;
    const endnoteRightPt = FD_INDENTS.action[1] * PTS_PER_INCH;
    for (const page of buildEndnotePages(plan.endnoteEntries, linesPerPage, pendingSlices)) {
      pdf.addPage(...pageFormat);
      pageNumber++;
      let y = topMarginPt + LINE_HEIGHT_PT;
      if (page.hasHeading) {
        const heading = 'NOTES';
        const x = (endnoteLeftPt + endnoteRightPt) / 2 - measurePlain(pdf, heading, fonts) / 2;
        tag('H2', () => drawPlain(pdf, heading, x, y, fonts, {}));
        y += ENDNOTE_HEADING_LINES * LINE_HEIGHT_PT;
      }
      for (const slice of page.slices) {
        const entry = plan.entryById.get(slice.noteId);
        if (!entry) continue;
        const lines = noteLines(entry, slice.isStart ? entry.entryLabel : null);
        // Only this slice's share of the note; the rest is on the next sheet.
        tag('Note', () => {
          for (const line of lines.slice(slice.fromLine, slice.fromLine + slice.lines)) {
            renderLine(pdf, line, endnoteLeftPt, y, fonts);
            y += LINE_HEIGHT_PT;
          }
        });
      }
    }
  }

  // Final pass: render headers and footers on all pages (now that totalPages is known)
  //
  // A title page is not a script page. It carries no number and does not count
  // towards `{pages}`, which is how the editor's page count and every other
  // exporter treat it — but this loop used the physical sheet index for both,
  // so a script with a title page printed "2." on its own first page and
  // reported one page more than the editor did.
  // The front pages stand with it.
  const titleSheets = (hasTitlePage ? 1 : 0) + frontSheets;
  const totalSheets = pageNumber;
  const scriptPages = Math.max(1, totalSheets - titleSheets);
  // Printed numbers, not sheet indices: the starting-number offset shifts every
  // page, so `{pages}` has to be the number on the LAST page for "{page} of
  // {pages}" to stay coherent.
  const totalPages = printedPageNumber(scriptPages, hf.startingPageNumber);
  const hStart = hf.headerStartPage;
  const fStart = hf.footerStartPage;

  // Labels from the editor's pagination when it gave them; otherwise from
  // where this layout put the blocks the script anchors (a saved script
  // exported without opening it), as the editor works them out.
  const labels = options?.pageLabels !== undefined
    ? options.pageLabels
    : lockedLabelsFromSheets(doc.content ?? [], firstSheet, titleSheets, scriptPages);
  const printedLabel = (page: number) => labels?.[page - 1] || String(printedPageNumber(page, hf.startingPageNumber));
  const revisedPages: RevisedPage[] = [...sheetColors.entries()]
    .filter(([sheet]) => sheet > titleSheets)
    .sort((a, b) => a[0] - b[0])
    .map(([sheet, colors]) => ({
      label: printedLabel(sheet - titleSheets),
      colors: [...colors],
    }));
  const pageOf = scriptPageOf(firstSheet, titleSheets, doc.content?.length ?? 0);
  const pageLabelOf = (nodeIndex: number) => (pageOf(nodeIndex) > 0 ? printedLabel(pageOf(nodeIndex)) : '');
  const actScenes = actScenesByPage(doc.content ?? [], pageOf, scriptPages);
  for (let sheet = 1; sheet <= totalSheets; sheet++) {
    if (sheet <= titleSheets) continue; // the title page is never numbered
    const actScene = actScenes[sheet - titleSheets - 1];
    const p = printedPageNumber(sheet - titleSheets, hf.startingPageNumber);
    // A locked page prints its label ("12A"); the start-page rules still go by
    // where the page falls.
    const label = labels?.[sheet - titleSheets - 1] || p;
    pdf.setPage(sheet);
    // Header
    if (p >= hStart && (hContent.left || hContent.center || hContent.right)) {
      const headerY = layout.headerMargin + 12;
      renderHFLine(pdf, hContent, label, totalPages, docTitle, revColor, headerY, layout, fonts, actScene);
    }
    // Footer
    if (p >= fStart && (fContent.left || fContent.center || fContent.right)) {
      const footerY = pageHeightPt - layout.footerMargin;
      renderHFLine(pdf, fContent, label, totalPages, docTitle, revColor, footerY, layout, fonts, actScene);
    }
  }

  if (options?.colorRevisedPages) {
    for (const [sheet, color] of sheetRevisions) {
      if (sheet <= titleSheets) continue;
      const paper = revisionPaper(color);
      if (paper) tintPage(pdf, sheet, paper, pageWidthPt, pageHeightPt);
    }
  }

  // Which sheets go into the file, when not all of them do. Both filters can
  // apply at once — the revised pages of one actor's sides — so they narrow
  // one set rather than each deleting pages of their own.
  let keep: Set<number> | null = null;
  if (options?.revisedPagesOnly) {
    keep = new Set([...sheetRevisions.keys()].filter((sheet) => sheet > titleSheets));
    if (keep.size === 0) {
      throw new Error('This script has no revised pages. Revision marks are added while Revision Mode is on.');
    }
  }
  const firstPages = Math.floor(options?.firstPages ?? 0);
  if (firstPages > 0 && totalSheets > titleSheets + firstPages) {
    const first = new Set(Array.from({ length: titleSheets + firstPages }, (_, i) => i + 1));
    keep = keep ? new Set([...keep].filter((sheet) => first.has(sheet))) : first;
  }
  const selection = options?.pageSelection;
  if (selection && placements) {
    const selected = selectedSheets(placements, selection.keep, titleSheets);
    keep = keep ? new Set([...keep].filter((sheet) => selected.has(sheet))) : selected;
    if (keep.size === 0) {
      throw new Error(selection.emptyMessage || 'Nothing in the script matches what was chosen, so there are no pages to print.');
    }
    if (selection.crossOutOthers) {
      const leftPt = layout.leftMargin * PTS_PER_INCH;
      const rightPt = pageWidthPt - layout.rightMargin * PTS_PER_INCH;
      for (const sheet of keep) {
        pdf.setPage(sheet);
        for (const band of crossOutBands(placements, selection.keep, sheet)) {
          drawCrossOut(pdf, leftPt, rightPt, band.top, band.bottom);
        }
      }
    }
  }

  if (options?.structureBands && placements) {
    const bands = structureBands(doc.content ?? []);
    if (hasStructureBands(bands)) {
      for (let sheet = titleSheets + 1; sheet <= totalSheets; sheet++) {
        if (keep && !keep.has(sheet)) continue;
        pdf.setPage(sheet);
        drawStructureBands(pdf, placements, bands, sheet);
      }
    }
  }

  if (setupLines.length && placements) {
    const edges = { left: layout.leftMargin * PTS_PER_INCH, right: pageWidthPt - layout.rightMargin * PTS_PER_INCH };
    for (let sheet = titleSheets + 1; sheet <= totalSheets; sheet++) {
      if (keep && !keep.has(sheet)) continue;
      pdf.setPage(sheet);
      drawLinedScript(pdf, setupLines, placements, sheet, edges, (text, x, y) => {
        pdf.setFontSize(FONT_PT);
        drawPlain(pdf, text, x - measurePlain(pdf, text, fonts, { bold: true }) / 2, y, fonts, { bold: true });
      });
    }
  }

  if (promptCopy && placements) {
    const spots = promptNotes.flatMap((note) => {
      const spot = wordSpot(note, placements);
      return spot ? [{ note, spot }] : [];
    });
    const marks = [null, ...new Set([...sheetColors.values()].flatMap((colors) => [...colors]))].map((color) => revisionMarkFor(options?.revisionSettings ?? null, color));
    pdf.setFontSize(FONT_PT);
    const marksRight = revisionMarkX && sheetRevisions.size ? revisionMarkX.x + Math.max(...marks.map((mark) => measurePlain(pdf, mark, fonts, { bold: true }))) : 0;
    const page = { width: pageWidthPt, height: pageHeightPt, textRight: Math.max(pageWidthPt - layout.rightMargin * PTS_PER_INCH, marksRight) };
    // In a sans face: small type in the script's own Courier would be hard to read, and is set on a fixed cell.
    const pieces = (text: string) => drawnPieces(text, 'Arial', fonts);
    const text = {
      measure: (words: string, bold: boolean, size: number) => { pdf.setFontSize(size); return measurePieces(pdf, pieces(words), bold, false); },
      draw: (words: string, x: number, y: number, bold: boolean, size: number) => { pdf.setFontSize(size); drawPieces(pdf, pieces(words), x, y, bold, false); },
    };
    // Every page, so they all match and there is room to write by hand on the rest.
    for (let sheet = titleSheets + 1; sheet <= totalSheets; sheet++) {
      if (keep && !keep.has(sheet)) continue;
      drawPromptPage(pdf, sheet, spots.filter((s) => s.spot.sheet === sheet), page, text, (draw) => tag('Note', draw));
    }
    pdf.setFontSize(FONT_PT);
  }

  if (watermark) {
    for (let sheet = 1; sheet <= totalSheets; sheet++) {
      if (keep && !keep.has(sheet)) continue;
      pdf.setPage(sheet);
      drawWatermark(pdf, watermark, pageWidthPt, pageHeightPt, fonts);
    }
  }

  // On the finished pages, before sheets are dropped or composed two-up.
  applyPdfPageColors(pdf, options?.pageColors ?? 'paper');

  if (keep) {
    // Back to front, so deleting a sheet does not renumber the ones still to go.
    for (let sheet = totalSheets; sheet >= 1; sheet--) {
      if (!keep.has(sheet)) {
        if (tags) tags.deletePage(sheet);
        else pdf.deletePage(sheet);
      }
    }
  }

  if (selection?.twoUp) composeTwoUp(pdf, pageWidthPt, pageHeightPt);
  const sheet = options?.sheet;
  if (sheet) composeGrid(pdf, pageWidthPt, pageHeightPt, sheet);

  // Bookmarks for the acts and scenes, on the pages they ended up on, and the
  // file's title, author and language for viewers, search and screen readers.
  const content = doc.content ?? [];
  // Scenes struck through on sides get no bookmark: they are not what the sides are for.
  const struck = selection?.crossOutOthers ? (i: number) => !selection.keep(i) : undefined;
  addBookmarks(pdf, placeBookmarks(scriptBookmarks(content, firstSheet, lastSheet, !!options?.sceneNumbersVisible, struck), keep,
    (selection?.twoUp ? 2 : 1) * (sheet ? sheet.columns * sheet.rows : 1)));
  // The file is named as it is saved ("… - Sides"), and credits the writer only when it prints their title page.
  const titlePagePrinted = hasTitlePage && (!keep || keep.has(1));
  setDocumentInfo(pdf, {
    title,
    author: titlePagePrinted ? titlePageAuthor(content) : '',
    language: documentLanguage(doc),
    encrypted: !!encryption,
  });

  return {
    bytes: new Uint8Array(pdf.output('arraybuffer')),
    filename,
    warning: [fallbackWarning(fonts.fallbacks), titlePageWarning, setupsWarning(setupLines), marksWarning(promptNotes)].filter(Boolean).join(' ') || undefined,
    revisedPages,
    pageLabelOf,
  };
}

/**
 * Render the script and put it somewhere the writer chose.
 *
 * Returns whatever the writer needs telling about the file, or nothing — see
 * `RenderedPDF.warning`.
 */
export async function exportPDF(
  doc: JSONContent, title: string, layout: PageLayout, options?: PDFExportOptions,
): Promise<string | undefined> {
  const { saveFile } = await import('./fileOps');
  const { bytes: rendered, filename, warning } = await renderPDF(doc, title, layout, options);
  const ai = options?.contentCredentials;
  const bytes = ai ? await signedOrPlain(rendered, () => signPdf(rendered, ai)) : rendered;
  if (!bytes) return undefined;
  await saveFile(bytes, filename, [{ name: 'PDF', extensions: ['pdf'] }]);
  return warning;
}

// --- Render helpers ---

/**
 * Remove the page-number fields from one header/footer line.
 *
 * The phrase, not just the number, goes: "Page {page} of {pages}" must not
 * leave "Page of" behind. A line that also carries something else keeps it
 * ("Draft - Page {page}" becomes "Draft").
 */
export function withoutPageFields(content: HeaderFooterContent): HeaderFooterContent {
  const clean = (text: string): string => {
    let stripped = text;
    let removed = false;
    const drop = (pattern: RegExp) => {
      const next = stripped.replace(pattern, '');
      if (next !== stripped) {
        stripped = next;
        removed = true;
      }
    };
    // The whole phrase, in the forms the templates use. No trailing \b: the
    // token ends with "}", which is not a word character.
    drop(/\b(?:page|pagina|p.gina|seite)\s*\{page\}\s*(?:of|di|de|da|von|sur|\/|-)\s*\{pages\}/gi);
    drop(/\{page\}\s*(?:of|di|de|da|von|sur|\/|-)\s*\{pages\}/gi);
    drop(/\b(?:page|pagina|p.gina|seite)\s*\{page\}/gi);
    drop(/\b(?:of|di|de|da|von|sur)\s*\{pages\}/gi);
    // A token on its own, and anything left around it.
    drop(/\{(?:page|pages|act-scene-page)\}/gi);
    // A line with no page field is left exactly as written: tidying it would
    // turn "Blue Rev." into "Blue Rev".
    if (!removed) return text;
    // Attached punctuation can introduce a trailing field ("Draft: {page}").
    // When text follows the last field, its punctuation belongs to the writer
    // instead ("Page {page} - Draft:"). Allow field wrappers and separators.
    const trailingField = /\{(?:page|pages|act-scene-page)\}[\s.,:;|/\\\-\u2013\u2014()[\]]*$/i.test(text);
    let out = stripped
      .replace(/\s+/g, ' ')
      .trim();
    // Empty brackets left around a removed field: "Draft (Page {page})" ->
    // "Draft ()" -> "Draft".
    out = out.replace(/\(\s*\)|\[\s*\]/g, '');
    // Repeat the edge trims until the line stops changing: removing the
    // template's full stop can expose a dash ("Draft - {page}."), and removing
    // that dash can expose a separator of its own.
    let previous = '';
    while (out !== previous) {
      previous = out;
      // A dash, pipe or slash left at an edge belongs to the removed phrase
      // ("Draft - Page {page}" -> "Draft").
      out = out.replace(/[|/\\\-\u2013\u2014]+$/g, '').replace(/\s+$/g, '');
      // A detached full stop, comma, colon or semicolon is the template's:
      // "Page {page} of {pages}." goes, but "Blue Rev. Page {page}" keeps its
      // full stop.
      out = out.replace(/(^|\s)[.,:;]+$/g, '').replace(/\s+$/g, '');
      // Only strip attached separators when they introduced a trailing field.
      // Full stops can be abbreviations ("Rev.", "Inc.") in either position.
      if (trailingField) out = out.replace(/[,:;]+$/g, '');
      out = out.replace(/^[\s.,:;|/\\\-\u2013\u2014]+/g, '');
      out = out.replace(/\s+/g, ' ').trim();
    }
    return out;
  };
  return { left: clean(content.left), center: clean(content.center), right: clean(content.right) };
}

/** Render a three-part header or footer line (left, center, right) */
function renderHFLine(
  pdf: jsPDF,
  content: HeaderFooterContent,
  pageNum: number | string,
  totalPages: number,
  title: string,
  revisionColor: string,
  y: number,
  layout: PageLayout,
  fonts: FontContext,
  actScene: ActScene | undefined,
): void {
  const leftMarginPt = layout.leftMargin * PTS_PER_INCH;
  const rightMarginPt = (layout.pageWidth - layout.rightMargin) * PTS_PER_INCH;
  const centerPt = (leftMarginPt + rightMarginPt) / 2;

  // Page furniture is set in the script's own face, as Final Draft does — or
  // in the fallback, when a Cyrillic title reaches the header.
  pdf.setFontSize(FONT_PT);

  // Left
  const leftText = resolveFields(content.left, pageNum, totalPages, title, revisionColor, actScene);
  if (leftText) {
    drawPlain(pdf, leftText, leftMarginPt, y, fonts);
  }

  // Center
  const centerText = resolveFields(content.center, pageNum, totalPages, title, revisionColor, actScene);
  if (centerText) {
    drawPlain(pdf, centerText, centerPt - measurePlain(pdf, centerText, fonts) / 2, y, fonts);
  }

  // Right
  const rightText = resolveFields(content.right, pageNum, totalPages, title, revisionColor, actScene);
  if (rightText) {
    drawPlain(pdf, rightText, rightMarginPt - measurePlain(pdf, rightText, fonts), y, fonts);
  }
}


function renderElement(
  pdf: jsPDF,
  wrappedLines: TextRun[][],
  leftPt: number,
  rightPt: number,
  startY: number,
  /** The element's alignment (utils/printStyle). */
  align: PrintStyle['align'],
  fonts: FontContext,
  /** Where to draw a revised line's margin mark; null draws none. */
  revisionMarkX: RevisionMarker | null = null,
  /** The element's line pitch (utils/lineSpacing); 12pt at standard spacing. */
  lineHeightPt: number = LINE_HEIGHT_PT,
  /** Filled in with where each line was drawn. */
  placed?: PlacedLine[],
): void {
  const isCentered = align === 'center';
  const isRightAligned = align === 'right';
  const maxWidthPt = rightPt - leftPt;
  // Opened-up lines sit in the middle of their taller slot, as the editor's
  // CSS line box centres them. At standard spacing this is 0.
  const leadPt = (lineHeightPt - LINE_HEIGHT_PT) / 2;

  for (let lineIdx = 0; lineIdx < wrappedLines.length; lineIdx++) {
    const lineRuns = wrappedLines[lineIdx];
    // +LINE_HEIGHT_PT because jsPDF draws at the text baseline. Summed in the
    // brackets first so that at standard spacing the value is bit-for-bit
    // `startY + (lineIdx + 1) * 12`, as it always was.
    const y = startY + (leadPt + lineIdx * lineHeightPt + LINE_HEIGHT_PT);

    const totalWidth = measureLine(pdf, lineRuns, fonts);
    // A line all in Courier is on the grid. Rounding lets it hold one cell more
    // than a narrow column measures, and it prints as it always has.
    const squeeze = onGrid(lineRuns, fonts) ? 1 : lineSqueeze(totalWidth, maxWidthPt);
    const lineX = squeeze < 1 ? leftPt : isCentered ? leftPt + (maxWidthPt - totalWidth) / 2 : isRightAligned ? rightPt - totalWidth : leftPt;
    placed?.push({ text: lineRuns.map((run) => run.text).join(''), x: lineX, width: totalWidth * squeeze, y });
    if (squeeze < 1) {
      // Wider than its column: drawn narrower from the column's left edge, so
      // it fills the column exactly whatever the alignment.
      drawSqueezed(pdf, squeeze, leftPt, () => renderLine(pdf, lineRuns, leftPt, y, fonts));
    } else {
      renderLine(pdf, lineRuns, lineX, y, fonts);
    }
    drawRevisionMark(pdf, lineRuns, y, fonts, revisionMarkX);
  }
}

/**
 * How much narrower a line must be drawn to fit its column: 1 when it fits.
 *
 * Lines are broken on the character grid the editor paginates with (one
 * Courier cell per character), so a Courier line always fits. A proportional
 * face — a script set in Arial, or large print — has capitals wider than the
 * cell, and a line of them would run past the column's right edge. Squeezing
 * it keeps every line break, and so every page break, where the grid put it.
 */
export function lineSqueeze(widthPt: number, columnPt: number): number {
  // Half a point of slack: rounding in a line that fits must not narrow it.
  return widthPt > columnPt + 0.5 && columnPt > 0 ? columnPt / widthPt : 1;
}

/** Draw with everything scaled horizontally by `scale` about `x` (text, underlines, highlights alike). */
function drawSqueezed(pdf: jsPDF, scale: number, x: number, draw: () => void): void {
  const k = pdf.internal.scaleFactor;
  pdf.saveGraphicsState();
  pdf.setCurrentTransformationMatrix(pdf.Matrix(scale, 0, 0, 1, x * k * (1 - scale), 0));
  draw();
  pdf.restoreGraphicsState();
}

/** Where and how revised lines are marked, and who hears about each mark. */
interface RevisionMarker {
  /** The mark's x position, in the right margin. */
  x: number;
  settings: RevisionSettings | null;
  /** Called for every mark drawn, with the line's revision colour. */
  onMark: (color: string) => void;
  /**
   * Draws a mark. A tagged file draws it after the line's tag closes, so it is
   * an artifact rather than part of what is read. Absent: drawn at once.
   */
  place?: (draw: () => void) => void;
}

/** The margin mark beside one line, when the line holds revised text. */
function drawRevisionMark(
  pdf: jsPDF, line: TextRun[], y: number, fonts: FontContext, marker: RevisionMarker | null,
): void {
  if (!marker) return;
  const color = lineRevision(line);
  if (color === null) return;
  const draw = () => drawPlain(pdf, revisionMarkFor(marker.settings, color), marker.x, y, fonts, { bold: true });
  if (marker.place) marker.place(draw);
  else draw();
  marker.onMark(color);
}

/** One line of an element as drawn, on its baseline. */
export interface PlacedLine { text: string; x: number; width: number; y: number }

/** One element as drawn: the sheet it landed on and the band of it it covers. */
export interface Placement {
  srcIndex: number;
  sheet: number;
  top: number;
  bottom: number;
  /** The row of an AV table, which is placed row by row. */
  row?: number;
  /** Its lines on that sheet; only kept for a prompt copy, and not for a dual dialogue or a table. */
  lines?: PlacedLine[];
}

/** The sheets holding at least one selected element. The title page never is one. */
export function selectedSheets(
  placements: Placement[], keep: PdfPageSelection['keep'], titleSheets: number,
): Set<number> {
  const sheets = new Set<number>();
  for (const p of placements) {
    if (p.sheet > titleSheets && keep(p.srcIndex, p.row)) sheets.add(p.sheet);
  }
  return sheets;
}

/**
 * The bands of a sheet to strike through: each unbroken run of elements that
 * are not selected, from the top of the first to the foot of the last. Anything
 * drawn between them — a (MORE), a CONT'D — falls inside the run it belongs to.
 */
export function crossOutBands(
  placements: Placement[], keep: PdfPageSelection['keep'], sheet: number,
): Array<{ top: number; bottom: number }> {
  const onSheet = placements.filter((p) => p.sheet === sheet).sort((a, b) => a.top - b.top);
  const bands: Array<{ top: number; bottom: number }> = [];
  let open: { top: number; bottom: number } | null = null;
  for (const p of onSheet) {
    if (keep(p.srcIndex, p.row)) {
      if (open) { bands.push(open); open = null; }
      continue;
    }
    if (open) open.bottom = Math.max(open.bottom, p.bottom);
    else open = { top: p.top, bottom: p.bottom };
  }
  if (open) bands.push(open);
  return bands;
}

/**
 * Strike out a band of the page the way sides are marked by hand: a rule
 * above and below it and a cross through it, in grey so the selected scene
 * stays the thing the eye lands on.
 */
function drawCrossOut(pdf: jsPDF, leftPt: number, rightPt: number, top: number, bottom: number): void {
  // Text sits on a baseline a line below `top`, its capitals reaching to
  // about `top + 3` and its descenders to `bottom + 3`; the rules sit just
  // outside both, in the blank line that always separates scenes.
  const y0 = top - 2;
  const y1 = bottom + 4;
  if (y1 - y0 < 4) return;
  pdf.setDrawColor(140, 140, 140);
  pdf.setLineWidth(0.75);
  pdf.line(leftPt, y0, rightPt, y0);
  pdf.line(leftPt, y1, rightPt, y1);
  pdf.line(leftPt, y0, rightPt, y1);
  pdf.line(leftPt, y1, rightPt, y0);
  pdf.setDrawColor(0, 0, 0);
}

/**
 * The runs of one colour band on a sheet: each unbroken stretch of elements
 * sharing a colour, from the top of the first to the foot of the last.
 */
export function bandRuns(
  placements: Placement[], bands: readonly StructureBand[], sheet: number, key: keyof StructureBand,
): Array<{ top: number; bottom: number; color: string }> {
  const onSheet = placements.filter((p) => p.sheet === sheet).sort((a, b) => a.top - b.top);
  const runs: Array<{ top: number; bottom: number; color: string }> = [];
  let open: { top: number; bottom: number; color: string } | null = null;
  for (const p of onSheet) {
    const color = bands[p.srcIndex]?.[key] ?? null;
    if (open && color === open.color) {
      open.bottom = Math.max(open.bottom, p.bottom);
      continue;
    }
    if (open) runs.push(open);
    open = color ? { top: p.top, bottom: p.bottom, color } : null;
  }
  if (open) runs.push(open);
  return runs;
}

function drawStructureBands(pdf: jsPDF, placements: Placement[], bands: readonly StructureBand[], sheet: number): void {
  const lanes: Array<[keyof StructureBand, number]> = [['act', ACT_BAND_X_IN], ['sequence', SEQUENCE_BAND_X_IN]];
  const previousFill = pdf.getFillColor();
  for (const [key, xIn] of lanes) {
    for (const run of bandRuns(placements, bands, sheet, key)) {
      // The same vertical extent drawCrossOut gives the text of a run.
      const y0 = run.top + 2;
      const y1 = run.bottom + 4;
      if (y1 <= y0) continue;
      // jsPDF reads six-digit hex only; a stored colour may be #rgb.
      pdf.setFillColor(run.color.length === 4 ? run.color.replace(/[0-9a-f]/gi, (d) => d + d) : run.color);
      pdf.rect(xIn * PTS_PER_INCH, y0, BAND_WIDTH_IN * PTS_PER_INCH, y1 - y0, 'F');
    }
  }
  pdf.setFillColor(previousFill);
}

// --- Security and watermark ---

/**
 * The watermark on the current sheet: large and diagonal across the middle,
 * or one small centred line at the foot. Drawn translucent and last, over the
 * script, so it cannot be hidden under a white box by editing the file.
 */
function drawWatermark(
  pdf: jsPDF, watermark: PdfWatermark, pageWidthPt: number, pageHeightPt: number, fonts: FontContext,
): void {
  const text = watermark.text.trim();
  const footer = watermark.style === 'footer';
  const opacity = Math.min(1, Math.max(0.03, watermark.opacity ?? (footer ? 0.6 : 0.15)));
  // The face that can write it — a name in Cyrillic needs the fallback.
  const pieces = drawnPieces(text, 'Helvetica', fonts, { freeFlow: true });
  const face = pieces.length === 1 ? pieces[0].face : 'helvetica';

  const api = pdf as unknown as {
    GState?: new (params: { opacity: number }) => unknown;
    setGState?: (state: unknown) => void;
    saveGraphicsState?: () => void;
    restoreGraphicsState?: () => void;
  };
  api.saveGraphicsState?.();
  if (api.GState && api.setGState) api.setGState(new api.GState({ opacity }));
  pdf.setTextColor(110, 110, 110);
  setFontStyle(pdf, !footer, false, face);
  // Read once the face is set: a shaped one is shaped in the weight it is drawn in.
  const drawText = pieces.length === 1 ? pieceAsString(pdf, pieces[0]) : text;

  if (footer) {
    pdf.setFontSize(9);
    const w = pdf.getTextWidth(drawText);
    pdf.text(drawText, (pageWidthPt - w) / 2, pageHeightPt - 18, { isInputVisual: false });
  } else {
    // As large as fits along the diagonal, up to 72pt.
    const angle = Math.atan2(pageHeightPt, pageWidthPt);
    const diagonal = Math.hypot(pageWidthPt, pageHeightPt);
    pdf.setFontSize(100);
    const widthAt100 = pdf.getTextWidth(drawText) || 1;
    const size = Math.max(18, Math.min(72, (diagonal * 0.7 * 100) / widthAt100));
    pdf.setFontSize(size);
    const w = pdf.getTextWidth(drawText);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    // Start half a width back along the baseline from the centre, and drop a
    // third of the type size so the line is centred on its x-height.
    const x = pageWidthPt / 2 - (w / 2) * cos + size * 0.33 * sin;
    const y = pageHeightPt / 2 + (w / 2) * sin + size * 0.33 * cos;
    pdf.text(drawText, x, y, { angle: (angle * 180) / Math.PI, isInputVisual: false });
  }

  pdf.setTextColor(0, 0, 0);
  pdf.setFontSize(FONT_PT);
  api.restoreGraphicsState?.();
}

/**
 * Lay a revision's paper colour under everything already on a sheet.
 *
 * jsPDF draws in order and has no blend modes, so the tint goes in at the
 * front of the sheet's content stream — painted first, beneath the text —
 * rather than being drawn over it. `q`/`Q` keep its fill colour from leaking
 * into what follows.
 */
function tintPage(pdf: jsPDF, sheet: number, hex: string, widthPt: number, heightPt: number): void {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  const pages = (pdf as unknown as { internal: { pages?: unknown[] } }).internal.pages;
  const stream = pages?.[sheet];
  if (!m || !Array.isArray(stream)) {
    console.warn(`[pdf] could not colour page ${sheet}: unexpected page structure`);
    return;
  }
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => (parseInt(h, 16) / 255).toFixed(3));
  stream.unshift(`q ${r} ${g} ${b} rg 0 0 ${widthPt.toFixed(2)} ${heightPt.toFixed(2)} re f Q`);
}

// Convenience download function matching the pattern of other exporters
export async function downloadPDF(doc: JSONContent, title: string, layout: PageLayout, options?: PDFExportOptions): Promise<void> {
  await exportPDF(doc, title, layout, options);
}

/**
 * Locked page labels from where the layout put each anchored block — the
 * editor's `lockedLabelsFor`, for a script exported without being opened.
 * Null when nothing is anchored.
 */
/**
 * The script page each top-level node starts on, from the sheet it was first
 * drawn on. A node never drawn (a note, the title page) takes the page of the
 * one before it, so pages never go backwards.
 */
function scriptPageOf(firstSheet: ReadonlyMap<number, number>, titleSheets: number, count: number): (index: number) => number {
  const pages: number[] = [];
  let last = 0;
  for (let i = 0; i < count; i++) {
    const sheet = firstSheet.get(i);
    if (sheet !== undefined) last = Math.max(last, sheet - titleSheets);
    pages.push(last);
  }
  return (index) => pages[index] ?? last;
}

function lockedLabelsFromSheets(
  content: JSONContent[],
  firstSheet: ReadonlyMap<number, number>,
  titleSheets: number,
  pageCount: number,
): string[] | null {
  const anchors: PageAnchor[] = [];
  const seen = new Set<string>();
  content.forEach((node, index) => {
    const anchor = lockedPageOf(node.attrs);
    // A label seen twice (a block copied with its anchor) counts once.
    if (!anchor || seen.has(anchor.label)) return;
    seen.add(anchor.label);
    anchors.push({ page: Math.max(1, (firstSheet.get(index) ?? 1) - titleSheets), label: anchor.label, mid: anchor.mid });
  });
  return anchors.length ? lockedPageLabels(pageCount, anchors) : null;
}

