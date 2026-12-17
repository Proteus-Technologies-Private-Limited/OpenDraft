/**
 * EPUB 3 export for prose documents (treatments, outlines, manuscripts).
 *
 * Each Heading 1 starts a chapter; anything before the first one becomes an
 * opening section named after the book. A toc.ncx sits beside the EPUB 3
 * navigation document so older readers still show the chapter list.
 */
import JSZip from 'jszip';
import type { JSONContent } from '@tiptap/core';
import { uuid } from './uuid';
import { cleanLanguageTag } from '../editor/extensions/Language';

export interface EpubOptions {
  /** Also names an opening section that comes before the first chapter. */
  title: string;
  language: string;
  /** Heading of the table of contents. */
  contentsLabel: string;
  /** Fixed for tests; a fresh one otherwise. */
  identifier?: string;
  modified?: Date;
  /** A sentence for readers on how accessible the book is, in the reader's language. */
  accessibilitySummary?: string;
}

/** What makes an e-book accessible, for `epubAccessibilityMetadata`. */
export interface EpubAccessibility {
  /** Pictures in the book, each with alt text or marked decorative. */
  images?: boolean;
  /** A page list matched to a printed edition. */
  pageList?: boolean;
  /** Recorded narration synchronised with the text (Media Overlays). */
  narration?: boolean;
  summary?: string;
}

/**
 * The package metadata EPUB Accessibility 1.1 asks for, and the European
 * Accessibility Act's e-book rules rely on: how the book is read, what helps,
 * that nothing in it is a hazard, a summary for people choosing a book, and
 * the claim that it meets WCAG 2.2 AA, made by the app that wrote it.
 *
 * Every EPUB the app writes holds plain text in headings and paragraphs, in
 * reading order, with a table of contents, and pictures only with alt text;
 * an exporter that adds more says so through `features`.
 */
export function epubAccessibilityMetadata(features: EpubAccessibility = {}): string {
  const meta = (property: string, value: string) => `<meta property="${property}">${esc(value)}</meta>`;
  const modes = ['textual', ...(features.images ? ['visual'] : []), ...(features.narration ? ['auditory'] : [])];
  const helps = [
    'structuralNavigation', 'tableOfContents', 'readingOrder', 'displayTransformability',
    ...(features.images ? ['alternativeText'] : []),
    ...(features.pageList ? ['pageNavigation', 'printPageNumbers'] : []),
    ...(features.narration ? ['synchronizedAudioText'] : []),
  ];
  return [
    ...modes.map((m) => meta('schema:accessMode', m)),
    meta('schema:accessModeSufficient', 'textual'),
    ...(features.narration ? [meta('schema:accessModeSufficient', 'auditory')] : []),
    ...helps.map((f) => meta('schema:accessibilityFeature', f)),
    meta('schema:accessibilityHazard', 'none'),
    ...(features.summary ? [meta('schema:accessibilitySummary', features.summary)] : []),
    meta('dcterms:conformsTo', 'EPUB Accessibility 1.1 - WCAG 2.2 Level AA'),
    meta('a11y:certifiedBy', 'OpenDraft'),
  ].join('\n    ');
}

interface Chapter { title: string; blocks: JSONContent[] }

// XML 1.0 forbids these control characters anywhere, escaped or not.
// eslint-disable-next-line no-control-regex
const XML_ILLEGAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;
const esc = (s: string) => s.replace(XML_ILLEGAL, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const MARK_TAGS: Record<string, string> = { bold: 'strong', italic: 'em', underline: 'u' };

function inline(nodes: JSONContent[] = []): string {
  return nodes.map((n) => {
    if (n.type === 'hardBreak') return '<br/>';
    if (n.type !== 'text') return inline(n.content);
    let html = esc(n.text ?? '');
    for (const mark of n.marks ?? []) {
      const tag = MARK_TAGS[mark.type];
      if (tag) html = `<${tag}>${html}</${tag}>`;
      // A passage in another language (Format › Language of Text).
      const lang = mark.type === 'textStyle' ? cleanLanguageTag(mark.attrs?.lang) : null;
      if (lang) html = `<span xml:lang="${esc(lang)}" lang="${esc(lang)}">${html}</span>`;
    }
    return html;
  }).join('');
}

const textOf = (node: JSONContent): string =>
  node.type === 'text' ? node.text ?? ''
    : node.type === 'hardBreak' ? ' '
      : (node.content ?? []).map(textOf).join('');

function block(node: JSONContent): string {
  const inner = () => (node.content ?? []).map(block).join('');
  switch (node.type) {
    case 'heading': {
      const level = Math.min(Math.max(Number(node.attrs?.level) || 1, 1), 3);
      return `<h${level}>${inline(node.content)}</h${level}>`;
    }
    case 'bulletList': return `<ul>${inner()}</ul>`;
    case 'orderedList': return `<ol>${inner()}</ol>`;
    case 'listItem': return `<li>${inner()}</li>`;
    case 'blockquote': return `<blockquote>${inner()}</blockquote>`;
    case 'paragraph': return node.content?.length ? `<p>${inline(node.content)}</p>` : '<p><br/></p>';
    default: return node.content ? inner() : '';
  }
}

/** The document split into chapters at each Heading 1. */
export function epubChapters(doc: JSONContent, bookTitle: string): Chapter[] {
  const chapters: Chapter[] = [];
  for (const node of doc.content ?? []) {
    if (node.type === 'heading' && Number(node.attrs?.level ?? 1) === 1) {
      chapters.push({ title: textOf(node).trim() || bookTitle, blocks: [node] });
    } else if (chapters.length) {
      chapters[chapters.length - 1].blocks.push(node);
    } else if (textOf(node).trim()) {
      chapters.push({ title: bookTitle, blocks: [node] });
    }
  }
  return chapters.length ? chapters : [{ title: bookTitle, blocks: [] }];
}

const xhtml = (title: string, lang: string, body: string, extraNs = '') =>
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml"${extraNs} xml:lang="${esc(lang)}" lang="${esc(lang)}">
<head><meta charset="UTF-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>${body}</body>
</html>
`;

const STYLE = `body { font-family: serif; line-height: 1.5; margin: 0 5%; }
h1 { text-align: center; margin: 2em 0 1em; page-break-before: always; }
h2, h3 { margin: 1.5em 0 0.5em; }
p { margin: 0; text-indent: 1.5em; }
h1 + p, h2 + p, h3 + p, blockquote p, li p { text-indent: 0; }
blockquote { margin: 1em 2em; font-style: italic; }
`;

/** The document as an EPUB file. */
export async function proseToEpub(doc: JSONContent, options: EpubOptions): Promise<Uint8Array> {
  const title = options.title.trim() || 'Untitled' /* i18n-ignore: e-book metadata, never shown in the app */;
  const lang = options.language || 'en';
  const id = options.identifier ?? `urn:uuid:${uuid()}`;
  const modified = (options.modified ?? new Date()).toISOString().replace(/\.\d+Z$/, 'Z');
  const chapters = epubChapters(doc, title);
  const file = (i: number) => `chapter-${i + 1}.xhtml`;

  const zip = new JSZip();
  // The mimetype entry must come first and be stored uncompressed.
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`);
  zip.file('OEBPS/style.css', STYLE);
  chapters.forEach((ch, i) => {
    zip.file(`OEBPS/${file(i)}`, xhtml(ch.title, lang, ch.blocks.map(block).join('\n')));
  });

  const navItems = chapters.map((ch, i) => `<li><a href="${file(i)}">${esc(ch.title)}</a></li>`).join('');
  zip.file('OEBPS/nav.xhtml', xhtml(options.contentsLabel, lang,
    `<nav epub:type="toc" id="toc"><h1>${esc(options.contentsLabel)}</h1><ol>${navItems}</ol></nav>`,
    ' xmlns:epub="http://www.idpf.org/2007/ops"'));

  const navPoints = chapters.map((ch, i) =>
    `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(ch.title)}</text></navLabel><content src="${file(i)}"/></navPoint>`).join('\n    ');
  zip.file('OEBPS/toc.ncx', `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="${esc(id)}"/></head>
  <docTitle><text>${esc(title)}</text></docTitle>
  <navMap>
    ${navPoints}
  </navMap>
</ncx>
`);

  const manifest = chapters.map((_, i) => `<item id="c${i + 1}" href="${file(i)}" media-type="application/xhtml+xml"/>`).join('\n    ');
  const spine = chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('');
  zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${esc(lang)}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${esc(id)}</dc:identifier>
    <dc:title>${esc(title)}</dc:title>
    <dc:language>${esc(lang)}</dc:language>
    <meta property="dcterms:modified">${modified}</meta>
    ${epubAccessibilityMetadata({ summary: options.accessibilitySummary })}
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
    ${manifest}
  </manifest>
  <spine toc="ncx">${spine}</spine>
</package>
`);

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/epub+zip' });
}
