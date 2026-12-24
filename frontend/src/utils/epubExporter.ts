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
 * that nothing in it is a hazard, and a summary for people choosing a book.
 *
 * Every EPUB the app writes holds text in headings and paragraphs, in reading
 * order, with a table of contents; an exporter that adds pictures, a page
 * list or narration says so through `features`. No WCAG conformance claim
 * (`dcterms:conformsTo`) is made: the words are the writer's, and only
 * someone who has checked them can certify the book.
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
  ].join('\n    ');
}

/** What a shop or a library lists a book by. Empty fields are left out. */
export interface EpubDetails {
  publisher?: string;
  /** Publication date, YYYY-MM-DD. */
  published?: string;
  description?: string;
  series?: { name: string; number?: string };
  /** Keywords, and subjects from a list (`authority`) with their code in it (`term`). */
  subjects?: Array<{ text: string; authority?: string; term?: string }>;
  /** "9-12", "14-". */
  ageRange?: string;
  contentRating?: string;
}

/** Package metadata for a book's details, a line each. */
function epubDetailsMetadata(details: EpubDetails): string[] {
  const refine = (id: string, property: string, value: string) => `<meta refines="#${id}" property="${property}">${esc(value)}</meta>`;
  const { series } = details;
  return [
    ...(details.publisher ? [`<dc:publisher>${esc(details.publisher)}</dc:publisher>`] : []),
    ...(details.published ? [`<dc:date>${esc(details.published)}</dc:date>`] : []),
    ...(details.description ? [`<dc:description>${esc(details.description)}</dc:description>`] : []),
    ...(details.subjects ?? []).flatMap((s, i) => (s.authority && s.term
      ? [`<dc:subject id="subject${i + 1}">${esc(s.text)}</dc:subject>`, refine(`subject${i + 1}`, 'authority', s.authority), refine(`subject${i + 1}`, 'term', s.term)]
      : [`<dc:subject>${esc(s.text)}</dc:subject>`])),
    ...(series ? [
      `<meta property="belongs-to-collection" id="series">${esc(series.name)}</meta>`,
      refine('series', 'collection-type', 'series'),
      ...(series.number ? [refine('series', 'group-position', series.number)] : []),
    ] : []),
    ...(details.ageRange ? [`<meta property="schema:typicalAgeRange">${esc(details.ageRange)}</meta>`] : []),
    ...(details.contentRating ? [`<meta property="schema:contentRating">${esc(details.contentRating)}</meta>`] : []),
  ];
}

interface Chapter { title: string; blocks: JSONContent[] }

// XML 1.0 forbids these control characters anywhere, escaped or not.
// eslint-disable-next-line no-control-regex
const XML_ILLEGAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;
const esc = (s: string) => s.replace(XML_ILLEGAL, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const escapeXml = esc;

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

const xhtml = (title: string, lang: string, body: string, extraNs = '', dir?: 'rtl' | 'ltr') =>
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml"${extraNs} xml:lang="${esc(lang)}" lang="${esc(lang)}"${dir ? ` dir="${dir}"` : ''}>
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
  const title = options.title.trim() || UNTITLED;
  const chapters = epubChapters(doc, title);
  return buildEpub({
    ...options,
    title,
    css: STYLE,
    documents: chapters.map((ch) => ({ title: ch.title, body: ch.blocks.map(block).join('\n'), contents: true })),
  });
}

const EPUB_NS = ' xmlns:epub="http://www.idpf.org/2007/ops"';
const UNTITLED = 'Untitled' /* i18n-ignore: e-book metadata, never shown in the app */;

/** One XHTML file of the book, in reading order. */
export interface EpubDocument {
  title: string;
  /** XHTML for inside <body>. */
  body: string;
  /** Listed in the table of contents. */
  contents: boolean;
}

export interface EpubPackage extends EpubOptions {
  author?: string;
  details?: EpubDetails;
  css: string;
  documents: EpubDocument[];
  /**
   * Where the table of contents is read as a page of the book, as an index
   * into `documents`. Left out, it is the reader's navigation only.
   */
  contentsAt?: number;
  /** Reading direction: sets every document's `dir` and the spine's page progression. Left out, neither is written. */
  direction?: 'rtl' | 'ltr';
  /** What the book holds beyond plain text, for its accessibility metadata. */
  accessibility?: Omit<EpubAccessibility, 'summary'>;
}

/** Any list of XHTML documents as an EPUB 3 file, with an EPUB 2 toc.ncx beside the navigation document. */
export async function buildEpub(pkg: EpubPackage): Promise<Uint8Array> {
  const title = pkg.title.trim() || UNTITLED;
  const lang = pkg.language || 'en';
  const id = pkg.identifier ?? `urn:uuid:${uuid()}`;
  const modified = (pkg.modified ?? new Date()).toISOString().replace(/\.\d+Z$/, 'Z');
  const docs = pkg.documents.length ? pkg.documents : [{ title, body: '', contents: true }];
  const file = (i: number) => `chapter-${i + 1}.xhtml`;
  const titled = docs.map((d, i) => ({ ...d, i })).filter((d) => d.contents && d.title.trim());
  // EPUB needs at least one entry in the navigation list and the NCX: a book
  // with no titled section lists its first page under the book's title.
  const listed = titled.length ? titled : [{ ...docs[0], title, i: 0 }];

  const zip = new JSZip();
  // The mimetype entry must come first and be stored uncompressed.
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`);
  zip.file('OEBPS/style.css', pkg.css);
  docs.forEach((d, i) => {
    zip.file(`OEBPS/${file(i)}`, xhtml(d.title || title, lang, d.body, EPUB_NS, pkg.direction));
  });

  const navItems = listed.map((d) => `<li><a href="${file(d.i)}">${esc(d.title)}</a></li>`).join('');
  zip.file('OEBPS/nav.xhtml', xhtml(pkg.contentsLabel, lang,
    `<nav epub:type="toc" id="toc"><h1>${esc(pkg.contentsLabel)}</h1><ol>${navItems}</ol></nav>`, EPUB_NS, pkg.direction));

  const navPoints = listed.map((d, n) =>
    `<navPoint id="np${n + 1}" playOrder="${n + 1}"><navLabel><text>${esc(d.title)}</text></navLabel><content src="${file(d.i)}"/></navPoint>`).join('\n    ');
  zip.file('OEBPS/toc.ncx', `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="${esc(id)}"/></head>
  <docTitle><text>${esc(title)}</text></docTitle>
  <navMap>
    ${navPoints}
  </navMap>
</ncx>
`);

  const manifest = docs.map((_, i) => `<item id="c${i + 1}" href="${file(i)}" media-type="application/xhtml+xml"/>`).join('\n    ');
  const order = docs.map((_, i) => `<itemref idref="c${i + 1}"/>`);
  if (pkg.contentsAt !== undefined) order.splice(Math.max(0, Math.min(pkg.contentsAt, order.length)), 0, '<itemref idref="nav"/>');
  const creator = pkg.author?.trim() ? `\n    <dc:creator>${esc(pkg.author.trim())}</dc:creator>` : '';
  const details = epubDetailsMetadata(pkg.details ?? {}).map((l) => `\n    ${l}`).join('');
  zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${esc(lang)}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${esc(id)}</dc:identifier>
    <dc:title>${esc(title)}</dc:title>${creator}
    <dc:language>${esc(lang)}</dc:language>${details}
    <meta property="dcterms:modified">${modified}</meta>
    ${epubAccessibilityMetadata({ ...pkg.accessibility, summary: pkg.accessibilitySummary })}
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
    ${manifest}
  </manifest>
  <spine toc="ncx"${pkg.direction ? ` page-progression-direction="${pkg.direction}"` : ''}>${order.join('')}</spine>
</package>
`);

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/epub+zip' });
}
