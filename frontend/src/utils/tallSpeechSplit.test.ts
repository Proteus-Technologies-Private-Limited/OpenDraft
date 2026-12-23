/**
 * A speech of many short paragraphs, taller than a whole page.
 *
 * When its name fell in the last few lines of a page, the whole speech moved
 * to the next page and was never turned again: that page held more lines than
 * it has, the editor drew an over-tall sheet, and the PDF drew the rest of the
 * speech below the foot of the paper, where it was lost. These tests move the
 * speech down a line at a time and check every position: nothing is lost,
 * nothing is drawn past the page, every turn is labelled, and the editor and
 * the PDF agree on where each page starts.
 *
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { JSONContent } from '@tiptap/react';

interface Draw { text: string; page: number; y: number }
const draws: Draw[] = [];
let pageCount = 1;
let currentPage = 1;

vi.mock('jspdf', () => {
  class FakeJsPDF {
    outline = { root: { children: [] }, add: () => ({}), objStart: () => {}, makeString: (s: string) => s };
    setDocumentProperties() { return this; }
    viewerPreferences() { return this; }
    setLanguage() { return this; }
    setDisplayMode() { return this; }
    private font = 'courier';
    setFont(font: string) { this.font = font; }
    getFont() { return { fontName: this.font, fontStyle: 'normal' }; }
    addFileToVFS() {}
    addFont() {}
    setFontSize() {}
    setLineWidth() {}
    line() {}
    rect() {}
    addPage() { pageCount++; currentPage = pageCount; }
    setPage(n: number) { currentPage = n; }
    addImage() {}
    getTextWidth(text: string) { return 7.2 * text.length; }
    text(text: string, _x: number, y: number) { draws.push({ text, page: currentPage, y }); }
    output() { return new ArrayBuffer(0); }
  }
  return { default: FakeJsPDF };
});

vi.mock('./fileOps', () => ({ saveFile: vi.fn(async () => true) }));

const { exportPDF } = await import('./pdfExporter');
const { computeBreaks, activeTemplateHints, charsPerLineFor } = await import('../editor/pagination');
const { DEFAULT_PAGE_LAYOUT } = await import('../stores/editorStore');
const { pmDoc } = await import('../test/screenplaySchema');

const block = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });

/** Fourteen paragraphs of four to five lines each: about 80 lines in all. */
const PARAGRAPHS = Array.from({ length: 14 }, (_, k) =>
  `P${String(k + 1).padStart(2, '0')} I kept the letters, every one you wrote and every one you never sent, `
  + 'and I read them on the train and in the kitchen at three in the morning until the paper went soft.');

/** A heading, `fill` one-line actions, then the speech and one action after it. */
function script(fill: number, paragraphs = PARAGRAPHS): JSONContent {
  return {
    type: 'doc',
    content: [
      block('sceneHeading', 'INT. SMALL FLAT - NIGHT'),
      ...Array.from({ length: fill }, (_, k) => block('action', `A${String(k + 1).padStart(2, '0')} The rain has not stopped.`)),
      block('character', 'MEERA'),
      ...paragraphs.map((p) => block('dialogue', p)),
      block('action', 'AFTER She waits.'),
    ],
  };
}

const PAGE_HEIGHT_PT = DEFAULT_PAGE_LAYOUT.pageHeight * 72;
/** The last baseline the text area holds, and one line below it for (MORE). */
const TEXT_FOOT_PT = PAGE_HEIGHT_PT - DEFAULT_PAGE_LAYOUT.bottomMargin;

/** Element index → the page it starts on in the editor, and the lines each page holds. */
function editorLayout(json: JSONContent) {
  const nodes = json.content ?? [];
  const { breaks } = computeBreaks(pmDoc(json), DEFAULT_PAGE_LAYOUT, activeTemplateHints());
  const pages: number[] = new Array(nodes.length).fill(1);
  let page = 1;
  let b = 0;
  for (let i = 0; i < nodes.length; i++) {
    let start = page;
    while (b < breaks.length && breaks[b].nodeIndex === i) {
      page = breaks[b].pageNumber;
      if (!breaks[b].contentOffset) start = page;
      b++;
    }
    pages[i] = start;
  }
  return { pages, breaks };
}

/** The tag that opens an element's text (`A07`, `P03`, `MEERA` …) → element index. */
function tagIndex(json: JSONContent): Map<string, number> {
  const map = new Map<string, number>();
  (json.content ?? []).forEach((n, i) => {
    const text = n.content?.[0]?.text ?? '';
    map.set(text.split(' ')[0], i);
  });
  return map;
}

async function pdfLayout(json: JSONContent) {
  draws.length = 0;
  pageCount = 1;
  currentPage = 1;
  await exportPDF(json, 'Tall speech', DEFAULT_PAGE_LAYOUT);
  const tags = tagIndex(json);
  /** Element index → the page its first line is drawn on. */
  const pages = new Map<number, number>();
  for (const d of draws) {
    const index = tags.get(d.text.trim().split(' ')[0]);
    if (index !== undefined && !pages.has(index)) pages.set(index, d.page);
  }
  return { pages, draws: draws.slice(), pageCount };
}

beforeEach(() => { draws.length = 0; });

describe('a speech taller than a page', () => {
  // From a speech that starts well up page 1 to one that starts on page 2.
  for (let fill = 16; fill <= 34; fill++) {
    it(`turns wherever it starts — ${fill} lines of action before it`, async () => {
      const json = script(fill);
      const editor = editorLayout(json);
      const pdf = await pdfLayout(json);

      // No page of the editor holds more lines than it has.
      for (const brk of editor.breaks) expect(brk.linesOnPage).toBeLessThanOrEqual(54);

      // Every paragraph is printed, on a page, inside the paper.
      for (let k = 1; k <= PARAGRAPHS.length; k++) {
        const tag = `P${String(k).padStart(2, '0')}`;
        const drawn = pdf.draws.filter((d) => d.text.trim().startsWith(tag));
        expect(drawn.length, `${tag} printed`).toBe(1);
      }
      for (const d of pdf.draws) {
        // (MORE) may sit on the first line of the bottom margin; nothing else may.
        const foot = d.text.trim() === '(MORE)' ? TEXT_FOOT_PT + 12 : TEXT_FOOT_PT;
        expect(d.y, `"${d.text}" on page ${d.page}`).toBeLessThanOrEqual(foot + 0.01);
      }

      // Every page that ends inside the speech says (MORE), and the next opens with CONT'D.
      const splits = editor.breaks.filter((b) => b.isDialogueSplit);
      expect(splits.length).toBeGreaterThan(0);
      for (const brk of splits) {
        expect(pdf.draws.some((d) => d.page === brk.pageNumber - 1 && d.text.trim() === '(MORE)'),
          `(MORE) on page ${brk.pageNumber - 1}`).toBe(true);
        expect(pdf.draws.some((d) => d.page === brk.pageNumber && /MEERA \(CONT'D\)/.test(d.text)),
          `CONT'D on page ${brk.pageNumber}`).toBe(true);
      }

      // The editor and the PDF start every element on the same page.
      for (const [index, page] of pdf.pages) expect(page, `element ${index}`).toBe(editor.pages[index]);
      expect(pdf.pageCount).toBe(Math.max(...editor.pages));
    });
  }

  it('opens no empty page when a tall speech at the top of a page has nowhere to turn', async () => {
    // A 53-line paragraph and then a one-line one: 56 lines with the name and
    // the space between them, so taller than the page — but a turn after the
    // first paragraph would carry a single line over, which Final Draft's
    // two-lines-a-side rule does not allow. The speech has to stay together.
    const cpl = charsPerLineFor(activeTemplateHints(), 'dialogue', 'dialogue', 1);
    const wordsPerLine = Math.floor((cpl + 1) / 5);
    const words = Array.from({ length: 53 * wordsPerLine - 1 }, () => 'word');
    const json: JSONContent = {
      type: 'doc',
      content: [
        block('character', 'MEERA'),
        block('dialogue', ['P01', ...words].join(' ')),
        block('dialogue', 'P02 Go.'),
        block('action', 'AFTER She waits.'),
      ],
    };
    const editor = editorLayout(json);
    const pdf = await pdfLayout(json);
    expect(editor.breaks.some((b) => b.isDialogueSplit)).toBe(false);
    // MEERA opens page 1 in both, and no page is left blank in front of her.
    expect(editor.pages[0]).toBe(1);
    expect(pdf.pages.get(0)).toBe(1);
    for (const [index, page] of pdf.pages) expect(page, `element ${index}`).toBe(editor.pages[index]);
  });
});
