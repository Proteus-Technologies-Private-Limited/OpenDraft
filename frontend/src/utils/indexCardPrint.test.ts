/**
 * The Index Cards printed: one scene a card, read back with pdf.js — card
 * size, one card or four to a sheet, and what is on each.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

const { cardLayout, cardSheet, indexCardDocument, indexCards } = await import('./indexCardPrint');
const { gridLayout } = await import('./pdfTwoUp');
const { renderPDF } = await import('./pdfExporter');
const { DEFAULT_TIMING_OPTIONS } = await import('./scriptTiming');
const { DEFAULT_PAGE_LAYOUT } = await import('../stores/editorStore');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });
const SCRIPT: JSONContent = {
  type: 'doc',
  content: [
    T('sceneHeading', 'INT. HARBOUR OFFICE - DAY', { synopsis: 'Maya waits for news of the ferry.', sceneColor: '#2563eb', sceneNumber: '12' }),
    T('action', 'Maya waits by the window.'),
    T('sceneHeading', 'EXT. LIGHTHOUSE - NIGHT', { synopsis: 'The lamp fails.' }),
    T('action', 'Dark.'),
    T('sceneHeading', 'INT. FERRY - DAY'),
    T('action', 'Tickets.'),
  ],
};

const render = async (paper: 'cards' | 'sheet', lengths = true) => {
  const cards = indexCards(SCRIPT, DEFAULT_TIMING_OPTIONS);
  const { bytes } = await renderPDF(indexCardDocument(cards, { lengths }), 'Cards', cardLayout(DEFAULT_PAGE_LAYOUT), {
    includeTitlePage: false, showRevisionMarks: false, textColors: true, sheet: cardSheet(DEFAULT_PAGE_LAYOUT, paper),
  });
  return pdfjs.getDocument({ data: bytes }).promise;
};
const textOf = async (doc: Awaited<ReturnType<typeof render>>, n: number) =>
  (await (await doc.getPage(n)).getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join(' ').replace(/\s+/g, ' ');

describe('the cards', () => {
  it('takes each scene’s number, heading, synopsis, colour and length', () => {
    const cards = indexCards(SCRIPT, DEFAULT_TIMING_OPTIONS);
    expect(cards.map((c) => [c.number, c.heading, c.synopsis, c.color])).toEqual([
      ['12', 'INT. HARBOUR OFFICE - DAY', 'Maya waits for news of the ferry.', '#2563eb'],
      ['2', 'EXT. LIGHTHOUSE - NIGHT', 'The lamp fails.', ''],
      ['3', 'INT. FERRY - DAY', '', ''],
    ]);
    expect(cards.every((c) => c.eighths > 0 && c.seconds > 0)).toBe(true);
  });

  it('starts every card on its own page, its number in the scene’s colour', () => {
    const doc = indexCardDocument(indexCards(SCRIPT, DEFAULT_TIMING_OPTIONS), { lengths: false });
    const starts = (doc.content ?? []).filter((n) => n.content?.[0]?.text?.includes(' '));
    expect(starts).toHaveLength(3);
    expect(starts.map((n) => n.attrs?.startsNewPage === true)).toEqual([false, true, true]);
    expect(starts[0].content![0].marks).toContainEqual({ type: 'highlight', attrs: { color: '#2563eb' } });
    expect(starts[2].content![0].marks).toEqual([{ type: 'bold' }]);
  });
});

describe('printed', () => {
  it('on 3 × 5 cards: one landscape card a page', async () => {
    const pdf = await render('cards');
    expect(pdf.numPages).toBe(3);
    const view = (await pdf.getPage(1)).view;
    expect([view[2], view[3]]).toEqual([360, 216]);
    expect(await textOf(pdf, 1)).toMatch(/12 .*INT\. HARBOUR OFFICE - DAY.*1\/8 pages · 0:0\d.*Maya waits for news of the ferry\./);
    expect(await textOf(pdf, 3)).toMatch(/3 .*INT\. FERRY - DAY/);
  });

  it('on plain paper: four to a landscape sheet of the script’s paper', async () => {
    const pdf = await render('sheet', false);
    expect(pdf.numPages).toBe(1);
    const view = (await pdf.getPage(1)).view;
    expect([view[2], view[3]]).toEqual([792, 612]);
    const text = await textOf(pdf, 1);
    for (const heading of ['INT. HARBOUR OFFICE - DAY', 'EXT. LIGHTHOUSE - NIGHT', 'INT. FERRY - DAY']) expect(text).toContain(heading);
    expect(text).not.toContain('pages ·');
  });
});

describe('the grid', () => {
  it('centres the cells on the sheet and scales each page to its cell', () => {
    const layout = gridLayout(5, 648, 388.8, { width: 792, height: 612, columns: 2, rows: 2, cellWidth: 360, cellHeight: 216 });
    expect(layout.scale).toBeCloseTo(360 / 648, 6);
    expect(layout.sheets.map((s) => s.map((slot) => slot.page))).toEqual([[1, 2, 3, 4], [5]]);
    const [a, b, c] = layout.sheets[0];
    const at = (slot: { x: number; y: number }) => [Math.round(slot.x * 1000) / 1000, Math.round(slot.y * 1000) / 1000];
    expect([at(a), at(b), at(c)]).toEqual([[36, 306], [396, 306], [36, 90]]);
  });

  it('refuses cells that do not fit the sheet', () => {
    expect(() => gridLayout(1, 100, 100, { width: 500, height: 500, columns: 2, rows: 1, cellWidth: 300, cellHeight: 100 })).toThrow();
  });
});

describe('a landscape page', () => {
  it('stays landscape in the PDF', async () => {
    const { bytes } = await renderPDF(SCRIPT, 'Wide', { ...DEFAULT_PAGE_LAYOUT, pageWidth: 11, pageHeight: 8.5 }, { includeTitlePage: false });
    const view = (await (await pdfjs.getDocument({ data: bytes }).promise).getPage(1)).view;
    expect([view[2], view[3]]).toEqual([792, 612]);
  });
});
