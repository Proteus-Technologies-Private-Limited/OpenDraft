/**
 * Bookmarks and document info in exported PDFs: built from the script, moved
 * with the pages, and read back with pdf.js — in other scripts and behind a
 * password too.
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

const { placeBookmarks, pdfTextString, scriptBookmarks, scriptLanguage, titlePageAuthor } = await import('./pdfDocumentInfo');
const { renderPDF } = await import('./pdfExporter');
const { DEFAULT_PAGE_LAYOUT } = await import('../stores/editorStore');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });

describe('bookmarks from the script', () => {
  const content = [
    T('sceneHeading', 'INT. COLD OPEN - NIGHT', { sceneNumber: '1' }),
    T('newAct', 'ACT ONE'),
    T('sceneHeading', 'INT. HARBOUR - DAY', { sceneNumber: '2' }),
    T('sceneHeading', '', { sceneNumber: '3' }),
    T('sceneHeading', 'SCENE 4', { sceneNumber: '4' }),
    T('newAct', 'ACT TWO'),
    T('sceneHeading', 'EXT. QUAY - DAY', { sceneNumber: '5A' }),
    T('sceneHeading', 'INT. NOT DRAWN - DAY', { sceneNumber: '6' }),
  ];
  const sheets = new Map([[0, 1], [1, 2], [2, 2], [3, 2], [4, 3], [5, 4], [6, 4]]);

  it('puts scenes under their act, numbered as the PDF numbers them, leaving out empty and undrawn headings', () => {
    expect(scriptBookmarks(content, sheets, true)).toEqual([
      { title: '1. INT. COLD OPEN - NIGHT', sheet: 1, children: [] },
      { title: 'ACT ONE', sheet: 2, children: [
        { title: '2. INT. HARBOUR - DAY', sheet: 2, children: [] },
        // The heading already says its number.
        { title: 'SCENE 4', sheet: 3, children: [] },
      ] },
      { title: 'ACT TWO', sheet: 4, children: [{ title: '5A. EXT. QUAY - DAY', sheet: 4, children: [] }] },
    ]);
  });

  it('numbers a heading that has the same number in its place, and not one that opens with it', () => {
    const sheet = new Map([[0, 1], [1, 1], [2, 1]]);
    expect(scriptBookmarks([
      T('sceneHeading', 'INT. ROOM 1 - DAY', { sceneNumber: '1' }),
      T('sceneHeading', 'SCENE 2 - KITCHEN', { sceneNumber: '2' }),
      T('sceneHeading', '3. THE YARD', { sceneNumber: '3' }),
    ], sheet, true).map((b) => b.title)).toEqual(['1. INT. ROOM 1 - DAY', 'SCENE 2 - KITCHEN', '3. THE YARD']);
  });

  it('leaves the numbers off when the PDF does not print them', () => {
    expect(scriptBookmarks(content, sheets, false)[1].children[0].title).toBe('INT. HARBOUR - DAY');
  });

  it('moves bookmarks to the pages they end up on, dropping those left out', () => {
    const marks = scriptBookmarks(content, sheets, true);
    // Sides of sheets 1, 3 and 4.
    expect(placeBookmarks(marks, new Set([1, 3, 4]), 1)).toEqual([
      { title: '1. INT. COLD OPEN - NIGHT', sheet: 1, children: [] },
      // Act One's own sheet is gone; it opens where its scene that stayed is.
      { title: 'ACT ONE', sheet: 2, children: [{ title: 'SCENE 4', sheet: 2, children: [] }] },
      { title: 'ACT TWO', sheet: 3, children: [{ title: '5A. EXT. QUAY - DAY', sheet: 3, children: [] }] },
    ]);
    // Two to a sheet: sheets 1–2 on the first, 3–4 on the second.
    expect(placeBookmarks(marks, null, 2).map((b) => b.sheet)).toEqual([1, 1, 2]);
    // Index cards four to a sheet.
    expect(placeBookmarks(marks, null, 4).map((b) => b.sheet)).toEqual([1, 1, 1]);
    expect(placeBookmarks(marks, new Set([4]), 1)).toEqual([
      { title: 'ACT TWO', sheet: 1, children: [{ title: '5A. EXT. QUAY - DAY', sheet: 1, children: [] }] },
    ]);
  });
});

describe('text for the PDF', () => {
  it('keeps plain ASCII and writes anything else as UTF-16 with a byte-order mark', () => {
    expect(pdfTextString('INT. HARBOUR')).toBe('INT. HARBOUR');
    expect(pdfTextString('é')).toBe('\u00fe\u00ff\u0000\u00e9');
    expect(pdfTextString('दिन')).toBe('\u00fe\u00ff\u0009\u0026\u0009\u003f\u0009\u0028');
  });

  it('takes the author from the title page', () => {
    expect(titlePageAuthor([{ type: 'titlePage', attrs: { field: 'title', tpWrittenBy: 'Maya Rao' } }])).toBe('Maya Rao');
    expect(titlePageAuthor([T('titlePage', 'Sam Lee', { field: 'author' })])).toBe('Sam Lee');
    expect(titlePageAuthor([T('sceneHeading', 'INT. HARBOUR - DAY')])).toBe('');
  });

  it('names the language from the script’s writing system, and only when it can tell', () => {
    expect(scriptLanguage('காட்சி ஒன்று', 'en')).toBe('ta');
    expect(scriptLanguage('INT. CASA - DÍA', 'es')).toBe('es');
    expect(scriptLanguage('INT. HOUSE - DAY', 'hi')).toBeNull();
    expect(scriptLanguage('दृश्य एक', 'mr')).toBe('mr');
    expect(scriptLanguage('दृश्य एक', 'en')).toBeNull();
    expect(scriptLanguage('مشهد', 'ar')).toBe('ar');
    expect(scriptLanguage('123', 'en')).toBeNull();
  });
});

describe('an exported PDF', () => {
  const script: JSONContent = {
    type: 'doc',
    content: [
      { type: 'titlePage', attrs: { field: 'title', tpTitle: 'Ferry', tpWrittenBy: 'Maya Rao' }, content: [{ type: 'text', text: 'Ferry' }] },
      T('newAct', 'ACT ONE'),
      T('sceneHeading', 'INT. HARBOUR - DAY', { sceneNumber: '1' }),
      T('action', 'Maya waits.'),
      T('sceneHeading', 'EXT. QUAY - NIGHT', { sceneNumber: '2', startsNewPage: true }),
      T('action', 'Fog.'),
      T('sceneHeading', 'INT. CAFÉ - DAY', { sceneNumber: '3' }),
      T('action', 'Tea.'),
    ],
  };
  const open = async (options: Record<string, unknown> = {}, password?: string) => {
    const { bytes } = await renderPDF(script, 'Ferry', DEFAULT_PAGE_LAYOUT, {
      documentTitle: 'Ferry', includeTitlePage: true, sceneNumbersVisible: true, ...options,
    });
    return pdfjs.getDocument({ data: bytes, ...(password ? { password } : {}) }).promise;
  };
  const outlineOf = async (doc: Awaited<ReturnType<typeof open>>) => {
    const walk = async (items: Awaited<ReturnType<typeof doc.getOutline>>): Promise<unknown[]> => Promise.all((items ?? []).map(async (item) => {
      const dest = Array.isArray(item.dest) ? item.dest : null;
      const page = dest ? (await doc.getPageIndex(dest[0] as never)) + 1 : null;
      return item.items.length ? [item.title, page, await walk(item.items)] : [item.title, page];
    }));
    return walk(await doc.getOutline());
  };

  it('opens with bookmarks to the act and every scene, on the pages they are on', async () => {
    const doc = await open();
    expect(await outlineOf(doc)).toEqual([
      ['ACT ONE', 2, [['1. INT. HARBOUR - DAY', 2], ['2. EXT. QUAY - NIGHT', 3], ['3. INT. CAFÉ - DAY', 3]]],
    ]);
    expect(await doc.getPageMode()).toBe('UseOutlines');
  });

  it('carries the title, the author and the language, and asks the viewer to show the title', async () => {
    const doc = await open();
    const { info } = await doc.getMetadata() as unknown as { info: Record<string, unknown> };
    expect(info.Title).toBe('Ferry');
    expect(info.Author).toBe('Maya Rao');
    expect(info.Creator).toBe('OpenDraft');
    expect(info.Language).toBe('en');
    expect(((await doc.getViewerPreferences()) as Record<string, unknown> | null)?.DisplayDocTitle).toBe(true);
  });

  it('writes bookmarks and title in other scripts as they are', async () => {
    const { bytes } = await renderPDF({ type: 'doc', content: [T('sceneHeading', 'अंदर। बंदरगाह - दिन', { sceneNumber: '1' }), T('action', 'माया।')] }, 'x', DEFAULT_PAGE_LAYOUT, {
      documentTitle: 'नाव', includeTitlePage: false, sceneNumbersVisible: true,
    });
    const doc = await pdfjs.getDocument({ data: bytes }).promise;
    expect(await outlineOf(doc)).toEqual([['1. अंदर। बंदरगाह - दिन', 1]]);
    expect(((await doc.getMetadata()) as unknown as { info: Record<string, unknown> }).info.Title).toBe('नाव');
  });

  it('encrypts them with the rest of a password-protected file, and leaves out the language', async () => {
    const doc = await open({ security: { userPassword: 'hunter2' } }, 'hunter2');
    expect(await outlineOf(doc)).toEqual([
      ['ACT ONE', 2, [['1. INT. HARBOUR - DAY', 2], ['2. EXT. QUAY - NIGHT', 3], ['3. INT. CAFÉ - DAY', 3]]],
    ]);
    const { info } = await doc.getMetadata() as unknown as { info: Record<string, unknown> };
    expect(info.Title).toBe('Ferry');
    expect(info.Language).toBeNull();
  });

  it('points the bookmarks of sides at the pages kept', async () => {
    const doc = await open({ includeTitlePage: false, pageSelection: { keep: (i: number) => script.content![i].content?.[0]?.text === 'Fog.' } });
    expect(doc.numPages).toBe(1);
    expect(await outlineOf(doc)).toEqual([['ACT ONE', 1, [['2. EXT. QUAY - NIGHT', 1], ['3. INT. CAFÉ - DAY', 1]]]]);
  });
});
