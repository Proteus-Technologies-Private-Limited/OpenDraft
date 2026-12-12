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
import {
  FD_INDENTS, STYLE_NAMES, CENTERED_TYPES, RIGHT_ALIGNED_TYPES, applyTypeStyles, headerFooterParts,
} from './docxExporter';
import { resolveHeaderFooter, printedPageNumber } from '../stores/editorStore';
import type { PageLayout, HeaderFooterContent } from '../stores/editorStore';
import { getForceBreakIds, jsonStartsOwnPage } from './pageBreaks';
import { getSpaceBefore } from './elementSpacing';
import { getLineSpacing } from './lineSpacing';
import { sanitizeExportFilename } from './exportFilename';
import { findTitlePageRegion, titlePageNodeInfo } from './titlePageRegion';
import { titlePageAlignment } from './customTitlePage';
import { isNonPrintingType } from './nonPrinting';
import { DUAL_PADDING } from './dualDialogue';
import { withElementNumbers, elementNumberOf } from './elementNumbers';
import { avRowNodes } from './avPdfTable';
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
].join(' ');

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';

export function escapeXml(text: string): string {
  return text
    // Characters XML 1.0 cannot carry at all.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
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

type Align = 'start' | 'center' | 'end';
const alignOf = (type: string): Align => (CENTERED_TYPES.has(type) ? 'center' : RIGHT_ALIGNED_TYPES.has(type) ? 'end' : 'start');

/** Automatic styles, made once per distinct set of properties. */
class StyleBook {
  private paragraphs = new Map<string, string>();
  private texts = new Map<string, string>();
  readonly xml: string[] = [];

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

  text(run: Pick<Run, 'bold' | 'italic' | 'underline' | 'strike'>): string | null {
    const props = [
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

function elementRuns(node: JSONContent): Run[] {
  const type = node.type || 'general';
  const runs = applyTypeStyles(jsonBlockRuns(node), type);
  const number = elementNumberOf(node);
  return number
    ? [{ text: `${number} `, bold: false, italic: false, underline: false, strike: false, isBreak: false }, ...runs]
    : runs;
}

/** The named style each element type is written with. */
function elementStyleXml(type: string, layout: PageLayout): string {
  const [left, right] = FD_INDENTS[type] ?? FD_INDENTS.general;
  return `<style:style style:name="${styleId(STYLE_NAMES[type])}" style:display-name="${escapeXml(STYLE_NAMES[type])}" `
    + 'style:family="paragraph" style:parent-style-name="Standard" style:class="text">'
    + `<style:paragraph-properties fo:margin-left="${inches(left - layout.leftMargin)}" `
    + `fo:margin-right="${inches(layout.pageWidth - layout.rightMargin - right)}" fo:text-align="${alignOf(type)}"/>`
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
  return `<draw:frame draw:name="Image${pictures.length}" text:anchor-type="as-char" svg:width="${inches(w / PX_PER_INCH)}" svg:height="${inches(h / PX_PER_INCH)}">`
    + `<draw:image xlink:href="${path}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>`;
}

const imageAlign = (node: JSONContent): Align => {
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
  const styles = new StyleBook();
  const pictures: Picture[] = [];

  const nodes = doc.content ?? [];
  const region = findTitlePageRegion(
    nodes.map((n) => titlePageNodeInfo(n.type || 'general', jsonBlockText(n), n.attrs)),
  );
  const keepTitle = region.isReal && options.includeTitlePage !== false;
  const titleNodes = keepTitle ? nodes.slice(0, region.length) : [];
  // Without a real title page its nodes are script, all but blank title-page spacers.
  const bodyNodes = nodes
    .slice(region.isReal ? region.length : 0)
    .filter((n) => !isNonPrintingType(n.type) && !(n.type === 'titlePage' && !jsonBlockText(n).trim()));

  const hf = resolveHeaderFooter(layout);
  const firstPrinted = hf.startingPageNumber;
  const total = typeof options.scriptPageCount === 'number' && options.scriptPageCount > 0
    ? printedPageNumber(options.scriptPageCount, hf.startingPageNumber)
    : undefined;

  const body: string[] = [];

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
    body.push(`<text:p text:style-name="${style}">${odfText(isTitle ? text.toUpperCase() : text)}</text:p>`);
  }

  const forceBreakIds = getForceBreakIds();
  const spaceBefore = getSpaceBefore();
  const lineSpacing = getLineSpacing();
  const firstBody = `style:master-page-name="First_20_Script_20_Page" style:page-number="${firstPrinted}"`;

  /** The automatic style for one element: its spacing, and where its page starts. */
  const paragraphStyle = (node: JSONContent, index: number) => {
    const type = STYLE_NAMES[node.type || 'general'] ? node.type || 'general' : 'general';
    const before = index === 0 ? 0 : (spaceBefore[type] ?? 0) * LINE_PT;
    const lineHeight = LINE_PT * lineSpacing.multiplierOf(node as { type?: string; attrs?: Record<string, unknown> });
    const pageBreak = index > 0 && jsonStartsOwnPage(node, forceBreakIds) ? 'fo:break-before="page"' : '';
    return styles.paragraph(styleId(STYLE_NAMES[type]),
      `fo:margin-top="${points(before)}" fo:line-height="${points(lineHeight)}" ${pageBreak} ${index === 0 ? firstBody : ''}`.trim());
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

  let tables = 0;
  for (let i = 0; i < bodyNodes.length; i++) {
    const node = bodyNodes[i];
    if (node.type === 'dualDialogue') {
      // Side by side in a borderless table, each column padded as the page pads it.
      const half = contentWidthIn / 2;
      const scale = Math.min(1, half / 3);
      const lead = i === 0 || jsonStartsOwnPage(node, forceBreakIds)
        ? `<text:p text:style-name="${plainParagraph(i, i > 0 ? 'fo:break-before="page"' : '')}"/>` : '';
      const cells = [0, 1].map((col) => (node.content?.[col]?.content ?? []).map((child, idx) => {
        const type = child.type || 'dialogue';
        const [l, r] = DUAL_PADDING[type] ?? [0.3, 0.1];
        const style = styles.paragraph(styleId(STYLE_NAMES[type] ?? 'General'),
          `fo:margin-left="${inches(l * scale)}" fo:margin-right="${inches(r * scale)}" fo:margin-top="${points(idx === 0 && type === 'character' ? LINE_PT : 0)}" fo:line-height="${points(LINE_PT)}" fo:text-align="start"`);
        return `<text:p text:style-name="${style}">${runsXml(elementRuns(child), styles)}</text:p>`;
      }).join(''));
      body.push(lead + tableXml(`Dual${++tables}`, [half, half], [cells]));
      continue;
    }
    if (node.type === 'avBlock') {
      const rows = avRowNodes(node).map((row) => [row.video, row.audio].map((cell) => (cell?.content ?? []).map((child) =>
        `<text:p text:style-name="${plainParagraph(1)}">${runsXml(applyTypeStyles(jsonBlockRuns(child), child.type || 'general'), styles)}</text:p>`,
      ).join('')));
      const lead = i === 0 ? `<text:p text:style-name="${plainParagraph(0)}"/>` : '';
      body.push(lead + tableXml(`AV${++tables}`, [contentWidthIn / 2, contentWidthIn / 2], rows));
      continue;
    }
    if (node.type === 'screenplayImage') {
      const frame = await pictureXml(node, contentWidthIn * PX_PER_INCH, pictures, 0.9);
      body.push(`<text:p text:style-name="${plainParagraph(i, `fo:text-align="${imageAlign(node)}"`)}">${frame}</text:p>`);
      continue;
    }
    body.push(`<text:p text:style-name="${paragraphStyle(node, i)}">${runsXml(elementRuns(node), styles)}</text:p>`);
  }
  if (!bodyNodes.length) body.push(`<text:p text:style-name="${plainParagraph(0)}"/>`);

  const content = `${XML_HEAD}<office:document-content ${NAMESPACES} office:version="1.3">`
    + `<office:font-face-decls><style:font-face style:name="${escapeXml(font)}" svg:font-family="'${escapeXml(font)}'" style:font-pitch="fixed"/></office:font-face-decls>`
    + `<office:automatic-styles>${styles.xml.join('')}</office:automatic-styles>`
    + `<office:body><office:text>${body.join('')}</office:text></office:body></office:document-content>`;

  const showHeader = !!(hf.headerContent.left || hf.headerContent.center || hf.headerContent.right);
  const showFooter = !!(hf.footerContent.left || hf.footerContent.center || hf.footerContent.right);
  const revision = options.revisionColor || '';
  const header = showHeader ? headerFooterXml(hf.headerContent, 'header', docTitle, revision, total) : '';
  const footer = showFooter ? headerFooterXml(hf.footerContent, 'footer', docTitle, revision, total) : '';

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

  const headerOnFirst = showHeader && hf.headerStartPage <= firstPrinted;
  const footerOnFirst = showFooter && hf.footerStartPage <= firstPrinted;
  const stylesXml = `${XML_HEAD}<office:document-styles ${NAMESPACES} office:version="1.3">`
    + `<office:font-face-decls><style:font-face style:name="${escapeXml(font)}" svg:font-family="'${escapeXml(font)}'" style:font-pitch="fixed"/></office:font-face-decls>`
    + '<office:styles>'
    + `<style:default-style style:family="paragraph"><style:paragraph-properties fo:line-height="${points(LINE_PT)}" fo:margin-top="0pt" fo:margin-bottom="0pt"/>`
    + `<style:text-properties style:font-name="${escapeXml(font)}" fo:font-size="12pt" fo:language="en" fo:country="US"/></style:default-style>`
    + '<style:style style:name="Standard" style:family="paragraph" style:class="text"/>'
    + Object.keys(STYLE_NAMES).map((type) => elementStyleXml(type, layout)).join('')
    + `<style:style style:name="HeaderFooter" style:display-name="Header and Footer" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties><style:tab-stops>`
    + `<style:tab-stop style:position="${inches(contentWidthIn / 2)}" style:type="center"/><style:tab-stop style:position="${inches(contentWidthIn)}" style:type="right"/>`
    + '</style:tab-stops></style:paragraph-properties></style:style>'
    + '</office:styles>'
    + '<office:automatic-styles>'
    + pageLayout('pmTitle', false, false)
    + pageLayout('pmFirst', headerOnFirst, footerOnFirst)
    + pageLayout('pmScript', showHeader, showFooter)
    + '</office:automatic-styles>'
    + '<office:master-styles>'
    + `<style:master-page style:name="Standard" style:page-layout-name="pmScript">${header}${footer}</style:master-page>`
    + `<style:master-page style:name="First_20_Script_20_Page" style:display-name="First Script Page" style:page-layout-name="pmFirst" style:next-style-name="Standard">${headerOnFirst ? header : ''}${footerOnFirst ? footer : ''}</style:master-page>`
    + '<style:master-page style:name="Title_20_Page" style:display-name="Title Page" style:page-layout-name="pmTitle" style:next-style-name="Standard"/>'
    + '</office:master-styles></office:document-styles>';

  const meta = `${XML_HEAD}<office:document-meta ${NAMESPACES} office:version="1.3"><office:meta>`
    + `<meta:generator>OpenDraft</meta:generator><dc:title>${escapeXml(docTitle)}</dc:title>`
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
