/**
 * The print PDF written for real and read back with pdf.js: page size, page
 * count and the text that reached the pages.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/core';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

const { scriptToBook } = await import('./bookModel');
const { bookToPdf, TRIM_SIZES } = await import('./bookPdf');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

const el = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });
const doc: JSONContent = {
  type: 'doc',
  content: [
    { type: 'titlePage', attrs: { field: 'title', tpTitle: 'The Lamp', tpWrittenBy: 'Ada Wren' } },
    el('sceneHeading', 'Chapter One'),
    el('action', 'The lighthouse had not gone dark in twenty years. '.repeat(30)),
    { type: 'customElement', attrs: { customTypeId: 'sceneBreak' }, content: [{ type: 'text', text: '#' }] },
    { type: 'action', content: [{ type: 'text', text: 'By morning ' }, { type: 'text', text: 'the lamp', marks: [{ type: 'italic' }] }, { type: 'text', text: ' was out.' }] },
    el('sceneHeading', 'Chapter Two'),
    el('action', 'Café crème.'),
  ],
};

describe('bookToPdf', () => {
  it('writes every page at the trim size, with the chapters, contents and running heads in it', async () => {
    const bytes = await bookToPdf(scriptToBook(doc, 'x'), {
      trim: TRIM_SIZES[3],
      layout: { chapterStyle: 'modern', ornament: 'asterism', dropCaps: true, contents: true },
      matter: { copyright: 'Copyright 2026 Ada Wren', dedication: 'For M.', aboutAuthor: '' },
      labels: { contents: 'Contents', aboutAuthor: 'About the Author' },
      rectoChapters: true,
      language: 'en',
    });
    if (process.env.BOOK_SAMPLE) (await import('node:fs')).writeFileSync(process.env.BOOK_SAMPLE, bytes);
    const pdf = await pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: false }).promise;
    expect(pdf.numPages % 2).toBe(0);
    let all = '';
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      expect(page.view.slice(2)).toEqual([432, 648]);
      const content = await page.getTextContent();
      all += `${content.items.map((i) => ('str' in i ? i.str : '')).join(' ')}\n`;
    }
    for (const s of ['The Lamp', 'Ada Wren', 'Contents', 'Chapter One', 'Chapter Two', 'For M.', 'Copyright 2026', 'ADA WREN', 'afé crème', 'lamp']) {
      expect(all).toContain(s);
    }
  });

  it('embeds its serif, so print-on-demand services accept the file', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      const name = String(url).replace(/^\/fonts\//, '');
      return new Response(readFileSync(join(__dirname, '../../public/fonts', name)));
    }) as typeof fetch;
    try {
      const bytes = await bookToPdf(scriptToBook(doc, 'x'), {
        trim: TRIM_SIZES[3],
        layout: { chapterStyle: 'classic', ornament: 'asterisks', dropCaps: false, contents: false },
        matter: { copyright: '', dedication: '', aboutAuthor: '' },
        labels: { contents: 'Contents', aboutAuthor: 'About the Author' },
        rectoChapters: false,
        language: 'en',
      });
      const raw = new TextDecoder('latin1').decode(bytes);
      expect(raw).toMatch(/\/BaseFont \/LiberationSerif/);
      expect(raw).toMatch(/\/FontFile2/);
      expect(raw).not.toMatch(/\/BaseFont \/Times-/);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
