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

const { cardLayout, cardSheet, indexCardDocument, indexCards, numberInk, sheetPaperFallback, wrapLines } = await import('./indexCardPrint');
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

type Paper = 'cards' | 'a6' | 'sheet';
const render = async (paper: Paper, lengths = true, script = SCRIPT, layout = DEFAULT_PAGE_LAYOUT, textColors = true) => {
  const cards = indexCards(script, DEFAULT_TIMING_OPTIONS);
  const { bytes } = await renderPDF(indexCardDocument(cards, { lengths, paper }), 'Cards', cardLayout(layout, paper), {
    includeTitlePage: false, showRevisionMarks: false, textColors, sheet: cardSheet(layout, paper),
  });
  return pdfjs.getDocument({ data: bytes }).promise;
};
const A4 = { ...DEFAULT_PAGE_LAYOUT, pageWidth: 8.27, pageHeight: 11.69 };
const A5 = { ...DEFAULT_PAGE_LAYOUT, pageWidth: 5.83, pageHeight: 8.27 };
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

  it('numbers and places the cards as the outline does, past an empty heading', async () => {
    const { outlineParts } = await import('./storyExport');
    const script: JSONContent = {
      type: 'doc',
      content: [
        T('sceneHeading', 'INT. A - DAY'),
        { type: 'sceneHeading', content: [] },
        T('sceneHeading', 'INT. B - DAY'),
        T('sceneHeading', 'INT. C - DAY'),
      ],
    };
    const cards = indexCards(script, DEFAULT_TIMING_OPTIONS);
    // The empty heading takes its place, as on the Index Cards view.
    expect(cards.map((c) => [c.number, c.heading, c.sceneIndex])).toEqual([
      ['1', 'INT. A - DAY', 0],
      ['3', 'INT. B - DAY', 2],
      ['4', 'INT. C - DAY', 3],
    ]);
    // Every scene the outline lists is a card, under the same number.
    const outline = outlineParts(script, 'scenes').flatMap((p) => p.blocks.flatMap((b) => (b.type === 'scene' ? [b] : [])));
    const places = new Set(outline.map((b) => b.sceneIndex));
    expect(cards.filter((c) => places.has(c.sceneIndex)).map((c) => c.number)).toEqual(outline.map((b) => b.number));
  });

  it('starts every card on its own page, its number in the scene’s colour', () => {
    const doc = indexCardDocument(indexCards(SCRIPT, DEFAULT_TIMING_OPTIONS), { lengths: false, paper: 'cards' });
    const starts = (doc.content ?? []).filter((n) => n.content?.[0]?.text?.includes(' '));
    expect(starts).toHaveLength(3);
    expect(starts.map((n) => n.attrs?.startsNewPage === true)).toEqual([false, true, true]);
    expect(starts[0].content![0].marks).toContainEqual({ type: 'highlight', attrs: { color: '#2563eb' } });
    expect(starts[0].content![0].marks).toContainEqual({ type: 'textStyle', attrs: { color: '#ffffff' } });
    expect(starts[2].content![0].marks).toEqual([{ type: 'bold' }]);
  });
});

describe('printed', () => {
  it('on 3 × 5 cards: one landscape card a page', async () => {
    const pdf = await render('cards');
    expect(pdf.numPages).toBe(3);
    const view = (await pdf.getPage(1)).view;
    expect([view[2], view[3]]).toEqual([360, 216]);
    expect(await textOf(pdf, 1)).toMatch(/^\s*12\s+INT\. HARBOUR OFFICE - DAY.*1\/8 pages · 0:0\d.*Maya waits for news of the ferry\./);
    // The card opens with the scene's number, not a page number.
    expect(await textOf(pdf, 3)).toMatch(/^\s*3\s+INT\. FERRY - DAY/);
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

describe('paper', () => {
  it('prints A6 cards one to a page', async () => {
    const pdf = await render('a6');
    expect(pdf.numPages).toBe(3);
    const view = (await pdf.getPage(1)).view;
    expect([Math.round(view[2]), Math.round(view[3])]).toEqual([420, 298]);
  });

  it('puts four cards on a landscape A4 sheet for an A4 script', async () => {
    const pdf = await render('sheet', true, SCRIPT, A4);
    const view = (await pdf.getPage(1)).view;
    expect([Math.round(view[2]), Math.round(view[3])]).toEqual([842, 595]);
  });

  it('falls back to A4 or Letter when the script’s paper is too small for four cards', async () => {
    expect(sheetPaperFallback(DEFAULT_PAGE_LAYOUT)).toBeNull();
    expect(sheetPaperFallback(A4)).toBeNull();
    expect(sheetPaperFallback(A5)).toBe('A4');
    expect(sheetPaperFallback({ ...DEFAULT_PAGE_LAYOUT, pageWidth: 5.5, pageHeight: 8.5 })).toBe('Letter');
    const pdf = await render('sheet', true, SCRIPT, A5);
    const view = (await pdf.getPage(1)).view;
    expect([Math.round(view[2]), Math.round(view[3])]).toEqual([842, 595]);
  });
});

describe('the scene number', () => {
  it('is white on a dark colour and black on a light one', () => {
    expect(numberInk('#000000')).toBe('#ffffff');
    expect(numberInk('#4b0082')).toBe('#ffffff');
    expect(numberInk('#2563eb')).toBe('#ffffff');
    expect(numberInk('#fde047')).toBe('#000000');
    expect(numberInk('#ffffff')).toBe('#000000');
  });

  const fills = async (textColors: boolean) => {
    const black = { type: 'doc', content: [T('sceneHeading', 'INT. CELLAR - NIGHT', { sceneColor: '#000000' }), T('action', 'Dark.')] };
    const page = await (await render('cards', false, black, DEFAULT_PAGE_LAYOUT, textColors)).getPage(1);
    const ops = await page.getOperatorList();
    return ops.fnArray.flatMap((fn, i) => (fn === pdfjs.OPS.setFillRGBColor ? [String(ops.argsArray[i])] : []));
  };

  it('prints white on a black badge', async () => {
    const used = await fills(true);
    expect(used.some((c) => /^(#ffffff|255,255,255)$/i.test(c))).toBe(true);
  });

  it('prints no colour when the writer prints in black and white', async () => {
    const used = await fills(false);
    expect(used.some((c) => /^(#ffffff|255,255,255)$/i.test(c))).toBe(false);
  });
});

describe('a long synopsis', () => {
  const long = Array.from({ length: 120 }, (_, i) => `Sentence ${i + 1} of the synopsis.`).join(' ');
  const script = { type: 'doc', content: [T('sceneHeading', 'INT. HARBOUR OFFICE - DAY', { synopsis: long, sceneColor: '#2563eb' }), T('action', 'Wait.'), T('sceneHeading', 'EXT. QUAY - DAY'), T('action', 'Go.')] };

  it('carries on to cards that repeat the number and heading, marked as continued, without running over', async () => {
    const doc = indexCardDocument(indexCards(script, DEFAULT_TIMING_OPTIONS), { lengths: true, paper: 'cards' });
    const cards = (doc.content ?? []).filter((n) => n.attrs?.startsNewPage).length + 1;
    const pdf = await render('cards', true, script);
    // Each card is one page: no card's text spilled onto a page of its own.
    expect(pdf.numPages).toBe(cards);
    expect(cards).toBeGreaterThan(3);
    const texts = await Promise.all(Array.from({ length: pdf.numPages }, (_, i) => textOf(pdf, i + 1)));
    for (const text of texts.slice(1, -1)) expect(text).toMatch(/^\s*1\s+INT\. HARBOUR OFFICE - DAY \(cont’d\)/);
    expect(texts[texts.length - 1]).toMatch(/^\s*2\s+EXT\. QUAY - DAY/);
    const all = texts.join(' ');
    for (let i = 1; i <= 120; i++) expect(all).toContain(`Sentence ${i} of`);
  });

  it('wraps at spaces, counts wide characters twice, and keeps typed line breaks', () => {
    expect(wrapLines('one two three four', 9).map((l) => l.text)).toEqual(['one two', 'three', 'four']);
    expect(wrapLines('渡船离开港口', 6).map((l) => l.text)).toEqual(['渡船离', '开港口']);
    expect(wrapLines('a\nb', 9)).toEqual([{ text: 'a', endsParagraph: true }, { text: 'b', endsParagraph: true }]);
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
