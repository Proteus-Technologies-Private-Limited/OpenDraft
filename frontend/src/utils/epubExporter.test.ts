import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import type { JSONContent } from '@tiptap/core';
import { epubChapters, proseToEpub } from './epubExporter';

const p = (text: string, marks?: string[]): JSONContent =>
  ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks ? { marks: marks.map((type) => ({ type })) } : {}) }] });
const h = (level: number, text: string): JSONContent => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

const opts = { title: 'Harbour Lights', language: 'en', contentsLabel: 'Contents', identifier: 'urn:uuid:test', modified: new Date('2026-12-09T10:00:00.123Z') };

describe('epubChapters', () => {
  it('starts a chapter at each Heading 1 and names opening text after the book', () => {
    const chapters = epubChapters(doc(p('Prologue text.'), h(1, 'One'), p('a'), h(2, 'Scene'), p('b'), h(1, 'Two'), p('c')), 'Book');
    expect(chapters.map((c) => [c.title, c.blocks.length])).toEqual([['Book', 1], ['One', 4], ['Two', 2]]);
  });

  it('skips empty paragraphs before the first chapter, and still gives an empty document one', () => {
    expect(epubChapters(doc({ type: 'paragraph' }, h(1, 'One')), 'Book').map((c) => c.title)).toEqual(['One']);
    expect(epubChapters(doc(), 'Book').map((c) => c.title)).toEqual(['Book']);
  });
});

describe('proseToEpub', () => {
  it('writes a valid package with the mimetype first and uncompressed', async () => {
    const bytes = await proseToEpub(doc(h(1, 'One'), p('Hi')), opts);
    expect(new TextDecoder().decode(bytes.slice(30, 58))).toBe('mimetypeapplication/epub+zip');
    const zip = await JSZip.loadAsync(bytes);
    expect(Object.keys(zip.files)[0]).toBe('mimetype');
    const opf = await zip.file('OEBPS/content.opf')!.async('string');
    expect(opf).toContain('<dc:title>Harbour Lights</dc:title>');
    expect(opf).toContain('<meta property="dcterms:modified">2026-12-09T10:00:00Z</meta>');
    expect(opf).toContain('<itemref idref="c1"/>');
  });

  it('says how the book is accessible, as EPUB Accessibility 1.1 asks', async () => {
    const zip = await JSZip.loadAsync(await proseToEpub(doc(h(1, 'One'), p('Hi')), { ...opts, accessibilitySummary: 'Plain text & headings.' }));
    const opf = await zip.file('OEBPS/content.opf')!.async('string');
    for (const line of [
      '<meta property="schema:accessMode">textual</meta>',
      '<meta property="schema:accessModeSufficient">textual</meta>',
      '<meta property="schema:accessibilityFeature">structuralNavigation</meta>',
      '<meta property="schema:accessibilityFeature">tableOfContents</meta>',
      '<meta property="schema:accessibilityHazard">none</meta>',
      '<meta property="schema:accessibilitySummary">Plain text &amp; headings.</meta>',
      '<meta property="dcterms:conformsTo">EPUB Accessibility 1.1 - WCAG 2.2 Level AA</meta>',
      '<meta property="a11y:certifiedBy">OpenDraft</meta>',
    ]) expect(opf).toContain(line);
    if (process.env.OPENDRAFT_EPUB_OUT) (await import('node:fs')).writeFileSync(process.env.OPENDRAFT_EPUB_OUT, await zip.generateAsync({ type: 'uint8array', mimeType: 'application/epub+zip' }));
  });

  it('lists every chapter in both tables of contents', async () => {
    const zip = await JSZip.loadAsync(await proseToEpub(doc(h(1, 'One'), p('a'), h(1, 'Two & Three'), p('b')), opts));
    const nav = await zip.file('OEBPS/nav.xhtml')!.async('string');
    expect(nav).toContain('<a href="chapter-1.xhtml">One</a>');
    expect(nav).toContain('<a href="chapter-2.xhtml">Two &amp; Three</a>');
    expect(await zip.file('OEBPS/toc.ncx')!.async('string')).toContain('<text>Two &amp; Three</text>');
  });

  it('keeps bold, italic, underline, lists and quotes, and escapes text', async () => {
    const zip = await JSZip.loadAsync(await proseToEpub(doc(
      h(1, 'One'),
      p('<b>', ['bold', 'italic']),
      { type: 'bulletList', content: [{ type: 'listItem', content: [p('item')] }] },
      { type: 'blockquote', content: [p('quoted', ['underline'])] },
    ), opts));
    const html = await zip.file('OEBPS/chapter-1.xhtml')!.async('string');
    expect(html).toContain('<p><em><strong>&lt;b&gt;</strong></em></p>');
    expect(html).toContain('<ul><li><p>item</p></li></ul>');
    expect(html).toContain('<blockquote><p><u>quoted</u></p></blockquote>');
  });
});

describe('proseToEpub edge cases', () => {
  it('drops control characters XML cannot hold, and joins a broken heading with a space', async () => {
    const heading: JSONContent = { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Part' }, { type: 'hardBreak' }, { type: 'text', text: 'One' }] };
    const zip = await JSZip.loadAsync(await proseToEpub(doc(heading, p('a\u0007b\u000Bc')), opts));
    expect(await zip.file('OEBPS/nav.xhtml')!.async('string')).toContain('>Part One</a>');
    expect(await zip.file('OEBPS/chapter-1.xhtml')!.async('string')).toContain('<p>abc</p>');
  });

  it('never writes a blank title, and makes an identifier when none is given', async () => {
    const zip = await JSZip.loadAsync(await proseToEpub(doc(p('a')), { ...opts, title: '  ', identifier: undefined }));
    const opf = await zip.file('OEBPS/content.opf')!.async('string');
    expect(opf).toContain('<dc:title>Untitled</dc:title>');
    expect(opf).toMatch(/<dc:identifier id="bookid">urn:uuid:[0-9a-f-]{36}<\/dc:identifier>/);
  });
});
