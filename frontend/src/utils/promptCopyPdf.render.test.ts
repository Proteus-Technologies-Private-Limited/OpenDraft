/**
 * The prompt copy through the real exporter.
 *
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_PAGE_LAYOUT } from '../stores/editorStore';
import { EMPTY_BOOK, placeAt, promptScript, type Cue, type PromptBook } from './promptBook';
import { sceneSelectionDocument } from './pdfSceneExport';
import { PROMPT_COPY_SCALE, spreadDown, withPromptNotes, wordSpot } from './promptCopyPdf';

/** jsPDF binds atob/btoa off `window` at module load — see exportFonts.integration.test.ts. */
const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

const block = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });
const doc: JSONContent = {
  type: 'doc',
  content: [
    block('sceneHeading', 'SCENE 1'), block('character', 'ANNA'), block('dialogue', 'You are late.'),
    ...Array.from({ length: 60 }, (_, i) => block('action', `Line ${i}.`)),
  ],
};
const script = promptScript(doc);
const cue = (number: string, line: number, more: Partial<Cue> = {}): Cue =>
  ({ id: number, number, department: 'light', text: `Look ${number}`, at: placeAt(script, line, 0), ...more });

async function pages(promptBook: PromptBook | null, content = doc, showRevisionMarks = true) {
  const { renderPDF } = await import('./pdfExporter');
  const { bytes, warning } = await renderPDF(content, 'Test', DEFAULT_PAGE_LAYOUT, { promptBook, tagged: false, showRevisionMarks });
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const out: Array<Array<{ str: string; x: number; size: number }>> = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const { items } = await (await pdf.getPage(n)).getTextContent();
    out.push(items.flatMap((i) => ('str' in i && i.str.trim() ? [{ str: i.str, x: i.transform[4], size: i.transform[3] }] : [])));
  }
  return { pages: out, warning };
}

describe('the prompt copy', () => {
  it('has each cue beside the page its words are on, and breaks pages where the script does', async () => {
    const plain = await pages(null);
    const { pages: copy, warning } = await pages({ ...EMPTY_BOOK, cues: [cue('1', 2), cue('2', script.lines.length - 1, { standby: placeAt(script, 1, 0) })], moves: [{ id: 'm', text: 'Anna sits', at: placeAt(script, 2, 1) }] });
    expect(copy).toHaveLength(plain.pages.length);
    const margin = copy.map((page) => page.filter((i) => i.x > 5.8 * 72).map((i) => i.str));
    expect(margin[0]).toEqual(expect.arrayContaining(['LX 1', 'Look 1', 'Standby LX 2', 'Anna sits']));
    expect(margin[margin.length - 1]).toEqual(expect.arrayContaining(['LX 2', 'Look 2']));
    const size = (from: typeof copy) => from[0].find((i) => i.str.includes('late'))!.size;
    expect(size(copy)).toBeCloseTo(size(plain.pages) * PROMPT_COPY_SCALE, 1);
    expect(warning).toBeUndefined();
  });

  it('marks a place that is a guess, and says so', async () => {
    const rewritten = { ...doc, content: doc.content!.map((n, i) => (i === 2 ? block('dialogue', 'Go home.') : n)) };
    const { pages: copy, warning } = await pages({ ...EMPTY_BOOK, cues: [cue('1', 2)] }, rewritten);
    expect(copy[0].map((i) => i.str)).toContain('LX 1?');
    expect(warning).toContain('1');
  });

  it('prints only the cues of the scenes picked, found in the whole script', async () => {
    const play: JSONContent = { type: 'doc', content: ['1', '2', '3'].flatMap((n) => [
      block('sceneHeading', `SCENE ${n}`), block('action', `Room ${n}.`), block('character', 'TOM'), block('dialogue', 'Yes.'), block('action', `Dark ${n}.`),
    ]) };
    const whole = promptScript(play);
    const at = (number: string, line: number): Cue => ({ ...cue(number, 0), at: placeAt(whole, line, 0) });
    const book = { ...EMPTY_BOOK, cues: [at('1', 1), at('2', 3), at('3', 6), at('4', 8), at('5', 13)] };
    for (const oneScenePerPage of [false, true]) {
      const { pages: copy, warning } = await pages(book, sceneSelectionDocument(withPromptNotes(play, book), { scenes: [1, 2], oneScenePerPage }));
      expect(copy.flat().map((i) => i.str).filter((s) => s.startsWith('LX'))).toEqual(['LX 3', 'LX 4', 'LX 5']);
      expect(warning).toBeUndefined();
    }
    const empty = { ...EMPTY_BOOK, cues: [at('1', 1)] };
    const { pages: none } = await pages(empty, sceneSelectionDocument(withPromptNotes(play, empty), { scenes: [2], oneScenePerPage: false }));
    expect(none.flat().map((i) => i.str).join(' ')).not.toContain('LX');
  });

  it('starts the notes clear of the revision marks', async () => {
    const revised = { ...doc, content: doc.content!.map((n, i) => (i === 2 ? { ...n, attrs: { revised: 'Blue' } } : n)) };
    const book = { ...EMPTY_BOOK, cues: [cue('1', 2)] };
    const x = (page: Array<{ str: string; x: number }>, text: string) => page.find((i) => i.str === text)!.x;
    const [page] = (await pages(book, revised)).pages;
    expect(x(page, 'LX 1')).toBeGreaterThan(x(page, '*') + 7);
    const [plain] = (await pages(book, revised, false)).pages;
    expect(x(plain, 'LX 1')).toBeLessThan(x(page, 'LX 1'));
  });

  it('leaves the script as it was without a cue', async () => {
    expect((await pages(EMPTY_BOOK)).pages).toEqual((await pages(null)).pages);
  });

  it('keeps every cue on a page with a great many', async () => {
    const many = Array.from({ length: 40 }, (_, i) => cue(String(i + 1), 3 + (i % 10), { text: 'A slow fade that takes a long time to say, and then some more words about it' }));
    const { pages: copy } = await pages({ ...EMPTY_BOOK, cues: many });
    expect(copy[0].filter((i) => /^LX \d+$/.test(i.str))).toHaveLength(40);
  });
});

describe('where a word is', () => {
  const line = (text: string, y: number) => ({ text, x: 100, width: text.length * 7, y });
  it('is found on the line and page its paragraph broke to', () => {
    const placements = [
      { srcIndex: 4, sheet: 2, top: 0, bottom: 24, lines: [line('one two', 12), line('three', 24)] },
      { srcIndex: 4, sheet: 3, top: 0, bottom: 12, lines: [line('four five', 12)] },
    ];
    expect(wordSpot({ srcIndex: 4, word: 2, words: 5 }, placements)).toEqual({ sheet: 2, x: 100, width: 35, y: 24 });
    expect(wordSpot({ srcIndex: 4, word: 4, words: 5 }, placements)).toEqual({ sheet: 3, x: 135, width: 28, y: 12 });
    expect(wordSpot({ srcIndex: 9, word: 0, words: 1 }, placements)).toBeNull();
  });
});

it('margin notes keep clear of each other and of the page’s ends', () => {
  expect(spreadDown([10, 12, 95], [10, 10, 10], 0, 100)).toEqual([10, 20, 90]);
  expect(spreadDown([95, 95], [10, 10], 0, 100)).toEqual([80, 90]);
});
