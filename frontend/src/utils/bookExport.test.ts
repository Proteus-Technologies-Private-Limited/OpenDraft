import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import type { JSONContent } from '@tiptap/core';
import { bookLanguage, scriptToBook, type BookLayout, type BookMatter } from './bookModel';
import { bookToEpub } from './bookEpub';
import { layoutBook, pageFurniture, TRIM_SIZES, type BookPdfOptions, type Measure } from './bookPdf';

const el = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent =>
  ({ type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });
const brk = (): JSONContent => ({ type: 'customElement', attrs: { customTypeId: 'sceneBreak', customLabel: 'Scene Break' }, content: [{ type: 'text', text: '#' }] });
const title: JSONContent = { type: 'titlePage', attrs: { field: 'title', tpTitle: 'The Lamp', tpWrittenBy: 'Ada Wren' } };
const long = 'The lighthouse had not gone dark in twenty years, and Mara had begun to believe it never would. ';

export const script = (): JSONContent => ({
  type: 'doc',
  content: [
    title,
    el('note', 'not printed'),
    el('newAct', 'Part One'),
    el('sceneHeading', 'Chapter One'),
    el('action', long.repeat(3)),
    el('action', 'She climbed the stairs.'),
    brk(),
    el('action', 'By morning the lamp was out.'),
    el('sceneHeading', 'Chapter Two'),
    brk(),
    el('action', long.repeat(40)),
    el('endOfAct', 'The End'),
    brk(),
  ],
});

const layout: BookLayout = { chapterStyle: 'classic', ornament: 'asterisks', dropCaps: true, contents: true };
const matter: BookMatter = { copyright: 'Copyright 2026 Ada Wren\nAll rights reserved.', dedication: 'For M.', aboutAuthor: 'Ada Wren lives by the sea.' };
const labels = { contents: 'Contents', aboutAuthor: 'About the Author' };
/** Every character a quarter of the size wide: enough to lay out by. */
const measure: Measure = (text, size) => text.length * size * 0.45;
const pdfOptions: BookPdfOptions = { trim: TRIM_SIZES[0], layout, matter, labels, rectoChapters: true, language: 'en' };

describe('scriptToBook', () => {
  it('reads parts, chapters, paragraphs and scene breaks, and drops notes and stray breaks', () => {
    const book = scriptToBook(script(), 'fallback');
    expect(book.title).toBe('The Lamp');
    expect(book.author).toBe('Ada Wren');
    expect(book.sections.map((s) => [s.kind, s.title, s.blocks.map((b) => b.kind)])).toEqual([
      ['part', 'Part One', []],
      ['chapter', 'Chapter One', ['paragraph', 'paragraph', 'sceneBreak', 'paragraph']],
      ['chapter', 'Chapter Two', ['paragraph', 'closing']],
    ]);
  });

  it('opens with an untitled chapter when prose comes before the first heading, and falls back to the script name', () => {
    const book = scriptToBook({ type: 'doc', content: [el('action', 'Prologue.'), el('sceneHeading', 'One'), el('action', 'x')] }, 'Draft');
    expect(book.title).toBe('Draft');
    expect(book.sections.map((s) => s.title)).toEqual(['', 'One']);
  });
});

describe('bookToEpub', () => {
  it('writes front matter, chapters, the contents in reading order and the author', async () => {
    const zip = await JSZip.loadAsync(await bookToEpub(scriptToBook(script(), 'x'), {
      language: 'en', layout, matter, labels, identifier: 'urn:uuid:t', modified: new Date('2026-12-12T00:00:00Z'),
    }));
    const opf = await zip.file('OEBPS/content.opf')!.async('string');
    expect(opf).toContain('<dc:creator>Ada Wren</dc:creator>');
    // Title page, copyright, dedication, then the contents page.
    expect(opf).toContain('<itemref idref="c3"/><itemref idref="nav"/><itemref idref="c4"/>');
    const nav = await zip.file('OEBPS/nav.xhtml')!.async('string');
    expect(nav).toContain('>Part One</a>');
    expect(nav).toContain('>About the Author</a>');
    const ch1 = await zip.file('OEBPS/chapter-5.xhtml')!.async('string');
    expect(ch1).toContain('<p class="first dropcap">');
    expect(ch1).toContain('<p class="break">*   *   *</p>');
    expect(ch1).toMatch(/<p class="break">[^<]*<\/p>\n<p class="first">By morning/);
    expect(await zip.file('OEBPS/style.css')!.async('string')).toContain('::first-letter');
  });

  it('leaves the contents out of the reading order when asked, and draws a rule as an hr', async () => {
    const zip = await JSZip.loadAsync(await bookToEpub(scriptToBook(script(), 'x'), {
      language: 'en', layout: { ...layout, contents: false, ornament: 'rule' }, matter, labels,
    }));
    expect(await zip.file('OEBPS/content.opf')!.async('string')).not.toContain('idref="nav"');
    expect(await zip.file('OEBPS/chapter-5.xhtml')!.async('string')).toContain('<hr class="break"/>');
  });
});

describe('bookToEpub with no titled sections', () => {
  it('still lists one entry, so the navigation and NCX are valid', async () => {
    const zip = await JSZip.loadAsync(await bookToEpub(scriptToBook({ type: 'doc', content: [el('action', 'Only prose.')] }, 'Draft'), {
      language: 'en', layout: { ...layout, contents: false }, matter: { copyright: '', dedication: '', aboutAuthor: '' }, labels,
    }));
    expect(await zip.file('OEBPS/nav.xhtml')!.async('string')).toMatch(/<ol><li><a href="chapter-1\.xhtml">[^<]+<\/a><\/li><\/ol>/);
    expect(await zip.file('OEBPS/toc.ncx')!.async('string')).toContain('<navPoint id="np1"');
  });
});

describe('right-to-left paragraphs', () => {
  it('sets the words from the right edge leftwards, with no drop cap', () => {
    const rtlBook = scriptToBook({ type: 'doc', content: [el('sceneHeading', 'One'), el('action', 'שלום עולם יפה')] }, 'x');
    const result = layoutBook(rtlBook, pdfOptions, measure);
    const words = result.pages.flatMap((p) => p.ops).filter((op) => op.t === 'text' && ['שלום', 'עולם', 'יפה'].includes(op.text));
    expect(words.map((op) => (op.t === 'text' ? op.text : ''))).toEqual(['שלום', 'עולם', 'יפה']);
    const xs = words.map((op) => (op.t === 'text' ? op.x : 0));
    expect(xs[0]).toBeGreaterThan(xs[1]);
    expect(xs[1]).toBeGreaterThan(xs[2]);
  });
});

describe('layoutBook', () => {
  const book = scriptToBook(script(), 'x');

  it('starts parts and chapters on right-hand pages and ends on an even page count', () => {
    const result = layoutBook(book, pdfOptions, measure);
    expect(result.pages.length % 2).toBe(0);
    for (const s of result.sectionPages) expect(s.page % 2).toBe(0);
    expect(result.sectionPages.map((s) => s.title)).toEqual(['Part One', 'Chapter One', 'Chapter Two', 'About the Author']);
    expect(result.bodyStart).toBe(result.sectionPages[0].page);
  });

  it('prints each chapter\'s body page number in the contents', () => {
    const result = layoutBook(book, pdfOptions, measure);
    const contents = result.pages.slice(0, result.bodyStart).flatMap((p) => p.ops)
      .filter((op) => op.t === 'text').map((op) => (op as { text: string }).text);
    for (const s of result.sectionPages) expect(contents).toContain(String(s.page - result.bodyStart + 1));
    expect(contents).toContain('PART ONE');
  });

  it('keeps every line inside the text block and the margins mirrored', () => {
    const result = layoutBook(book, pdfOptions, measure);
    const w = 5 * 72;
    result.pages.forEach((p, i) => {
      for (const op of p.ops) {
        if (op.t !== 'text') continue;
        const spine = i % 2 === 0 ? 0.75 * 72 : 0.55 * 72;
        expect(op.x).toBeGreaterThanOrEqual(spine - 0.01);
        expect(op.x + measure(op.text, op.size, op.bold, op.italic)).toBeLessThanOrEqual(w - (i % 2 === 0 ? 0.55 : 0.75) * 72 + 0.5);
        expect(op.y).toBeLessThanOrEqual(8 * 72 - 0.75 * 72 + op.size);
      }
    });
  });

  it('puts running heads only on body pages that do not open a chapter', () => {
    const result = layoutBook(book, pdfOptions, measure);
    const furniture = pageFurniture(result, book, TRIM_SIZES[0]);
    result.pages.forEach((p, i) => {
      const heads = furniture[i].filter((op) => op.t === 'text' && op.size === 8);
      if (i < result.bodyStart || p.opening || !p.ops.length) expect(heads).toEqual([]);
      else expect(heads.length).toBe(1);
    });
    const verso = result.pages.findIndex((p, i) => i > result.bodyStart && i % 2 === 1 && p.ops.length && !p.opening);
    expect(furniture[verso].some((op) => op.t === 'text' && op.text === 'ADA WREN')).toBe(true);
  });

  it('lets chapters follow on the next page when right-hand starts are off, and drops front matter it has no text for', () => {
    const result = layoutBook(book, { ...pdfOptions, rectoChapters: false, matter: { copyright: '', dedication: '', aboutAuthor: '' }, layout: { ...layout, contents: false } }, measure);
    expect(result.bodyStart).toBe(4);
    const chapterTwo = result.sectionPages.find((s) => s.title === 'Chapter Two')!;
    const chapterOne = result.sectionPages.find((s) => s.title === 'Chapter One')!;
    expect(chapterTwo.page).toBe(chapterOne.page + 1);
  });
});

describe('review fixes', () => {
  const opening = (text: string) => scriptToBook({ type: 'doc', content: [el('sceneHeading', 'One'), el('action', text)] }, 'x');

  it('gives a one-letter first word a drop cap, and goes on from the next word', () => {
    const result = layoutBook(opening('I was born in a lighthouse.'), { ...pdfOptions, layout: { ...layout, contents: false } }, measure);
    const page = result.pages[result.sectionPages[0].page];
    const texts = page.ops.filter((op) => op.t === 'text') as Array<{ text: string; size: number }>;
    expect(texts.some((op) => op.text === 'I' && op.size > 20)).toBe(true);
    expect(texts.find((op) => op.size < 20 && op.text !== 'One')?.text).toBe('was');
  });

  it('never leaves one line of a paragraph alone at the top of the next page', () => {
    // Push a closing three-line paragraph across every possible page position.
    for (let filler = 1; filler < 60; filler++) {
      const book = scriptToBook({ type: 'doc', content: [
        el('sceneHeading', 'One'), el('action', 'word '.repeat(filler * 9)), el('action', 'word '.repeat(27)),
      ] }, 'x');
      const result = layoutBook(book, {
        ...pdfOptions, matter: { copyright: '', dedication: '', aboutAuthor: '' }, layout: { ...layout, contents: false, dropCaps: false },
      }, measure);
      const withText = result.pages.filter((p, i) => i >= result.bodyStart && p.ops.length);
      const last = withText[withText.length - 1];
      expect(new Set(last.ops.filter((op) => op.t === 'text').map((op) => (op as { y: number }).y)).size).not.toBe(1);
    }
  });

  it('leaves out the contents page when the book has no titled chapters', async () => {
    const book = scriptToBook({ type: 'doc', content: [el('action', 'Just prose.')] }, 'Untitled Book');
    const result = layoutBook(book, pdfOptions, measure);
    const front = result.pages.slice(0, result.bodyStart).flatMap((p) => p.ops).map((op) => (op as { text?: string }).text);
    expect(front).not.toContain('Contents');
    const zip = await JSZip.loadAsync(await bookToEpub(book, { language: 'en', layout, matter, labels }));
    expect(await zip.file('OEBPS/content.opf')!.async('string')).not.toContain('idref="nav"');
  });

  it('keeps strikethrough, and sets an Arabic book right to left', async () => {
    const struck: JSONContent = { type: 'doc', content: [el('sceneHeading', 'One'), { type: 'action', content: [{ type: 'text', text: 'gone', marks: [{ type: 'strike' }] }] }] };
    let zip = await JSZip.loadAsync(await bookToEpub(scriptToBook(struck, 'x'), { language: 'en', layout, matter, labels }));
    expect(await zip.file('OEBPS/chapter-4.xhtml')!.async('string')).toContain('<s>gone</s>');
    expect(await zip.file('OEBPS/content.opf')!.async('string')).toContain('page-progression-direction="ltr"');

    const arabic = scriptToBook({ type: 'doc', content: [el('sceneHeading', 'الفصل الأول'), el('action', 'كان المنار مضاءً منذ عشرين عامًا، ولا أحد في القرية يذكر أن الضوء انطفأ على هذا الساحل.')] }, 'x');
    zip = await JSZip.loadAsync(await bookToEpub(arabic, { language: 'ar', layout, matter, labels }));
    expect(await zip.file('OEBPS/content.opf')!.async('string')).toContain('page-progression-direction="rtl"');
    expect(await zip.file('OEBPS/chapter-4.xhtml')!.async('string')).toContain('dir="rtl"');
    expect(await zip.file('OEBPS/nav.xhtml')!.async('string')).toContain('dir="rtl"');
    expect(bookLanguage(arabic)).toBe('ar');
  });
});
