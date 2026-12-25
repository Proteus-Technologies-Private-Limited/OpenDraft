// Word (.docx) exporter — produces a Microsoft Word document that mirrors the
// on-screen screenplay layout (Final Draft style: Courier 12pt, exact element
// indents, single line spacing, type-level bold/italic/underline/uppercase).
//
// Layout strategy:
//   - Word page margins are taken from PageLayout (top/bottom in pt, left/right
//     in inches). All element positions are then expressed as paragraph indents
//     relative to those margins, using the same FD_INDENTS as pdfExporter.ts so
//     the visual result matches PDF / on-screen exactly.
//
// Header/footer field placeholders ({page}, {pages}, {title}, {date},
// {revision}) are translated to Word PAGE / NUMPAGES fields where applicable
// and resolved to static text otherwise.
import { writerLanguage } from './documentLanguage';
import { exportHeadingLevels } from './exportHeadings';
import { docxAltText, readAltText, type AltText } from './altText';
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Header,
  Footer,
  AlignmentType,
  LineRuleType,
  PageNumber,
  TabStopType,
  ImageRun,
  FootnoteReferenceRun,
  EndnoteReferenceRun,
  Table,
  TableRow,
  TableCell,
  TableLayoutType,
  WidthType,
  BorderStyle,
  VerticalAlign,
  Tab,
} from 'docx';
import type { ISectionOptions } from 'docx';
import { noteBlockText, type NoteBlock as NoteBlockLike } from './noteContent';
import type { FootnotePlan, FootnoteRef } from './footnotes';
import { resolveImageUrl, loadImageBytes } from './imageAsset';
import { jsonBlockRuns, jsonBlockText, type Run } from './nodeText';
import type { JSONContent } from '@tiptap/react';
import { blockRevision } from './revisionExport';
import { revisionMarkXPt } from './revisionPdf';
import { DEFAULT_REVISION_SETTINGS, revisionMarkFor, type RevisionSettings } from '../editor/revisionColors';
import { resolveHeaderFooter, printedPageNumber } from '../stores/editorStore';
import type { PageLayout, HeaderFooterContent } from '../stores/editorStore';
import { getForceBreakIds, jsonStartsOwnPage, printingIdBefore, elementIdOf, withLayoutBreaks } from './pageBreaks';
import { getSpaceBefore, DEFAULT_SPACE_BEFORE } from './elementSpacing';
import { getLineSpacing, lineSpacingResolver } from './lineSpacing';
import { firstLineIndentIn, type FirstLineIndentSource } from './firstLineIndent';
import { activeTemplate, printStyleResolver, type PrintStyle } from './printStyle';
import { sanitizeExportFilename } from './exportFilename';
import { findTitlePageRegion, titlePageNodeInfo } from './titlePageRegion';
import { titlePageAlignment, titlePageStyleField } from './customTitlePage';
import { titlePageRuleId, type FormattingTemplate } from '../stores/formattingTypes';
import { extractAvBodies } from './avDocument';
import { buildAvTable, buildAvTotalParagraph, type AvDocxImage } from './avDocxTable';
import { avRowNodes, avFrameKey } from './avPdfTable';
import { readColumnConfig } from '../editor/extensions/AvBlock';
import { isNonPrintingType } from './nonPrinting';
import { runFont } from './docxScriptFonts';
import { docxColorProps, type DocxHighlightOptions } from './docxColors';
import { DUAL_PADDING, DOCX_DUAL_SEPARATOR_STYLE } from './dualDialogue';
import { withElementNumbers, elementNumberOf } from './elementNumbers';
import { TEXT_MESSAGE_ID } from '../stores/formattingTypes';
import { besideSpeechIds, templateColumns, BESIDE_SPEECH_IDS, type ElementColumns } from './speechBeside';

// --- Layout constants (mirror pdfExporter.ts) ---

const TWIPS_PER_INCH = 1440;
const TWIPS_PER_POINT = 20;
const LINE_HEIGHT_PT = 12;
/**
 * The face a screenplay is written in unless the document says otherwise.
 * Word does its own line breaking, so unlike the PDF exporter nothing here
 * depends on the font being monospace — the family is simply passed through.
 */
const FONT_FAMILY = 'Courier Prime';
const FONT_SIZE_HALFPT = 24; // 12pt

export const FD_INDENTS: Record<string, [number, number]> = {
  sceneHeading: [1.50, 7.50], action: [1.50, 7.50], character: [3.50, 7.50],
  dialogue: [2.50, 6.00], parenthetical: [3.00, 5.50], transition: [5.50, 7.50],
  general: [1.50, 7.50], shot: [1.50, 7.50], newAct: [1.50, 7.50],
  endOfAct: [1.50, 7.50], lyrics: [2.50, 6.00], showEpisode: [1.50, 7.50],
  castList: [1.50, 7.50],
};

// Space before each element (in lines) now comes from the active formatting
// template via getSpaceBefore() — see utils/elementSpacing.ts, which pagination
// and the PDF exporter read too.

/**
 * Word paragraph-style names for each element type.
 *
 * Without these every paragraph exported as unnamed body text, so re-importing
 * a `.docx` OpenDraft wrote had nothing to classify by except indentation and
 * text shape — and General, whose 1.5" indent is shared with Action, Scene
 * Heading and the act markers, always fell through to the `action` fallback.
 * The names deliberately match `STYLE_NAME_MAP` in docxImporter, which is also
 * the vocabulary Final Draft and Fade In use, so their files gain the same
 * fidelity in the other direction.
 */
export const STYLE_NAMES: Record<string, string> = {
  sceneHeading: 'Scene Heading', action: 'Action', character: 'Character',
  dialogue: 'Dialogue', parenthetical: 'Parenthetical', transition: 'Transition',
  general: 'General', shot: 'Shot', newAct: 'New Act', endOfAct: 'End of Act',
  lyrics: 'Lyrics', showEpisode: 'Show/Episode', castList: 'Cast List',
  [TEXT_MESSAGE_ID]: 'Text Message',
};

/** The style the title page's title is written in: Word's own Title (styles.default.title). */
export const DOCX_TITLE_STYLE = 'Title';

// Each element's case, weight and alignment, from the template the script is
// exported with (utils/printStyle). Set at the start of every export and read
// only while the document is built, which runs without an await, so two
// exports cannot interleave here (the PDF renderer, which awaits, keeps its own).
let printStyle = printStyleResolver(null);
/** The template's own columns, when it sets the speech beside the name
 *  (utils/speechBeside); null keeps the standard screenplay columns. Set per export. */
let elementColumns: ElementColumns | null = null;

// --- Run extraction ---

type RunStyle = Run;

/** Styled runs for a node, with hard breaks flagged. See utils/nodeText. */
function extractRuns(node: JSONContent): RunStyle[] {
  return jsonBlockRuns(node);
}

function applyTypeStyles(runs: RunStyle[], elementId: string): RunStyle[] {
  return applyPrintStyle(runs, printStyle(elementId));
}

/** Runs with an element's print style laid over them: its case, weight, slant, underline and font. */
export function applyPrintStyle<R extends RunStyle>(runs: R[], style: PrintStyle): R[] {
  const { bold: forceBold, italic: forceItalic, underline: forceUnderline, uppercase: forceUpper, lowercase: forceLower, fontFamily } = style;
  if (!forceBold && !forceItalic && !forceUnderline && !forceUpper && !forceLower && !fontFamily) return runs;
  return runs.map((r) => ({
    ...r,
    text: forceUpper ? r.text.toUpperCase() : forceLower ? r.text.toLowerCase() : r.text,
    bold: r.bold || forceBold,
    italic: r.italic || forceItalic,
    underline: r.underline || forceUnderline,
    fontFamily: r.fontFamily || fontFamily || undefined,
  }));
}

/**
 * Turn styled runs into docx TextRuns.
 *
 * A hard break becomes an empty run carrying `break: 1`, which the docx package
 * emits as `<w:br/>` — Word's native in-paragraph line break, so the exported
 * document breaks exactly where the editor does. The `!runs[0].isBreak` guard on
 * the empty-node early-out matters: a node whose only child is a break has one
 * run with `text === ''`, and without it the break would be swallowed.
 *
 * Exported for tests.
 */
export function buildTextRuns(
  runs: RunStyle[],
  docFont: string = FONT_FAMILY,
  /**
   * Footnote references anchored in this block. Word owns the numbering and the
   * layout of a real footnote, so all that is placed here is the reference
   * itself, split into the run stream at the character the note is anchored to.
   */
  refs: readonly FootnoteRef[] = [],
  isEndnote: (noteId: string) => boolean = () => false,
  /** How highlights are written — Word's own, or exact-colour shading. */
  highlightOpts: DocxHighlightOptions = {},
): (TextRun | FootnoteReferenceRun | EndnoteReferenceRun)[] {
  if (refs.length > 0) {
    return buildRunsWithReferences(runs, docFont, refs, isEndnote, highlightOpts);
  }
  if (runs.length === 0 || (runs.length === 1 && runs[0].text === '' && !runs[0].isBreak)) {
    return [new TextRun({ text: '', font: docFont, size: FONT_SIZE_HALFPT })];
  }
  return runs
    .filter((r) => r.isBreak || r.text.length > 0)
    .map((r) =>
      r.isBreak
        ? new TextRun({ text: '', break: 1, font: docFont, size: FONT_SIZE_HALFPT })
        : new TextRun({
            text: r.text,
            // A run styled with its own face keeps it; everything else follows
            // the document.  Either way the face is named per script, so the
            // Hindi in the run is not drawn in a Latin one — see
            // utils/docxScriptFonts.
            font: runFont(r.text, r.fontFamily || docFont),
            size: FONT_SIZE_HALFPT,
            bold: r.bold || undefined,
            italics: r.italic || undefined,
            underline: r.underline ? {} : undefined,
            strike: r.strike || undefined,
            // Text colour and highlight as the writer set them (#226).
            ...docxColorProps(r, highlightOpts),
          }),
    );
}

// --- Indent calculation ---

interface IndentTwips {
  left: number;
  right: number;
}

function indentForType(typeName: string, layout: PageLayout, elementId: string = typeName): IndentTwips {
  const indents = elementColumns?.[elementId] ?? FD_INDENTS[typeName] ?? FD_INDENTS.general;
  const leftIn = indents[0] - layout.leftMargin;
  const rightContentEdgeIn = layout.pageWidth - layout.rightMargin;
  const rightIn = rightContentEdgeIn - indents[1];
  return {
    left: Math.round(leftIn * TWIPS_PER_INCH),
    right: Math.round(rightIn * TWIPS_PER_INCH),
  };
}

function alignmentForType(elementId: string): (typeof AlignmentType)[keyof typeof AlignmentType] {
  const { align } = printStyle(elementId);
  if (align === 'center') return AlignmentType.CENTER;
  if (align === 'right') return AlignmentType.RIGHT;
  if (align === 'justify') return AlignmentType.JUSTIFIED;
  return AlignmentType.LEFT;
}

// --- Header/footer field resolution ---

/**
 * Convert a header/footer template like "Page {page} of {pages} — {title}"
 * into a list of TextRun children. {page} becomes a Word PAGE field (a live
 * value, offset by the section's starting number); {title}, {date}, {revision}
 * are resolved to static text at export time.
 *
 * {pages} is written as a literal when the caller knows the page count, because
 * Word's NUMPAGES counts every physical sheet — including the title page, which
 * a screenplay neither numbers nor counts. NUMPAGES is the fallback only when
 * the count wasn't supplied.
 */
function templateToChildren(
  template: string,
  title: string,
  revisionColor: string,
  docFont: string = FONT_FAMILY,
  totalPages?: number,
): TextRun[] {
  return headerFooterParts(template, title, revisionColor, totalPages).map((part) => (
    typeof part === 'string'
      ? new TextRun({ text: part, font: runFont(part, docFont), size: FONT_SIZE_HALFPT })
      : new TextRun({
        children: [part.field === 'page' ? PageNumber.CURRENT : PageNumber.TOTAL_PAGES],
        font: docFont,
        size: FONT_SIZE_HALFPT,
      })
  ));
}

/** A header/footer template as text, and the page fields the file's own app fills in. */
export type HeaderFooterPart = string | { field: 'page' | 'pages' };

export function headerFooterParts(
  template: string,
  title: string,
  revisionColor: string,
  totalPages?: number,
): HeaderFooterPart[] {
  if (!template) return [];
  const tokenRe = /(\{page\}|\{pages\}|\{title\}|\{date\}|\{revision\}|\{act-scene-page\})/gi;
  const out: HeaderFooterPart[] = [];
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  const pushText = (txt: string) => { if (txt) out.push(txt); };
  while ((m = tokenRe.exec(template)) !== null) {
    pushText(template.slice(lastIndex, m.index));
    const token = m[0].toLowerCase();
    // Word has one header per section, not per page, so it cannot print each
    // page's act and scene: {act-scene-page} keeps the part it can, the number.
    if (token === '{page}' || token === '{act-scene-page}') out.push({ field: 'page' });
    else if (token === '{pages}') {
      if (typeof totalPages === 'number') pushText(String(totalPages));
      else out.push({ field: 'pages' });
    } else if (token === '{title}') pushText(title);
    else if (token === '{date}') pushText(new Date().toLocaleDateString());
    else if (token === '{revision}') pushText(revisionColor);
    lastIndex = tokenRe.lastIndex;
  }
  pushText(template.slice(lastIndex));
  return out;
}

/**
 * Build a single header/footer paragraph that holds left/center/right segments
 * via two tab stops (center, right) — the standard Word recipe for tri-part
 * headers in a single line.
 */
function buildHFParagraph(
  content: HeaderFooterContent,
  contentWidthTwips: number,
  title: string,
  revisionColor: string,
  docFont: string = FONT_FAMILY,
  totalPages?: number,
): Paragraph {
  const centerTab = Math.round(contentWidthTwips / 2);
  const rightTab = contentWidthTwips;

  const children: TextRun[] = [];
  if (content.left) {
    children.push(...templateToChildren(content.left, title, revisionColor, docFont, totalPages));
  }
  if (content.center) {
    children.push(new TextRun({ text: '\t', font: docFont, size: FONT_SIZE_HALFPT }));
    children.push(...templateToChildren(content.center, title, revisionColor, docFont, totalPages));
  }
  if (content.right) {
    children.push(new TextRun({ text: '\t', font: docFont, size: FONT_SIZE_HALFPT }));
    children.push(...templateToChildren(content.right, title, revisionColor, docFont, totalPages));
  }

  return new Paragraph({
    tabStops: [
      { type: TabStopType.CENTER, position: centerTab },
      { type: TabStopType.RIGHT, position: rightTab },
    ],
    children,
  });
}

// --- Title page ---

/**
 * Plain text of a node. Hard breaks come through as newlines, which the title
 * page builder below already splits on to emit `break: 1` runs — so a break in
 * a title-page field renders as a real line break in the DOCX.
 */
const nodeText = jsonBlockText;

/**
 * Build the title-page paragraphs in DOCUMENT ORDER (free-flow / WYSIWYG):
 * titlePage text nodes (aligned by field; title bold + size) and image nodes,
 * exactly as arranged in the editor. Empty titlePage nodes become blank lines.
 */
function buildTitlePageFlow(
  nodes: JSONContent[],
  images: Map<number, { data: Uint8Array; w: number; h: number; align: string; alt: AltText }>,
  docFont: string = FONT_FAMILY,
): Paragraph[] {
  const paras: Paragraph[] = [];
  nodes.forEach((node, i) => {
    if (node.type === 'screenplayImage') {
      const img = images.get(i);
      if (!img) return;
      paras.push(new Paragraph({
        alignment: img.align === 'left' ? AlignmentType.LEFT : img.align === 'right' ? AlignmentType.RIGHT : AlignmentType.CENTER,
        children: [new ImageRun({ type: 'png', data: img.data, transformation: { width: img.w, height: img.h }, altText: docxAltText(img.alt, 'Picture') })],
      }));
      return;
    }
    // A node absorbed into the region that is not a title-page node is a stray
    // blank line (see utils/titlePageRegion); render it as a spacer, never as
    // the title — which is bold, uppercased and possibly 72pt.
    const field = node.type === 'titlePage' ? ((node.attrs?.field as string) || 'title') : 'blank';
    const isTitle = field === 'title';
    const alignment = titlePageAlignment(field, node.attrs?.tpAlign);
    const align = alignment === 'left' ? AlignmentType.LEFT
      : alignment === 'right' ? AlignmentType.RIGHT : AlignmentType.CENTER;
    const size = isTitle ? (Number(node.attrs?.tpTitleFontSize) || 12) * 2 : FONT_SIZE_HALFPT;
    const lines = nodeText(node).split('\n');
    const font = printStyle(titlePageRuleId(titlePageStyleField(field))).fontFamily || docFont;
    const children = lines.map((line, idx) => {
      const txt = isTitle ? line.toUpperCase() : line;
      return new TextRun({
        text: txt,
        font: runFont(txt, font),
        size,
        bold: isTitle || undefined,
        break: idx > 0 ? 1 : undefined,
      });
    });
    paras.push(new Paragraph({
      alignment: align,
      // Word's Title style, a heading at the top of the outline (exportHeadingLevels).
      ...(isTitle && nodeText(node).trim() ? { style: DOCX_TITLE_STYLE } : {}),
      spacing: { line: size * 10, lineRule: LineRuleType.EXACT },
      children: children.length ? children : [new TextRun({ text: '', font: docFont, size: FONT_SIZE_HALFPT })],
    }));
  });
  return paras;
}

// --- Element paragraph builder ---

function buildElementParagraph(
  node: JSONContent,
  layout: PageLayout,
  isFirst: boolean,
  pageBreakBefore = false,
  docFont: string = FONT_FAMILY,
  spaceBeforeLines: Record<string, number> = DEFAULT_SPACE_BEFORE,
  /** References anchored in this block, with the note number each carries. */
  refs: readonly FootnoteRef[] = [],
  isEndnote: (noteId: string) => boolean = () => false,
  /** How revised paragraphs are marked; null writes no marks. */
  revisionMarks: RevisionSettings | null = null,
  dualColumn?: { width: number; first: boolean },
  highlightOpts: DocxHighlightOptions = {},
  /** The paragraph's line pitch (utils/lineSpacing); 12pt at standard spacing. */
  lineHeightPt: number = LINE_HEIGHT_PT,
  /** The template's first-line indents (utils/firstLineIndent). */
  firstLineIndents: FirstLineIndentSource | null = null,
  /** A cell of a speech-beside-the-name table (utils/speechBeside): the
   *  paragraph's indents inside the cell, the cell's own left edge and width
   *  from the left margin, and the space above it. */
  besideCell?: { indent: IndentTwips; offset: number; width: number; spaceBeforePt: number },
): Paragraph {
  const typeName = node.type || 'general';
  const padding = DUAL_PADDING[typeName] ?? [0.3, 0.1];
  const scale = dualColumn ? Math.min(1, dualColumn.width / (3 * TWIPS_PER_INCH)) : 1;
  const elementId = elementIdOf(node);
  const indent = besideCell
    ? besideCell.indent
    : dualColumn ? { left: Math.round(padding[0] * TWIPS_PER_INCH * scale), right: Math.round(padding[1] * TWIPS_PER_INCH * scale) } : indentForType(typeName, layout, elementId);
  let alignment = alignmentForType(elementId);
  // Word keeps the space above a paragraph that starts a page, where the PDF
  // drops it. A format's own elements ("PAGE ONE" in a comic) start at the top.
  const opensPage = pageBreakBefore && typeName === 'customElement';
  const sb = besideCell ? besideCell.spaceBeforePt : dualColumn ? (dualColumn.first && typeName === 'character' ? LINE_HEIGHT_PT : 0) : isFirst || opensPage ? 0 : (spaceBeforeLines[elementId] ?? 0) * LINE_HEIGHT_PT;
  const styledRuns = applyTypeStyles(extractRuns(node), elementId);
  let children: (TextRun | FootnoteReferenceRun | EndnoteReferenceRun)[] = buildTextRuns(styledRuns, docFont, refs, isEndnote, highlightOpts);

  // A revised paragraph's mark, in the right margin where the PDF prints it.
  // Word wraps the text itself, so it is one mark on the paragraph's last
  // line: a tab to a stop past the right indent, which Word lets the text run
  // out to. A right-aligned or centred line would carry the tab off with it,
  // so a single-line one is laid out with tab stops instead — the same place
  // on the page, and room for the mark after it.
  const revision = revisionMarks ? blockRevision(node) : null;
  let tabStops: { type: (typeof TabStopType)[keyof typeof TabStopType]; position: number }[] | undefined;
  if (revision !== null) {
    const pageMarkX = Math.round((revisionMarkXPt(layout.pageWidth * 72) / 72 - layout.leftMargin) * TWIPS_PER_INCH);
    const markX = dualColumn ? dualColumn.width - 60
      : besideCell ? Math.max(0, Math.min(besideCell.width - 60, pageMarkX - besideCell.offset)) : pageMarkX;
    tabStops = [{ type: TabStopType.LEFT, position: markX }];
    const singleLine = !styledRuns.some((r) => r.isBreak);
    const textRight = (dualColumn?.width ?? besideCell?.width ?? Math.round((layout.pageWidth - layout.leftMargin - layout.rightMargin) * TWIPS_PER_INCH)) - indent.right;
    if (singleLine && alignment !== AlignmentType.LEFT) {
      const lead = alignment === AlignmentType.RIGHT
        ? { type: TabStopType.RIGHT, position: textRight }
        : { type: TabStopType.CENTER, position: Math.round((indent.left + textRight) / 2) };
      tabStops = [lead, ...tabStops];
      children = [new TextRun({ children: [new Tab()], font: docFont, size: FONT_SIZE_HALFPT }), ...children];
      alignment = AlignmentType.LEFT;
    }
    children = [
      ...children,
      // A real <w:tab/>: a tab character inside the text is not one to Word.
      new TextRun({
        children: [new Tab(), revisionMarkFor(revisionMarks, revision)],
        font: docFont, size: FONT_SIZE_HALFPT, bold: true,
      }),
    ];
  }

  // An element number (utils/elementNumbers) hangs in the margin left of the
  // text: the first line starts an inch early, a right tab puts the number's
  // end 0.15" before the text, and a left tab at the indent brings the text
  // back to where it always starts. Every line wraps at the width it had.
  // A centred or right-aligned element has no left edge to hang it from, so
  // there the number simply leads the line.
  let hanging: number | undefined;
  const number = elementNumberOf(node);
  if (number) {
    const numberRun = new TextRun({
      text: number, font: runFont(number, docFont), size: FONT_SIZE_HALFPT,
      bold: false, italics: false, allCaps: false,
    });
    if (alignmentForType(elementId) === AlignmentType.LEFT && alignment === AlignmentType.LEFT) {
      hanging = dualColumn ? Math.min(TWIPS_PER_INCH / 4, indent.left)
        : besideCell ? Math.min(TWIPS_PER_INCH, indent.left) : TWIPS_PER_INCH;
      tabStops = [
        { type: TabStopType.RIGHT, position: dualColumn || besideCell ? Math.max(0, indent.left - Math.round(0.15 * TWIPS_PER_INCH)) : indent.left - Math.round(0.15 * TWIPS_PER_INCH) },
        { type: TabStopType.LEFT, position: indent.left },
        ...(tabStops ?? []),
      ];
      const tab = () => new TextRun({ children: [new Tab()], font: docFont, size: FONT_SIZE_HALFPT });
      children = [tab(), numberRun, tab(), ...children];
    } else {
      children = [numberRun, new TextRun({ text: ' ', font: docFont, size: FONT_SIZE_HALFPT }), ...children];
    }
  }

  const firstLine = dualColumn ? 0 : Math.round(firstLineIndentIn(firstLineIndents, elementId) * TWIPS_PER_INCH);

  return new Paragraph({
    alignment,
    ...(tabStops ? { tabStops } : {}),
    style: STYLE_NAMES[elementId] ? elementId : undefined,
    indent: {
      left: indent.left,
      right: indent.right,
      ...(hanging !== undefined ? { hanging } : firstLine ? { firstLine } : {}),
    },
    pageBreakBefore: pageBreakBefore || undefined,
    ...(dualColumn ? { keepNext: ['character', 'parenthetical'].includes(typeName) } : {}),
    spacing: {
      before: sb * TWIPS_PER_POINT,
      // Exact, so Word draws the pitch the editor and the PDF draw. Line
      // spacing is in eighths of a line, which is 30 twips: always whole.
      line: Math.round(lineHeightPt * TWIPS_PER_POINT),
      lineRule: LineRuleType.EXACT,
    },
    children,
  });
}

/**
 * The same run stream, with a footnote reference dropped in at each anchor.
 *
 * Word draws the superscript, numbers it, lays the note out at the foot of the
 * page and reflows it as the document changes — so nothing here writes a
 * number. The reference is placed after the last character of the annotated
 * phrase, which is where the plan recorded it.
 */
function buildRunsWithReferences(
  runs: RunStyle[],
  docFont: string,
  refs: readonly FootnoteRef[],
  isEndnote: (noteId: string) => boolean,
  highlightOpts: DocxHighlightOptions = {},
): (TextRun | FootnoteReferenceRun | EndnoteReferenceRun)[] {
  const sorted = [...refs].sort((a, b) => a.charOffset - b.charOffset);
  const out: (TextRun | FootnoteReferenceRun | EndnoteReferenceRun)[] = [];
  // Each note chooses for itself, so the kind of reference is decided per ref
  // rather than per paragraph.
  const reference = (ref: FootnoteRef) =>
    isEndnote(ref.noteId) ? new EndnoteReferenceRun(ref.number) : new FootnoteReferenceRun(ref.number);

  const styled = (r: RunStyle, text: string) => new TextRun({
    text,
    font: runFont(text, r.fontFamily || docFont),
    size: FONT_SIZE_HALFPT,
    bold: r.bold || undefined,
    italics: r.italic || undefined,
    underline: r.underline ? {} : undefined,
    strike: r.strike || undefined,
    ...docxColorProps(r, highlightOpts),
  });

  let pos = 0;
  let ri = 0;
  for (const r of runs) {
    if (r.isBreak) {
      out.push(new TextRun({ text: '', break: 1, font: docFont, size: FONT_SIZE_HALFPT }));
      pos += 1;
      continue;
    }
    const len = r.text.length;
    let cursor = 0;
    while (ri < sorted.length && sorted[ri].charOffset > pos && sorted[ri].charOffset <= pos + len) {
      const at = sorted[ri].charOffset - pos;
      const head = r.text.slice(cursor, at);
      if (head.length > 0) out.push(styled(r, head));
      out.push(reference(sorted[ri]));
      cursor = at;
      ri++;
    }
    const tail = r.text.slice(cursor);
    if (tail.length > 0) out.push(styled(r, tail));
    pos += len;
  }

  return out.length > 0
    ? out
    : [new TextRun({ text: '', font: docFont, size: FONT_SIZE_HALFPT })];
}

// --- Main export ---

export interface DocxExportOptions {
  /**
   * Printing script notes. Word gets real footnotes or endnotes from these and
   * lays them out itself. Absent — the usual case — and the output is what it
   * always was.
   */
  footnotes?: FootnotePlan | null;
  documentTitle?: string;
  revisionColor?: string;
  /** The document's typeface; defaults to the screenplay Courier. */
  documentFont?: string;
  /** Script pages as OpenDraft paginated them, excluding the title page. Lets
   *  `{pages}` be written as a literal instead of Word's NUMPAGES, which counts
   *  the title page and so is always one too high for a script that has one. */
  scriptPageCount?: number;
  /** Whether the title page is written at all. Absent or true keeps it. The
   *  writer's preference, shared with print and PDF — see `PDFExportOptions`. */
  includeTitlePage?: boolean;
  /** Revised paragraphs get a mark in the right margin, in these characters.
   *  Absent: an asterisk. `showRevisionMarks: false` writes none. */
  revisionSettings?: RevisionSettings | null;
  showRevisionMarks?: boolean;
  /** Print the numbers the active format puts on elements other than scene
   *  headings (utils/elementNumbers), in the left margin. Absent or false
   *  writes none. */
  elementNumbersVisible?: boolean;
  /** Scene numbers are shown — only for the 12.3 element-number style; Word
   *  export writes no scene numbers of its own. */
  sceneNumbersVisible?: boolean;
  /** Write highlights as shading in their exact colours rather than as Word's
   *  own highlights in the nearest of its colours, which Word can remove.
   *  Absent or false: Word highlights. See utils/docxColors. */
  exactHighlights?: boolean;
  /** The format to lay the document out by, for one that is not the open
   *  script (a synopsis). Absent: the editor's format. */
  template?: FormattingTemplate | null;
}

/**
 * A language as Word records it on a run: East Asian and complex-script text
 * (Arabic, the Indic scripts, Thai…) each have their own slot, and Word reads
 * the language of such text from that slot, not from the Latin one.
 */
export function docxRunLanguage(tag: string): { value: string; eastAsia?: string; bidirectional?: string } {
  const base = tag.split('-')[0].toLowerCase();
  if (['zh', 'ja', 'ko'].includes(base)) return { value: tag, eastAsia: tag };
  if (['ar', 'fa', 'ur', 'he', 'yi', 'hi', 'bn', 'ta', 'te', 'kn', 'ml', 'gu', 'pa', 'mr', 'or', 'th', 'si', 'ne'].includes(base)) {
    return { value: tag, bidirectional: tag };
  }
  return { value: tag };
}

export async function exportDocx(
  doc: JSONContent,
  title: string,
  layout: PageLayout,
  options?: DocxExportOptions,
): Promise<void> {
  const { saveFile } = await import('./fileOps');
  const filename = `${sanitizeExportFilename(title)}.docx`;
  await saveFile(await renderDocx(doc, title, layout, options), filename, [{ name: 'Word Document', extensions: ['docx'] }]);
}

/** The Word document's bytes, for a caller that puts the file somewhere itself. */
export async function renderDocx(
  doc: JSONContent,
  title: string,
  layout: PageLayout,
  options?: DocxExportOptions,
): Promise<Uint8Array> {
  // Read before the copy below, which keeps only the document.
  // Only a language the writer set: Word marks every run with it, and a guess would be wrong in spell-check too.
  const language = writerLanguage(doc);
  // Labels for numbered elements, on a copy; the same document when none are.
  doc = withElementNumbers(doc, {
    visible: options?.elementNumbersVisible !== false,
    // Omitted options preserve stored references without enabling counters.
    ...(options?.elementNumbersVisible === undefined ? { rules: {} } : {}),
    sceneNumbersVisible: options?.sceneNumbersVisible === true,
    // An inline number (PANEL 3) prints as the start of its line.
    inlineAsText: true,
  });

  // Separate the title-page region (the leading run of titlePage + image nodes)
  // from the body. The title page renders its nodes in DOCUMENT ORDER (free-flow),
  // matching the editor and PDF.
  // Where the title page ends. Shared with the paginator, the PDF exporter and
  // the Title Page dialog so all four agree even when something stray sits above
  // the title (issue #52) — see utils/titlePageRegion.
  const bodyNodes: JSONContent[] = [];
  /** Index in the original document, per body node — the footnote plan's key. */
  const bodySrcIndex: number[] = [];
  const titleRegionNodes: JSONContent[] = [];
  const docNodes = doc?.content ?? [];
  const region = findTitlePageRegion(
    docNodes.map(node => titlePageNodeInfo(node.type || 'general', nodeText(node), node.attrs)),
  );
  // Excluded by the writer: drop the region outright rather than letting it fall
  // through to the body, which is the path for a region that was never a title
  // page and so keeps whatever carries text.
  const excludeTitlePage = options?.includeTitlePage === false;
  const hasTitlePage = region.isReal && !excludeTitlePage;
  const dropTitleRegion = region.isReal && excludeTitlePage;
  docNodes.forEach((node, index) => {
    // Sections and Notes never reach the page — see utils/nonPrinting.ts.
    if (isNonPrintingType(node.type)) return;
    if (dropTitleRegion && index < region.length) return;
    if (hasTitlePage && index < region.length) {
      titleRegionNodes.push(node);
      return;
    }
    // Nothing worth a title page: the region's nodes are body content after all.
    // Blank title-page spacers are dropped rather than written as a screenful of
    // empty lines; anything carrying text is kept, where the old code discarded
    // the whole region.
    if (!hasTitlePage && node.type === 'titlePage' && nodeText(node).trim() === '') return;
    bodyNodes.push(node);
    bodySrcIndex.push(index);
  });

  // Page geometry in twips
  const pageWidthTw = Math.round(layout.pageWidth * TWIPS_PER_INCH);
  const pageHeightTw = Math.round(layout.pageHeight * TWIPS_PER_INCH);
  const leftMarginTw = Math.round(layout.leftMargin * TWIPS_PER_INCH);
  const rightMarginTw = Math.round(layout.rightMargin * TWIPS_PER_INCH);
  const topMarginTw = Math.round(layout.topMargin * TWIPS_PER_POINT);
  const bottomMarginTw = Math.round(layout.bottomMargin * TWIPS_PER_POINT);
  const headerMarginTw = Math.round(layout.headerMargin * TWIPS_PER_POINT);
  const footerMarginTw = Math.round(layout.footerMargin * TWIPS_PER_POINT);
  const contentWidthTw = pageWidthTw - leftMarginTw - rightMarginTw;

  const docTitle = options?.documentTitle || title;
  const revColor = options?.revisionColor || '';
  const revisionMarks = options?.showRevisionMarks === false
    ? null
    : (options?.revisionSettings ?? DEFAULT_REVISION_SETTINGS);
  const docFont = options?.documentFont || FONT_FAMILY;
  const highlightOpts: DocxHighlightOptions = { exactHighlights: options?.exactHighlights === true };

  // Printing notes reach a file only when the writer asked them to.
  const plan = options?.footnotes && options.footnotes.settings.includeInExports
    ? options.footnotes
    : null;

  /**
   * The notes themselves, keyed by the number their reference carries.
   *
   * These become real Word footnotes (or endnotes): Word numbers them, places
   * them, draws the separator and reflows them as the document is edited. The
   * one thing it will not take from us is the numbering FORMAT — the library
   * writes no `w:footnotePr` — so a script set to roman numerals here still
   * reads 1, 2, 3 in Word. That is worth saying in the manual rather than
   * pretending otherwise.
   */
  const noteParagraphs = (entry: { blocks: readonly { kind: string }[] }): Paragraph[] => {
    const paragraphs: Paragraph[] = [];
    for (const b of entry.blocks as NoteBlockLike[]) {
      if (b.kind === 'image') continue;
      paragraphs.push(new Paragraph({
        children: [new TextRun({ text: noteBlockText(b), font: runFont(noteBlockText(b), docFont), size: FONT_SIZE_HALFPT })],
      }));
    }
    if (paragraphs.length === 0) {
      paragraphs.push(new Paragraph({
        children: [new TextRun({ text: '', font: docFont, size: FONT_SIZE_HALFPT })],
      }));
    }
    return paragraphs;
  };

  // Only an ANCHORED note can become a real Word footnote or endnote: Word's
  // note exists because a reference points at it. Each one chooses its own
  // kind, so both maps can be populated at once. General notes have nothing to
  // point from and are appended as ordinary paragraphs further down.
  const footnotesMap: Record<string, { children: Paragraph[] }> = {};
  const endnotesMap: Record<string, { children: Paragraph[] }> = {};
  if (plan) {
    for (const entry of plan.entries) footnotesMap[String(entry.number)] = { children: noteParagraphs(entry) };
    for (const entry of plan.anchoredEndnotes) endnotesMap[String(entry.number)] = { children: noteParagraphs(entry) };
  }
  const hf = resolveHeaderFooter(layout);
  const headerContent = hf.headerContent;
  const footerContent = hf.footerContent;
  const showHeader = !!(headerContent.left || headerContent.center || headerContent.right);
  const showFooter = !!(footerContent.left || footerContent.center || footerContent.right);
  // The number the FIRST script page carries. Word's "different first page" is
  // the only per-page switch available, so each band is compared against this
  // one number — they are decided independently, never as a single shared flag.
  const firstPrinted = hf.startingPageNumber;
  const headerOnFirst = hf.headerStartPage <= firstPrinted;
  const footerOnFirst = hf.footerStartPage <= firstPrinted;
  const totalPrinted = typeof options?.scriptPageCount === 'number' && options.scriptPageCount > 0
    ? printedPageNumber(options.scriptPageCount, hf.startingPageNumber)
    : undefined;
  // Word can only special-case a section's first page. A band told to start
  // later than the second script page still appears there; say so rather than
  // exporting a file that silently disagrees with the PDF.
  if ((showHeader && hf.headerStartPage > firstPrinted + 1)
    || (showFooter && hf.footerStartPage > firstPrinted + 1)) {
    console.warn(
      '[docx] Word can only suppress a header/footer on the first page of a section; '
      + 'a start page beyond the second script page is exported as "skip the first page".',
    );
  }

  // Body paragraphs
  // Pre-load inserted images (async) before building paragraphs.
  const contentWidthPx = contentWidthTw / 15; // 15 twips per CSS px @ 96dpi
  const imageMap = new Map<number, { data: Uint8Array; w: number; h: number; align: string; alt: AltText }>();
  for (let i = 0; i < bodyNodes.length; i++) {
    if (bodyNodes[i].type !== 'screenplayImage') continue;
    const attrs = (bodyNodes[i].attrs || {}) as Record<string, unknown>;
    const url = resolveImageUrl(attrs);
    if (!url) continue;
    const b = await loadImageBytes(url);
    if (!b) continue;
    const widthPx = Number(attrs.width) || 0;
    let w = widthPx > 0 ? widthPx : Math.min(b.width, Math.round(contentWidthPx * 0.9));
    w = Math.min(w, Math.round(contentWidthPx));
    const h = Math.round(w * (b.height / (b.width || 1)));
    imageMap.set(i, { data: b.data, w, h, align: (attrs.align as string) || 'center', alt: readAltText(attrs) });
  }

  // Pre-load title-page images, keyed by their index in the title region (so the
  // flow builder can place them in document order).
  const titleImageMap = new Map<number, { data: Uint8Array; w: number; h: number; align: string; alt: AltText }>();
  for (let i = 0; i < titleRegionNodes.length; i++) {
    const node = titleRegionNodes[i];
    if (node.type !== 'screenplayImage') continue;
    const attrs = (node.attrs || {}) as Record<string, unknown>;
    const url = resolveImageUrl(attrs);
    if (!url) continue;
    const b = await loadImageBytes(url);
    if (!b) continue;
    const widthPx = Number(attrs.width) || 0;
    let w = widthPx > 0 ? widthPx : Math.min(b.width, Math.round(contentWidthPx * 0.5));
    w = Math.min(w, Math.round(contentWidthPx));
    const h = Math.round(w * (b.height / (b.width || 1)));
    titleImageMap.set(i, { data: b.data, w, h, align: (attrs.align as string) || 'center', alt: readAltText(attrs) });
  }

  // Storyboard frames for AV bodies, loaded up front like the inserted images.
  const avImageMap = new Map<string, AvDocxImage>();
  for (const node of bodyNodes) {
    if (node.type !== 'avBlock') continue;
    for (const rn of avRowNodes(node)) {
      if (!rn.image) continue;
      const attrs = (rn.image.attrs || {}) as Record<string, unknown>;
      const key = avFrameKey(attrs as { src?: string | null; assetId?: string | null; scratchId?: string | null });
      if (!key || avImageMap.has(key)) continue;
      const url = resolveImageUrl(attrs);
      if (!url) continue;
      try {
        const b = await loadImageBytes(url);
        if (b) avImageMap.set(key, { data: b.data, width: b.width, height: b.height, type: 'png' });
      } catch (err) {
        // A frame that will not load must not fail the whole export.
        console.warn('[docx] could not load storyboard frame', err);
      }
    }
  }

  // Element ids the active template requires to start a new page (e.g. TV newAct).
  const forceBreakIds = withLayoutBreaks(getForceBreakIds(), layout);
  // Blank lines before each element, from the same template the editor
  // paginates with — resolved once so the whole document uses one answer.
  const spaceBeforeLines = getSpaceBefore();
  // How far apart each element's lines are drawn — the template's line
  // spacing, which the editor's pagination reads too.
  const lineSpacing = options?.template ? lineSpacingResolver(options.template) : getLineSpacing();
  const template = options?.template ?? activeTemplate();
  const firstLineIndents = template;
  printStyle = printStyleResolver(template);
  elementColumns = templateColumns(template);
  const besideIds = besideSpeechIds(template);

  // Tables live alongside paragraphs: an AV body is written as a real Word
  // table so Word repeats its header row and keeps each shot whole.
  const bodyParagraphs: (Paragraph | Table)[] = [];
  for (let i = 0; i < bodyNodes.length; i++) {
    // The title page lives in its own section, and a section break already
    // starts a new page — adding `pageBreakBefore` to the body's first
    // paragraph on top of it would leave a blank sheet in between.
    // The template's forced-break elements and the per-element "start on new
    // page" flag still each open a page of their own.
    const forcePageBreak = i > 0 && jsonStartsOwnPage(bodyNodes[i], forceBreakIds, printingIdBefore(bodyNodes, i));
    // A speech beside its name (utils/speechBeside): a borderless two-column
    // table, the name in the left cell and the whole speech in the right, so
    // Word puts them on one line and wraps each in its own column.
    const nameColumn = elementColumns?.character;
    const next = bodyNodes[i + 1];
    if (
      nameColumn && bodyNodes[i].type === 'character' && next && besideIds.has(next.type ?? '')
      && !jsonStartsOwnPage(next, forceBreakIds)
    ) {
      if (forcePageBreak) bodyParagraphs.push(new Paragraph({ pageBreakBefore: true, children: [] }));
      const nameNode = bodyNodes[i];
      const leftWidth = Math.max(TWIPS_PER_INCH / 4, Math.min(contentWidthTw - TWIPS_PER_INCH / 4,
        Math.round((nameColumn[1] - layout.leftMargin) * TWIPS_PER_INCH)));
      // An element number hangs an inch to the left of the name. The cell
      // has no room there, so it starts that much further out, into the page
      // margin, and the name stays where it was.
      const nameIndent = Math.max(0, Math.round((nameColumn[0] - layout.leftMargin) * TWIPS_PER_INCH));
      const outdent = elementNumberOf(nameNode)
        ? Math.max(0, Math.min(Math.round(layout.leftMargin * TWIPS_PER_INCH), TWIPS_PER_INCH - nameIndent)) : 0;
      const widths = [leftWidth + outdent, contentWidthTw - leftWidth];
      const nameSbPt = i === 0 ? 0 : (spaceBeforeLines[nameNode.type ?? 'character'] ?? 0) * LINE_HEIGHT_PT;
      const paragraphFor = (node: JSONContent, srcIndex: number, cell: NonNullable<Parameters<typeof buildElementParagraph>[13]>) =>
        buildElementParagraph(
          node, layout, false, false, docFont, spaceBeforeLines,
          plan?.refsByNode.get(srcIndex) ?? [],
          (noteId) => !!plan && !plan.footnoteIds.has(noteId),
          revisionMarks, undefined, highlightOpts,
          LINE_HEIGHT_PT * lineSpacing.multiplierOf(node as { type?: string; attrs?: Record<string, unknown> }),
          firstLineIndents, cell,
        );
      const twipsOf = (inches: number) => Math.round(inches * TWIPS_PER_INCH);
      const nameParagraph = paragraphFor(nameNode, bodySrcIndex[i], {
        indent: { left: nameIndent + outdent, right: 0 },
        offset: -outdent, width: widths[0], spaceBeforePt: nameSbPt,
      });
      const speech: Paragraph[] = [];
      let j = i + 1;
      while (j < bodyNodes.length && BESIDE_SPEECH_IDS.includes(bodyNodes[j].type ?? '')
        && !jsonStartsOwnPage(bodyNodes[j], forceBreakIds)) {
        const node = bodyNodes[j];
        const column = elementColumns?.[elementIdOf(node)] ?? FD_INDENTS[node.type ?? 'dialogue'] ?? FD_INDENTS.dialogue;
        // The first part sits level with the name; the rest keep their own spacing.
        const sbPt = j === i + 1 ? nameSbPt : (spaceBeforeLines[node.type ?? 'dialogue'] ?? 0) * LINE_HEIGHT_PT;
        speech.push(paragraphFor(node, bodySrcIndex[j], {
          indent: {
            left: Math.max(0, twipsOf(column[0] - nameColumn[1])),
            right: Math.max(0, twipsOf(layout.pageWidth - layout.rightMargin - column[1])),
          },
          offset: leftWidth, width: widths[1], spaceBeforePt: sbPt,
        }));
        j++;
      }
      const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' } as const;
      const borders = { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder };
      bodyParagraphs.push(new Table({
        width: { size: contentWidthTw + outdent, type: WidthType.DXA },
        ...(outdent ? { indent: { size: -outdent, type: WidthType.DXA } } : {}),
        layout: TableLayoutType.FIXED,
        columnWidths: widths,
        borders: { ...borders, insideHorizontal: noBorder, insideVertical: noBorder },
        rows: [new TableRow({
          // A long speech runs on over the page, as any other speech does.
          cantSplit: false,
          children: [[nameParagraph], speech].map((children, col) => new TableCell({
            width: { size: widths[col], type: WidthType.DXA },
            borders, margins: { top: 0, bottom: 0, left: 0, right: 0 },
            verticalAlign: VerticalAlign.TOP,
            children,
          })),
        })],
      }));
      // Adjacent Word tables otherwise merge into one.
      bodyParagraphs.push(new Paragraph({ style: DOCX_DUAL_SEPARATOR_STYLE, spacing: { before: 0, after: 0, line: 1, lineRule: LineRuleType.EXACT }, children: [] }));
      i = j - 1;
      continue;
    }
    if (bodyNodes[i].type === 'dualDialogue') {
      if (forcePageBreak) bodyParagraphs.push(new Paragraph({ pageBreakBefore: true, children: [] }));
      const widths = [Math.floor(contentWidthTw / 2), contentWidthTw - Math.floor(contentWidthTw / 2)];
      const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' } as const;
      const borders = { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder };
      const columns = bodyNodes[i].content ?? [];
      bodyParagraphs.push(new Table({
        width: { size: contentWidthTw, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: widths,
        borders: { ...borders, insideHorizontal: noBorder, insideVertical: noBorder },
        rows: [new TableRow({
          // Let Word paginate long speeches; keeping the entire row together
          // would move or overflow a multi-page exchange.
          cantSplit: false,
          children: widths.map((width, col) => new TableCell({
            width: { size: width, type: WidthType.DXA },
            borders, margins: { top: 0, bottom: 0, left: 0, right: 0 },
            verticalAlign: VerticalAlign.TOP,
            children: columns[col]?.content?.length ? columns[col].content!.map((child, index) =>
              buildElementParagraph(child, layout, false, jsonStartsOwnPage(child, forceBreakIds), docFont, spaceBeforeLines,
                [], undefined, revisionMarks, { width, first: index === 0 }, highlightOpts)) : [new Paragraph({ children: [] })],
          })),
        })],
      }));
      // Adjacent Word tables otherwise merge, including a following AV body.
      bodyParagraphs.push(new Paragraph({ style: DOCX_DUAL_SEPARATOR_STYLE, spacing: { before: 0, after: 0, line: 1, lineRule: LineRuleType.EXACT }, children: [] }));
      continue;
    }
    if (bodyNodes[i].type === 'avBlock') {
      const node = bodyNodes[i];
      const body = extractAvBodies({ type: 'doc', content: [node] })[0];
      if (body) {
        const cfg = readColumnConfig(node.attrs);
        const repeatHeaders = (node.attrs as { repeatHeaders?: boolean } | undefined)?.repeatHeaders !== false;
        // A forced break before a table goes on an empty paragraph — a Table
        // has no pageBreakBefore of its own.
        if (forcePageBreak) {
          bodyParagraphs.push(new Paragraph({ pageBreakBefore: true, children: [] }));
        }
        bodyParagraphs.push(buildAvTable(body, node, {
          widths: cfg.widths,
          repeatHeaders,
          contentWidthTw,
          font: docFont,
          sizeHalfPt: FONT_SIZE_HALFPT,
          images: avImageMap,
          highlightOpts,
        }));
        const total = buildAvTotalParagraph(body, docFont, FONT_SIZE_HALFPT);
        if (total) bodyParagraphs.push(total);
        // Word merges two adjacent tables into one; a trailing empty paragraph
        // keeps two AV bodies separate.
        bodyParagraphs.push(new Paragraph({ children: [] }));
      }
      continue;
    }
    const img = imageMap.get(i);
    if (img) {
      bodyParagraphs.push(new Paragraph({
        alignment: img.align === 'left' ? AlignmentType.LEFT : img.align === 'right' ? AlignmentType.RIGHT : AlignmentType.CENTER,
        ...(forcePageBreak ? { pageBreakBefore: true } : {}),
        children: [new ImageRun({ type: 'png', data: img.data, transformation: { width: img.w, height: img.h }, altText: docxAltText(img.alt, 'Picture') })],
      }));
      continue;
    }
    bodyParagraphs.push(
      buildElementParagraph(
        bodyNodes[i], layout, i === 0, forcePageBreak, docFont, spaceBeforeLines,
        plan?.refsByNode.get(bodySrcIndex[i]) ?? [],
        (noteId) => !!plan && !plan.footnoteIds.has(noteId),
        revisionMarks,
        undefined,
        highlightOpts,
        LINE_HEIGHT_PT * lineSpacing.multiplierOf(bodyNodes[i] as { type?: string; attrs?: Record<string, unknown> }),
        firstLineIndents,
      ),
    );
  }
  // General notes close the document under a NOTES heading. They cannot be Word
  // footnotes — nothing references them — so they are written as ordinary
  // paragraphs, which is what they are.
  if (plan && plan.generalEntries.length > 0) {
    bodyParagraphs.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      pageBreakBefore: true,
      spacing: { line: LINE_HEIGHT_PT * TWIPS_PER_POINT, lineRule: LineRuleType.EXACT },
      // i18n-ignore written into the exported file
      children: [new TextRun({ text: 'NOTES', font: docFont, size: FONT_SIZE_HALFPT })],
    }));
    for (const entry of plan.generalEntries) {
      const head = entry.title ? `${entry.entryLabel} ${entry.title}` : entry.entryLabel;
      bodyParagraphs.push(new Paragraph({
        spacing: { before: LINE_HEIGHT_PT * TWIPS_PER_POINT, line: LINE_HEIGHT_PT * TWIPS_PER_POINT, lineRule: LineRuleType.EXACT },
        children: [new TextRun({ text: head, font: runFont(head, docFont), size: FONT_SIZE_HALFPT, bold: !!entry.title })],
      }));
      for (const b of entry.blocks) {
        if (b.kind === 'image') continue;
        bodyParagraphs.push(new Paragraph({
          spacing: { line: LINE_HEIGHT_PT * TWIPS_PER_POINT, lineRule: LineRuleType.EXACT },
          children: [new TextRun({ text: noteBlockText(b), font: runFont(noteBlockText(b), docFont), size: FONT_SIZE_HALFPT })],
        }));
      }
    }
  }

  if (bodyParagraphs.length === 0) {
    bodyParagraphs.push(
      new Paragraph({
        spacing: { line: 240, lineRule: LineRuleType.EXACT },
        children: [new TextRun({ text: '', font: FONT_FAMILY, size: FONT_SIZE_HALFPT })],
      }),
    );
  }

  // Build sections.
  //
  // A title page needs its OWN section, not just a blanked first-page header on
  // a shared one. Word numbers physical sheets, so with one section the title
  // page is page 1 and the first script page is page 2 — which printed "2." on
  // the opening page and gave the first script page a header that the layout
  // said to suppress. A second section restarts numbering at the script's
  // starting number and gets its own "different first page", so "first page"
  // means the first page of the SCRIPT rather than the title page.
  const headerPara = showHeader
    ? buildHFParagraph(headerContent, contentWidthTw, docTitle, revColor, docFont, totalPrinted)
    : null;
  const footerPara = showFooter
    ? buildHFParagraph(footerContent, contentWidthTw, docTitle, revColor, docFont, totalPrinted)
    : null;

  const sectionPageProps = {
    page: {
      size: { width: pageWidthTw, height: pageHeightTw },
      margin: {
        top: topMarginTw,
        bottom: bottomMarginTw,
        left: leftMarginTw,
        right: rightMarginTw,
        header: headerMarginTw,
        footer: footerMarginTw,
      },
    },
  } as const;

  const emptyP = (): Paragraph => new Paragraph({
    children: [new TextRun({ text: '', font: FONT_FAMILY, size: FONT_SIZE_HALFPT })],
  });

  /** Header/footer set for the section that holds the screenplay. Each band's
   *  first page is decided on its own, so a footer that starts on page 1
   *  survives a header that starts on page 2 — they used to share one flag. */
  const buildScriptBands = () => {
    const differentFirst = (showHeader && !headerOnFirst) || (showFooter && !footerOnFirst);
    const headers: { default?: Header; first?: Header } = {};
    const footers: { default?: Footer; first?: Footer } = {};
    if (headerPara) {
      headers.default = new Header({ children: [headerPara] });
      // With w:titlePg set, a band with no first-page definition renders blank.
      // The band that DOES belong on page 1 has to repeat its content there.
      if (differentFirst) {
        headers.first = headerOnFirst
          ? new Header({ children: [headerPara] })
          : new Header({ children: [emptyP()] });
      }
    }
    if (footerPara) {
      footers.default = new Footer({ children: [footerPara] });
      if (differentFirst) {
        footers.first = footerOnFirst
          ? new Footer({ children: [footerPara] })
          : new Footer({ children: [emptyP()] });
      }
    }
    return { differentFirst, headers, footers };
  };

  const sections: ISectionOptions[] = [];
  const { differentFirst, headers, footers } = buildScriptBands();
  const scriptProps: Record<string, unknown> = {
    ...sectionPageProps,
    // Restart the count so the first script page carries the number the layout
    // says it should, whatever precedes it.
    page: { ...sectionPageProps.page, pageNumbers: { start: hf.startingPageNumber } },
  };
  if (differentFirst) scriptProps.titlePage = true;

  if (hasTitlePage) {
    // Section 1 — the title page: never numbered, never carries a band.
    sections.push({
      properties: sectionPageProps as never,
      children: buildTitlePageFlow(titleRegionNodes, titleImageMap, docFont),
    });
    // Section 2 — the screenplay. A section break already starts a new page, so
    // the body's first paragraph must NOT also carry `pageBreakBefore`; the two
    // together leave a blank sheet between the title page and the script.
    sections.push({
      properties: scriptProps as never,
      headers: Object.keys(headers).length > 0 ? headers : undefined,
      footers: Object.keys(footers).length > 0 ? footers : undefined,
      children: bodyParagraphs,
    });
  } else {
    sections.push({
      properties: scriptProps as never,
      headers: Object.keys(headers).length > 0 ? headers : undefined,
      footers: Object.keys(footers).length > 0 ? footers : undefined,
      children: bodyParagraphs,
    });
  }

  const hasTitle = titleRegionNodes.some((node) => node.type === 'titlePage'
    && ((node.attrs?.field as string) || 'title') === 'title' && nodeText(node).trim() !== '');
  const headingLevels = exportHeadingLevels(bodyNodes, hasTitle);
  const document = new Document({
    creator: 'OpenDraft',
    title: docTitle,
    ...(Object.keys(footnotesMap).length > 0 ? { footnotes: footnotesMap } : {}),
    ...(Object.keys(endnotesMap).length > 0 ? { endnotes: endnotesMap } : {}),
    styles: {
      default: {
        document: {
          // The script's language, so Word checks its spelling and screen readers speak it in that voice.
          run: { font: docFont, size: FONT_SIZE_HALFPT, ...(language ? { language: docxRunLanguage(language) } : {}) },
          paragraph: {
            spacing: { line: LINE_HEIGHT_PT * TWIPS_PER_POINT, lineRule: LineRuleType.EXACT },
          },
        },
        // The title page's title, at the top of the outline.
        ...(headingLevels.title ? { title: { paragraph: { outlineLevel: headingLevels.title - 1 } } } : {}),
      },
      // Named styles carry the element type through the file. The per-paragraph
      // indent/spacing/run properties are still written directly, so a reader
      // that ignores styles sees exactly what it saw before.
      // Acts and scenes also carry an outline level, so Word's Navigation pane
      // and screen readers move through the script by them as headings.
      paragraphStyles: [...Object.entries(STYLE_NAMES).map(([id, name]) => ({
        id,
        name,
        basedOn: 'Normal',
        next: 'Normal',
        quickFormat: true,
        ...(headingLevels.elements[id] ? { paragraph: { outlineLevel: headingLevels.elements[id] - 1 } } : {}),
      })), ...(bodyNodes.some(node => node.type === 'dualDialogue') ? [{ id: DOCX_DUAL_SEPARATOR_STYLE, name: 'Dual Dialogue Separator', basedOn: 'Normal', next: 'Normal' }] : [])],
    },
    sections,
  });

  const blob = await Packer.toBlob(document);
  return new Uint8Array(await blob.arrayBuffer());
}

export async function downloadDocx(
  doc: JSONContent,
  title: string,
  layout: PageLayout,
  options?: DocxExportOptions,
): Promise<void> {
  await exportDocx(doc, title, layout, options);
}
