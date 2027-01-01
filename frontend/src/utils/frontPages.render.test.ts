/**
 * The front pages in the exported PDF: between the title page and page 1,
 * without moving or renumbering a single script page.
 *
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import type { PDFExportOptions } from './pdfExporter';
import type { FrontPage } from './frontPages';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

const { renderPDF } = await import('./pdfExporter');
const { DEFAULT_PAGE_LAYOUT } = await import('../stores/editorStore');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

const block = (type: string, text: string, attrs: Record<string, unknown> = {}): JSONContent =>
  ({ type, attrs, content: [{ type: 'text', text }] });
const TITLE = block('titlePage', 'Harbour', { field: 'title' });
const BODY = Array.from({ length: 40 }, (_, i) => [
  block('sceneHeading', `INT. ROOM ${i + 1} - DAY`), block('action', 'Someone waits by the window and says nothing.'),
]).flat();
const FRONT: FrontPage[] = [
  { title: 'Cast list', columns: [{ rows: [{ text: 'MAYA', value: 'Ana Ruiz', leader: true }] }] },
  { title: 'Set list', columns: [{ heading: 'Interiors', rows: [{ text: 'ROOM' }] }, { heading: 'Exteriors', rows: [{ text: 'QUAY' }] }] },
];

async function pages(content: JSONContent[], options: PDFExportOptions) {
  const { bytes } = await renderPDF({ type: 'doc', content }, 'Harbour', DEFAULT_PAGE_LAYOUT, options);
  const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const text: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const items = (await (await pdf.getPage(i)).getTextContent()).items;
    text.push(items.map((item) => ('str' in item ? item.str : '')).join(' ').replace(/\s+/g, ' '));
  }
  const outline = (await pdf.getOutline()) ?? [];
  const first = outline[0]?.dest;
  const target = Array.isArray(first) ? first[0] : null;
  const bookmark = typeof target === 'number' ? target : target ? await pdf.getPageIndex(target) : null;
  return { text, bookmark };
}

describe('front pages in the PDF', () => {
  it.each([['with', [TITLE, ...BODY], 1], ['without', BODY, 0]] as const)(
    'go before page 1 %s a title page, leaving the script as it was', async (_name, content, title) => {
      const plain = await pages([...content], {});
      const front = await pages([...content], { frontPages: FRONT });
      expect(front.text).toHaveLength(plain.text.length + 2);
      expect(front.text[title]).toContain('CAST LIST');
      expect(front.text[title]).toContain('Ana Ruiz');
      expect(front.text[title + 1]).toContain('QUAY');
      // Page numbers included: page 2 of the script still says 2.
      expect([...front.text.slice(0, title), ...front.text.slice(title + 2)]).toEqual(plain.text);
      expect(front.bookmark).toBe(plain.bookmark! + 2);
    });

  it('go with an excerpt of the first pages, and are tagged when the file is', async () => {
    const { text } = await pages([TITLE, ...BODY], { frontPages: FRONT, firstPages: 1, tagged: true });
    expect(text).toHaveLength(4);
    expect(text[1]).toContain('CAST LIST');
  });

  it('changes nothing when there are none', async () => {
    expect((await pages(BODY, { frontPages: [] })).text).toEqual((await pages(BODY, {})).text);
  });

  it('say which printed page each block starts on, however many sheets come first', async () => {
    const doc = { type: 'doc', content: [TITLE, ...BODY] };
    const layout = { ...DEFAULT_PAGE_LAYOUT, startingPageNumber: 11 };
    const { pageLabelOf } = await renderPDF(doc, 'Harbour', layout, {});
    const { text } = await pages(doc.content, {});
    expect(pageLabelOf!(0)).toBe('');
    for (const room of [1, 20, 40]) {
      const sheet = text.findIndex((page) => page.includes(`INT. ROOM ${room} -`));
      expect(pageLabelOf!(1 + (room - 1) * 2)).toBe(String(sheet + 10));
    }
    expect((await renderPDF(doc, 'Harbour', layout, { frontPages: FRONT })).pageLabelOf!(79)).toBe(pageLabelOf!(79));
  });
});
