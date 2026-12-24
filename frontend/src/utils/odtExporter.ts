/**
 * OpenDocument Text (.odt) export, for LibreOffice, OpenOffice, Google Docs
 * and the other word processors that read the open standard.
 *
 * Each screenplay element is a named paragraph style ("Scene Heading",
 * "Dialogue"…) laid out as the Word export lays it out (FD_INDENTS and the
 * type styles in docxExporter), so a script can be restyled in the word
 * processor by changing one style. The title page has a page style of its
 * own with no header or footer, and the script's first page another, so a
 * header that starts on page 2 starts there.
 */
import JSZip from 'jszip';
import type { JSONContent } from '@tiptap/react';
import { jsonBlockRuns, jsonBlockText, type Run } from './nodeText';
import { FD_INDENTS, STYLE_NAMES, applyPrintStyle, headerFooterParts } from './docxExporter';
import { activeTemplate, printStyleResolver, type PrintStyleOf } from './printStyle';
import { runFont } from './docxScriptFonts';
import { scriptLanguage } from './pdfDocumentInfo';
import { writerLanguage } from './documentLanguage';
import { exportHeadingLevels } from './exportHeadings';
import { exportAlt, readAltText } from './altText';
import { hasRtl } from './bidi';
import { extractAvBodies, avParaStyle, type AvExportBody } from './avDocument';
import { readColumnConfig } from '../editor/extensions/AvBlock';
import { resolveHeaderFooter, printedPageNumber } from '../stores/editorStore';
import type { PageLayout, HeaderFooterContent } from '../stores/editorStore';
import { elementIdOf, getForceBreakIds, jsonStartsOwnPage, printingIdBefore, withLayoutBreaks } from './pageBreaks';
import { TEXT_MESSAGE_ID } from '../stores/formattingTypes';
import { templateColumns, type ElementColumns } from './speechBeside';
import { getSpaceBefore } from './elementSpacing';
import { getLineSpacing } from './lineSpacing';
import { sanitizeExportFilename } from './exportFilename';
import { findTitlePageRegion, titlePageNodeInfo } from './titlePageRegion';
import { titlePageAlignment } from './customTitlePage';
import { isNonPrintingType } from './nonPrinting';
import { DUAL_PADDING } from './dualDialogue';
import { withElementNumbers, elementNumberOf } from './elementNumbers';
import { avRowNodes, avFrameKey } from './avPdfTable';
import { resolveImageUrl, loadImageBytes } from './imageAsset';

export interface OdtExportOptions {
  documentTitle?: string;
  revisionColor?: string;
  /** The document's typeface; defaults to the screenplay Courier. */
  documentFont?: string;
  /** Script pages as OpenDraft paginated them, for `{pages}`. */
  scriptPageCount?: number;
  /** Whether the title page is written at all. Absent or true keeps it. */
  includeTitlePage?: boolean;
  elementNumbersVisible?: boolean;
  sceneNumbersVisible?: boolean;
}

const LINE_PT = 12;
const DEFAULT_FONT = 'Courier Prime';
const PX_PER_INCH = 96;
/** The most opening pages given a master page of their own while the header or footer waits to start. */
const MAX_LEAD_PAGES = 50;

const NAMESPACES = [
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"',
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"',
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"',
  'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"',
  'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"',
  'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"',
  'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"',
  'xmlns:xlink="http://www.w3.org/1999/xlink"',
  'xmlns:dc="http://purl.org/dc/elements/1.1/"',
  'xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0"',
  // LibreOffice's extension namespace, for a picture marked decorative.
  'xmlns:loext="urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0"',
].join(' ');

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';

export function escapeXml(text: string): string {
  return text
    // Characters XML 1.0 cannot carry at all.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    // A surrogate without its other half is not a character; written out it
    // is invalid UTF-8, and LibreOffice refuses the whole file. Pairs match
    // first and are kept; any half left over is dropped. (No lookbehind: the
    // iOS 15 web view can't parse one, and this module loads at startup.)
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (m) => (m.length === 2 ? m : ''))
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Text as ODF writes it: runs of spaces, tabs and line breaks are elements, not characters. */
export function odfText(text: string): string {
  return text.split('\n').map((line) => line.split('\t').map((part) =>
    escapeXml(part)
      .replace(/^ /, '<text:s/>')
      .replace(/ {2,}/g, (spaces) => ` <text:s text:c="${spaces.length - 1}"/>`),
  ).join('<text:tab/>')).join('<text:line-break/>');
}

const inches = (n: number) => `${+n.toFixed(4)}in`;
const points = (n: number) => `${+n.toFixed(2)}pt`;
/** A style name ODF can carry in an attribute, with its display name kept apart. */
const styleId = (name: string) => name.replace(/[^A-Za-z0-9]/g, (c) => `_${c.charCodeAt(0).toString(16)}_`);

type Align = 'start' | 'center' | 'end' | 'justify';
/** The element's alignment as the template prints it (utils/printStyle). */
const alignOf = (printStyle: PrintStyleOf, type: string): Align => {
  const { align } = printStyle(type);
  return align === 'center' ? 'center' : align === 'right' ? 'end' : align === 'justify' ? 'justify' : 'start';
};

/** Complex-script languages ODF files under `style:language-complex`, not `fo:language`. */
const COMPLEX_LANGUAGES = new Set(['hi', 'mr', 'bn', 'pa', 'gu', 'or', 'ta', 'te', 'kn', 'ml', 'ar', 'fa', 'ur']);

/**
 * The text properties that declare the script's language, when it is clear
 * (scriptLanguage). When it isn't, none: "zxx" would tell LibreOffice the text
 * has no language and turn spell-check off for the whole document.
 */
export function languageProps(language: string | null): string {
  if (!language) return '';
  return COMPLEX_LANGUAGES.has(language)
    ? `style:language-complex="${language}" style:country-complex="none"`
    : `fo:language="${language}" fo:country="none"`;
}

/** Automatic styles, made once per distinct set of properties. */
class StyleBook {
  private paragraphs = new Map<string, string>();
  private texts = new Map<string, string>();
  readonly xml: string[] = [];
  /** Every family a style names, each declared as a font face. */
  readonly faces = new Set<string>();

  readonly docFont: string;

  constructor(docFont: string) {
    this.docFont = docFont;
    this.faces.add(docFont);
  }

  /**
   * The font names for a run: its own family, or the document's, for Latin;
   * and for Devanagari, Arabic, CJK and the other scripts the Latin face can't
   * write, the face the Word export names for them (utils/docxScriptFonts).
   */
  fontProps(text: string, fontFamily?: string): string {
    const family = fontFamily || this.docFont;
    const font = runFont(text, family);
    const latin = typeof font === 'string' ? font : (font.ascii ?? family);
    const complex = typeof font === 'string' ? null : font.cs;
    const asian = typeof font === 'string' ? null : font.eastAsia;
    const props: string[] = [];
    if (latin !== this.docFont) props.push(`style:font-name="${this.face(latin)}"`);
    if (complex && complex !== this.docFont) props.push(`style:font-name-complex="${this.face(complex)}"`);
    if (asian && asian !== this.docFont) props.push(`style:font-name-asian="${this.face(asian)}"`);
    return props.join(' ');
  }

  private face(family: string): string {
    this.faces.add(family);
    return escapeXml(family);
  }

  /** The font-face declarations for every family used. */
  faceDecls(): string {
    return `<office:font-face-decls>${[...this.faces].map((f) => `<style:font-face style:name="${escapeXml(f)}" svg:font-family="'${escapeXml(f)}'"${f === this.docFont ? ' style:font-pitch="fixed"' : ''}/>`).join('')}</office:font-face-decls>`;
  }

  paragraph(parent: string, props: string, text = ''): string {
    const key = `${parent}|${props}|${text}`;
    let name = this.paragraphs.get(key);
    if (!name) {
      name = `P${this.paragraphs.size + 1}`;
      this.paragraphs.set(key, name);
      const master = /style:master-page-name="[^"]*"/.exec(props)?.[0] ?? '';
      const para = props.replace(master, '').replace(/\s+/g, ' ').trim();
      this.xml.push(`<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${parent}"${master ? ` ${master}` : ''}>`
        + (para ? `<style:paragraph-properties ${para}/>` : '')
        + (text ? `<style:text-properties ${text}/>` : '')
        + '</style:style>');
    }
    return name;
  }

  text(run: Pick<Run, 'text' | 'bold' | 'italic' | 'underline' | 'strike' | 'fontFamily'>): string | null {
    const props = [
      this.fontProps(run.text, run.fontFamily),
      run.bold && 'fo:font-weight="bold"',
      run.italic && 'fo:font-style="italic"',
      run.underline && 'style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"',
      run.strike && 'style:text-line-through-style="solid"',
    ].filter(Boolean).join(' ');
    if (!props) return null;
    let name = this.texts.get(props);
    if (!name) {
      name = `T${this.texts.size + 1}`;
      this.texts.set(props, name);
      this.xml.push(`<style:style style:name="${name}" style:family="text"><style:text-properties ${props}/></style:style>`);
    }
    return name;
  }
}

function runsXml(runs: Run[], styles: StyleBook): string {
  return runs.map((run) => {
    if (run.isBreak) return '<text:line-break/>';
    const text = odfText(run.text);
    const style = styles.text(run);
    return style ? `<text:span text:style-name="${style}">${text}</text:span>` : text;
  }).join('');
}

function elementRuns(node: JSONContent, printStyle: PrintStyleOf): Run[] {
  const type = node.type || 'general';
  const runs = applyPrintStyle(jsonBlockRuns(node), printStyle(type));
  const number = elementNumberOf(node);
  return number
    ? [{ text: `${number} `, bold: false, italic: false, underline: false, strike: false, isBreak: false }, ...runs]
    : runs;
}

/** The named style each element type is written with. */
function elementStyleXml(type: string, layout: PageLayout, printStyle: PrintStyleOf, columns: ElementColumns | null): string {
  const [left, right] = (type === TEXT_MESSAGE_ID ? columns?.[type] : undefined) ?? FD_INDENTS[type] ?? FD_INDENTS.general;
  return `<style:style style:name="${styleId(STYLE_NAMES[type])}" style:display-name="${escapeXml(STYLE_NAMES[type])}" `
    + 'style:family="paragraph" style:parent-style-name="Standard" style:class="text">'
    + `<style:paragraph-properties fo:margin-left="${inches(left - layout.leftMargin)}" `
    + `fo:margin-right="${inches(layout.pageWidth - layout.rightMargin - right)}" fo:text-align="${alignOf(printStyle, type)}"/>`
    + '</style:style>';
}

interface Picture { path: string; data: Uint8Array }

async function pictureXml(node: JSONContent, maxWidthPx: number, pictures: Picture[], defaultShare: number): Promise<string> {
  const attrs = (node.attrs || {}) as Record<string, unknown>;
  const url = resolveImageUrl(attrs);
  if (!url) return '';
  const image = await loadImageBytes(url).catch(() => null);
  if (!image) return '';
  const wanted = Number(attrs.width) || Math.min(image.width, Math.round(maxWidthPx * defaultShare));
  const w = Math.min(wanted, Math.round(maxWidthPx));
  const h = Math.round(w * (image.height / (image.width || 1)));
  const path = `Pictures/${pictures.length + 1}.png`;
  pictures.push({ path, data: image.data });
  // The picture's description is its text alternative (svg:desc); a decorative
  // one is marked so screen readers and accessibility checkers pass over it.
  const text = readAltText(attrs);
  const alt = exportAlt(text);
  return `<draw:frame draw:name="Image${pictures.length}" text:anchor-type="as-char" svg:width="${inches(w / PX_PER_INCH)}" svg:height="${inches(h / PX_PER_INCH)}"${text.decorative ? ' loext:decorative="true"' : ''}>`
    + `<draw:image xlink:href="${path}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>`
    + `${alt ? `<svg:desc>${escapeXml(alt)}</svg:desc>` : ''}</draw:frame>`;
}

const imageAlign = (node: JSONContent): Exclude<Align, 'justify'> => {
  const align = (node.attrs as { align?: string } | undefined)?.align;
  return align === 'left' ? 'start' : align === 'right' ? 'end' : 'center';
};

function headerFooterXml(content: HeaderFooterContent, tag: 'header' | 'footer', title: string, revision: string, total?: number): string {
  const part = (template: string) => headerFooterParts(template, title, revision, total).map((p) => (
    typeof p === 'string' ? odfText(p) : p.field === 'page' ? '<text:page-number text:select-page="current"/>' : '<text:page-count/>'
  )).join('');
  const line = [content.left, content.center, content.right].map((t) => part(t || '')).join('<text:tab/>');
  return `<style:${tag}><text:p text:style-name="HeaderFooter">${line}</text:p></style:${tag}>`;
}

/** The .odt file's bytes. */
export async function odtBytes(
  source: JSONContent,
  title: string,
  layout: PageLayout,
  options: OdtExportOptions = {},
): Promise<Uint8Array> {
  const doc = withElementNumbers(source, {
    visible: options.elementNumbersVisible !== false,
    ...(options.elementNumbersVisible === undefined ? { rules: {} } : {}),
    sceneNumbersVisible: options.sceneNumbersVisible === true,
    inlineAsText: true,
  });
  const font = options.documentFont || DEFAULT_FONT;
  const docTitle = options.documentTitle || title;
  const contentWidthIn = layout.pageWidth - layout.leftMargin - layout.rightMargin;
  const styles = new StyleBook(font);
  const printStyle = printStyleResolver(activeTemplate());
  const columns = templateColumns(activeTemplate());
  const pictures: Picture[] = [];

  const nodes = doc.content ?? [];
  const region = findTitlePageRegion(
    nodes.map((n) => titlePageNodeInfo(n.type || 'general', jsonBlockText(n), n.attrs)),
  );
  const keepTitle = region.isReal && options.includeTitlePage !== false;
  // Comments and other non-printing nodes inside the region are left out, as the Word export does.
  const titleNodes = keepTitle ? nodes.slice(0, region.length).filter((n) => !isNonPrintingType(n.type)) : [];
  // Without a real title page its nodes are script, all but blank title-page spacers.
  const bodyNodes = nodes
    .slice(region.isReal ? region.length : 0)
    .filter((n) => !isNonPrintingType(n.type) && !(n.type === 'titlePage' && !jsonBlockText(n).trim()));

  // The language the writer set, or the one the script's text makes clear
  // (as the PDF export declares it); otherwise none, rather than a wrong one.
  const chosenLanguage = writerLanguage(doc);
  const language = chosenLanguage ?? scriptLanguage(bodyNodes.map((n) => jsonBlockText(n)).join('\n'));

  const hf = resolveHeaderFooter(layout);
  const firstPrinted = hf.startingPageNumber;
  const total = typeof options.scriptPageCount === 'number' && options.scriptPageCount > 0
    ? printedPageNumber(options.scriptPageCount, hf.startingPageNumber)
    : undefined;

  const body: string[] = [];
  // Title, acts and scenes are headings (text:h), so LibreOffice's Navigator,
  // screen readers and a tagged PDF made from the file move through them.
  const hasTitle = titleNodes.some((n) => n.type === 'titlePage' && ((n.attrs?.field as string) || 'title') === 'title' && jsonBlockText(n).trim() !== '');
  const headingLevels = exportHeadingLevels(bodyNodes, hasTitle);
  /** A paragraph, or a heading at `level`. */
  const block = (style: string, inner: string, level?: number) => (level
    ? `<text:h text:style-name="${style}" text:outline-level="${level}">${inner}</text:h>`
    : `<text:p text:style-name="${style}">${inner}</text:p>`);

  // The title page: its nodes in document order, on a page style with no header or footer.
  for (const [i, node] of titleNodes.entries()) {
    const master = i === 0 ? 'style:master-page-name="Title_20_Page"' : '';
    if (node.type === 'screenplayImage') {
      const frame = await pictureXml(node, contentWidthIn * PX_PER_INCH, pictures, 0.5);
      body.push(`<text:p text:style-name="${styles.paragraph('Standard', `fo:text-align="${imageAlign(node)}" ${master}`)}">${frame}</text:p>`);
      continue;
    }
    // A stray node absorbed into the region is a blank line, never the title.
    const field = node.type === 'titlePage' ? ((node.attrs?.field as string) || 'title') : 'blank';
    const isTitle = field === 'title';
    const align = titlePageAlignment(field, node.attrs?.tpCustom ? node.attrs.tpAlign : undefined);
    const size = isTitle ? Number(node.attrs?.tpTitleFontSize) || LINE_PT : LINE_PT;
    const style = styles.paragraph('Standard',
      `fo:text-align="${align === 'left' ? 'start' : align === 'right' ? 'end' : 'center'}" fo:line-height="${points(size)}" ${master}`,
      isTitle ? `fo:font-weight="bold" fo:font-size="${points(size)}"` : '');
    const text = jsonBlockText(node);
    const shown = isTitle ? text.toUpperCase() : text;
    const face = styles.text({ text: shown, bold: false, italic: false, underline: false, strike: false });
    const level = isTitle && text.trim() ? headingLevels.title : undefined;
    body.push(block(style, face ? `<text:span text:style-name="${face}">${odfText(shown)}</text:span>` : odfText(shown), level));
  }

  /** Right-to-left text reads from the right edge, as it does on screen. */
  const rtlOf = (node: JSONContent) => (hasRtl(jsonBlockText(node)) ? 'style:writing-mode="rl-tb"' : '');
  const forceBreakIds = withLayoutBreaks(getForceBreakIds(), layout);
  const breaksAt = (index: number) => jsonStartsOwnPage(bodyNodes[index], forceBreakIds, printingIdBefore(bodyNodes, index));
  const spaceBefore = getSpaceBefore();
  const lineSpacing = getLineSpacing();
  const firstBody = `style:master-page-name="First_20_Script_20_Page" style:page-number="${firstPrinted}"`;

  /** The automatic style for one element: its spacing, and where its page starts. */
  const paragraphStyle = (node: JSONContent, index: number) => {
    const id = elementIdOf(node);
    const type = STYLE_NAMES[id] ? id : 'general';
    const before = index === 0 ? 0 : (spaceBefore[type] ?? 0) * LINE_PT;
    const lineHeight = LINE_PT * lineSpacing.multiplierOf(node as { type?: string; attrs?: Record<string, unknown> });
    const pageBreak = index > 0 && breaksAt(index) ? 'fo:break-before="page"' : '';
    return styles.paragraph(styleId(STYLE_NAMES[type]),
      `fo:margin-top="${points(before)}" fo:line-height="${points(lineHeight)}" ${pageBreak} ${rtlOf(node)} ${index === 0 ? firstBody : ''}`.replace(/\s+/g, ' ').trim());
  };

  const plainParagraph = (index: number, props = '') =>
    styles.paragraph('Standard', `${props} ${index === 0 ? firstBody : ''}`.trim());

  const tableXml = (name: string, widthsIn: number[], rows: string[][]) => {
    styles.xml.push(`<style:style style:name="${name}" style:family="table"><style:table-properties style:width="${inches(contentWidthIn)}" table:align="left"/></style:style>`);
    widthsIn.forEach((w, c) => styles.xml.push(
      `<style:style style:name="${name}.C${c}" style:family="table-column"><style:table-column-properties style:column-width="${inches(w)}"/></style:style>`,
    ));
    return `<table:table table:name="${name}" table:style-name="${name}">`
      + widthsIn.map((_, c) => `<table:table-column table:style-name="${name}.C${c}"/>`).join('')
      + rows.map((cells) => `<table:table-row>${cells.map((cell) => `<table:table-cell office:value-type="string">${cell || '<text:p/>'}</table:table-cell>`).join('')}</table:table-row>`).join('')
      + '</table:table>';
  };

  /**
   * An AV body as the Word export writes it: the cue, video, audio and
   * storyboard columns the block has turned on, at its widths, under a header
   * row repeated on every page, with each row kept whole.
   */
  const avTableXml = async (av: AvExportBody, block: JSONContent, name: string) => {
    const cfg = readColumnConfig(block.attrs);
    const repeat = (block.attrs as { repeatHeaders?: boolean } | undefined)?.repeatHeaders !== false;
    const keys: Array<'cue' | 'video' | 'audio' | 'image'> = [
      ...(av.columns.cue ? ['cue' as const] : []), 'video', 'audio', ...(av.columns.image ? ['image' as const] : []),
    ];
    const totalWidth = keys.reduce((sum, k) => sum + (cfg.widths[k] || 1), 0) || 1;
    const widthsIn = keys.map((k) => (contentWidthIn * (cfg.widths[k] || 1)) / totalWidth);
    const cellParas = (cell: JSONContent | null) => (cell?.content ?? []).map((child) => {
      const look = avParaStyle(child.type);
      const runs = jsonBlockRuns(child).map((r) => ({
        ...r,
        text: look.upper && !look.smallCaps ? r.text.toUpperCase() : r.text,
        bold: r.bold || look.bold,
        italic: r.italic || look.italic,
      }));
      const para = styles.paragraph('Standard', rtlOf(child), look.smallCaps ? 'fo:font-variant="small-caps"' : '');
      return `<text:p text:style-name="${para}">${runsXml(runs, styles)}</text:p>`;
    }).join('');
    const rowStyle = `${name}.R`;
    styles.xml.push(`<style:style style:name="${rowStyle}" style:family="table-row"><style:table-row-properties fo:keep-together="always"/></style:style>`);
    styles.xml.push(`<style:style style:name="${name}.H" style:family="table-cell"><style:table-cell-properties fo:border-bottom="0.5pt solid #999999" fo:padding="0.03in"/></style:style>`);
    styles.xml.push(`<style:style style:name="${name}.D" style:family="table-cell"><style:table-cell-properties fo:padding="0.03in"/></style:style>`);
    const headerLabel = { cue: av.headers.cue, video: av.headers.video, audio: av.headers.audio, image: av.headers.image };
    const header = `<table:table-row table:style-name="${rowStyle}">${keys.map((k) => `<table:table-cell table:style-name="${name}.H" office:value-type="string"><text:p text:style-name="${plainParagraph(1)}">${runsXml([{ text: headerLabel[k], bold: true, italic: false, underline: false, strike: false, isBreak: false }], styles)}</text:p></table:table-cell>`).join('')}</table:table-row>`;
    const rows = avRowNodes(block);
    const bodyRows: string[] = [];
    for (const [index, row] of av.rows.entries()) {
      const nodesOf = rows[index] ?? { video: null, audio: null, image: null };
      const cells: string[] = [];
      for (const [c, k] of keys.entries()) {
        let xml = '';
        if (k === 'cue') {
          xml = [row.shot, row.start, row.duration ? `(${row.duration})` : ''].filter(Boolean).map((text, li) =>
            `<text:p text:style-name="${plainParagraph(1)}">${runsXml([{ text, bold: li === 0, italic: false, underline: false, strike: false, isBreak: false }], styles)}</text:p>`).join('');
        } else if (k === 'image') {
          const frame = nodesOf.image && avFrameKey(nodesOf.image.attrs as { src?: string | null; assetId?: string | null; scratchId?: string | null })
            ? await pictureXml({ ...nodesOf.image, attrs: { ...nodesOf.image.attrs, width: Math.round(widthsIn[c] * PX_PER_INCH) - 8 } }, widthsIn[c] * PX_PER_INCH - 8, pictures, 1)
            : '';
          xml = frame ? `<text:p text:style-name="${plainParagraph(1)}">${frame}</text:p>` : '';
        } else {
          xml = cellParas(k === 'video' ? nodesOf.video : nodesOf.audio);
        }
        cells.push(`<table:table-cell table:style-name="${name}.D" office:value-type="string">${xml || '<text:p/>'}</table:table-cell>`);
      }
      bodyRows.push(`<table:table-row table:style-name="${rowStyle}">${cells.join('')}</table:table-row>`);
    }
    styles.xml.push(`<style:style style:name="${name}" style:family="table"><style:table-properties style:width="${inches(contentWidthIn)}" table:align="left"/></style:style>`);
    widthsIn.forEach((w, c) => styles.xml.push(
      `<style:style style:name="${name}.C${c}" style:family="table-column"><style:table-column-properties style:column-width="${inches(w)}"/></style:style>`,
    ));
    return `<table:table table:name="${name}" table:style-name="${name}">`
      + widthsIn.map((_, c) => `<table:table-column table:style-name="${name}.C${c}"/>`).join('')
      + (repeat ? `<table:table-header-rows>${header}</table:table-header-rows>` : header)
      + bodyRows.join('')
      + '</table:table>';
  };

  let tables = 0;
  for (let i = 0; i < bodyNodes.length; i++) {
    const node = bodyNodes[i];
    if (node.type === 'dualDialogue') {
      // Side by side in a borderless table, each column padded as the page pads it.
      const half = contentWidthIn / 2;
      const scale = Math.min(1, half / 3);
      const lead = i === 0 || breaksAt(i)
        ? `<text:p text:style-name="${plainParagraph(i, i > 0 ? 'fo:break-before="page"' : '')}"/>` : '';
      const cells = [0, 1].map((col) => (node.content?.[col]?.content ?? []).map((child, idx) => {
        const type = child.type || 'dialogue';
        const [l, r] = DUAL_PADDING[type] ?? [0.3, 0.1];
        const style = styles.paragraph(styleId(STYLE_NAMES[type] ?? 'General'),
          `fo:margin-left="${inches(l * scale)}" fo:margin-right="${inches(r * scale)}" fo:margin-top="${points(idx === 0 && type === 'character' ? LINE_PT : 0)}" fo:line-height="${points(LINE_PT)}" fo:text-align="start" ${rtlOf(child)}`.trim());
        return `<text:p text:style-name="${style}">${runsXml(elementRuns(child, printStyle), styles)}</text:p>`;
      }).join(''));
      body.push(lead + tableXml(`Dual${++tables}`, [half, half], [cells]));
      continue;
    }
    if (node.type === 'avBlock') {
      const av = extractAvBodies({ type: 'doc', content: [node] })[0];
      if (!av) continue;
      const lead = i === 0 || breaksAt(i)
        ? `<text:p text:style-name="${plainParagraph(i, i > 0 ? 'fo:break-before="page"' : '')}"/>` : '';
      body.push(lead + await avTableXml(av, node, `AV${++tables}`));
      if (av.totalFormatted) {
        body.push(`<text:p text:style-name="${plainParagraph(1)}">${runsXml([{ text: `Total runtime: ${av.totalFormatted}`, bold: true, italic: false, underline: false, strike: false, isBreak: false }], styles)}</text:p>`);
      }
      continue;
    }
    if (node.type === 'screenplayImage') {
      const frame = await pictureXml(node, contentWidthIn * PX_PER_INCH, pictures, 0.9);
      body.push(`<text:p text:style-name="${plainParagraph(i, `fo:text-align="${imageAlign(node)}"`)}">${frame}</text:p>`);
      continue;
    }
    body.push(block(paragraphStyle(node, i), runsXml(elementRuns(node, printStyle), styles), headingLevels.elements[node.type ?? '']));
  }
  if (!bodyNodes.length) body.push(`<text:p text:style-name="${plainParagraph(0)}"/>`);

  const content = `${XML_HEAD}<office:document-content ${NAMESPACES} office:version="1.3">`
    + styles.faceDecls()
    + `<office:automatic-styles>${styles.xml.join('')}</office:automatic-styles>`
    + `<office:body><office:text>${body.join('')}</office:text></office:body></office:document-content>`;

  const showHeader = !!(hf.headerContent.left || hf.headerContent.center || hf.headerContent.right);
  const showFooter = !!(hf.footerContent.left || hf.footerContent.center || hf.footerContent.right);
  const revision = options.revisionColor || '';
  const header = showHeader ? headerFooterXml(hf.headerContent, 'header', docTitle, revision, total) : '';
  const footer = showFooter ? headerFooterXml(hf.footerContent, 'footer', docTitle, revision, total) : '';
  // A Devanagari or Arabic title in the header needs the same complex-script face as the body.
  const hfText = [...(showHeader ? [hf.headerContent] : []), ...(showFooter ? [hf.footerContent] : [])]
    .flatMap((c) => [c.left, c.center, c.right])
    .flatMap((t) => headerFooterParts(t || '', docTitle, revision, total).filter((part): part is string => typeof part === 'string'))
    .join(' ');
  const hfFont = styles.fontProps(hfText);

  // The header sits headerMargin from the top edge, and the text starts topMargin down.
  const band = (on: boolean, margin: number, edge: number, tag: 'header' | 'footer') => on
    ? `<style:${tag}-style><style:header-footer-properties fo:min-height="${points(LINE_PT)}" `
      + `${tag === 'header' ? 'fo:margin-bottom' : 'fo:margin-top'}="${points(Math.max(0, edge - margin - LINE_PT))}"/></style:${tag}-style>`
    : '';
  const pageLayout = (name: string, withHeader: boolean, withFooter: boolean) => `<style:page-layout style:name="${name}">`
    + `<style:page-layout-properties fo:page-width="${inches(layout.pageWidth)}" fo:page-height="${inches(layout.pageHeight)}" `
    + `fo:margin-left="${inches(layout.leftMargin)}" fo:margin-right="${inches(layout.rightMargin)}" `
    + `fo:margin-top="${points(withHeader ? layout.headerMargin : layout.topMargin)}" `
    + `fo:margin-bottom="${points(withFooter ? layout.footerMargin : layout.bottomMargin)}" style:print-orientation="portrait"/>`
    + band(withHeader, layout.headerMargin, layout.topMargin, 'header')
    + band(withFooter, layout.footerMargin, layout.bottomMargin, 'footer')
    + '</style:page-layout>';

  // The script's opening pages, each its own master page, until the header
  // and footer have both started: a header that starts on page 4 is absent
  // from the first pages however many there are (up to a sane limit).
  const lead = Math.min(MAX_LEAD_PAGES, Math.max(
    showHeader ? hf.headerStartPage - firstPrinted : 0,
    showFooter ? hf.footerStartPage - firstPrinted : 0,
    1,
  ));
  const leadPages = Array.from({ length: lead }, (_, n) => {
    const printed = firstPrinted + n;
    return { header: showHeader && hf.headerStartPage <= printed, footer: showFooter && hf.footerStartPage <= printed };
  });
  const leadName = (n: number) => (n === 0 ? 'First_20_Script_20_Page' : `Script_20_Page_20_${n + 1}`);
  const stylesXml = `${XML_HEAD}<office:document-styles ${NAMESPACES} office:version="1.3">`
    + styles.faceDecls()
    + '<office:styles>'
    + `<style:default-style style:family="paragraph"><style:paragraph-properties fo:line-height="${points(LINE_PT)}" fo:margin-top="0pt" fo:margin-bottom="0pt"/>`
    + `<style:text-properties style:font-name="${escapeXml(font)}" fo:font-size="12pt" ${languageProps(language)}/></style:default-style>`
    + '<style:style style:name="Standard" style:family="paragraph" style:class="text"/>'
    + Object.keys(STYLE_NAMES).map((type) => elementStyleXml(type, layout, printStyle, columns)).join('')
    + `<style:style style:name="HeaderFooter" style:display-name="Header and Footer" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties><style:tab-stops>`
    + `<style:tab-stop style:position="${inches(contentWidthIn / 2)}" style:type="center"/><style:tab-stop style:position="${inches(contentWidthIn)}" style:type="right"/>`
    + '</style:tab-stops></style:paragraph-properties>'
    + (hfFont ? `<style:text-properties ${hfFont}/>` : '')
    + '</style:style>'
    + '</office:styles>'
    + '<office:automatic-styles>'
    + pageLayout('pmTitle', false, false)
    + leadPages.map((p, n) => pageLayout(`pmLead${n}`, p.header, p.footer)).join('')
    + pageLayout('pmScript', showHeader, showFooter)
    + '</office:automatic-styles>'
    + '<office:master-styles>'
    + `<style:master-page style:name="Standard" style:page-layout-name="pmScript">${header}${footer}</style:master-page>`
    + leadPages.map((p, n) => `<style:master-page style:name="${leadName(n)}" style:display-name="${n === 0 ? 'First Script Page' : `Script Page ${n + 1}`}" `
      + `style:page-layout-name="pmLead${n}" style:next-style-name="${n + 1 < lead ? leadName(n + 1) : 'Standard'}">${p.header ? header : ''}${p.footer ? footer : ''}</style:master-page>`).join('')
    + '<style:master-page style:name="Title_20_Page" style:display-name="Title Page" style:page-layout-name="pmTitle" style:next-style-name="Standard"/>'
    + '</office:master-styles></office:document-styles>';

  const meta = `${XML_HEAD}<office:document-meta ${NAMESPACES} office:version="1.3"><office:meta>`
    + `<meta:generator>OpenDraft</meta:generator><dc:title>${escapeXml(docTitle)}</dc:title>`
    // Declared in the file's properties only when the writer set it.
    + (chosenLanguage ? `<dc:language>${escapeXml(chosenLanguage)}</dc:language>` : '')
    + '</office:meta></office:document-meta>';

  const manifest = `${XML_HEAD}<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">`
    + '<manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.text"/>'
    + ['content.xml', 'styles.xml', 'meta.xml'].map((f) => `<manifest:file-entry manifest:full-path="${f}" manifest:media-type="text/xml"/>`).join('')
    + pictures.map((p) => `<manifest:file-entry manifest:full-path="${p.path}" manifest:media-type="image/png"/>`).join('')
    + '</manifest:manifest>';

  const zip = new JSZip();
  // First and uncompressed, so the file can be recognised by its opening bytes.
  zip.file('mimetype', 'application/vnd.oasis.opendocument.text', { compression: 'STORE' });
  zip.file('META-INF/manifest.xml', manifest);
  zip.file('content.xml', content);
  zip.file('styles.xml', stylesXml);
  zip.file('meta.xml', meta);
  for (const p of pictures) zip.file(p.path, p.data);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/vnd.oasis.opendocument.text' });
}

export async function exportOdt(doc: JSONContent, title: string, layout: PageLayout, options?: OdtExportOptions): Promise<void> {
  const { saveFile } = await import('./fileOps');
  const bytes = await odtBytes(doc, title, layout, options);
  await saveFile(bytes, `${sanitizeExportFilename(title)}.odt`, [{ name: 'OpenDocument Text', extensions: ['odt'] }]);
}
