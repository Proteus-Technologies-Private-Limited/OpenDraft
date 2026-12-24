/**
 * The print rules on hand-made pages, and the reader on real PDFs: ones this
 * test writes with a known fault, and the app's own book export.
 *
 * @vitest-environment node
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { jsPDF as JsPDFType } from 'jspdf';
import {
  checkPrintPdf, guessBleed, kdpGutter, pageRanges, readPrintPdf, trimOf,
  type BleedMode, type Box, type PrintFindingId, type PrintPage, type PrintPdf, type PrintService,
} from './printCheck';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}
const { default: JsPDF } = await import('jspdf');

const PT = 72;
const box = (left: number, top: number, right: number, bottom: number): Box =>
  ({ left: left * PT, top: top * PT, right: right * PT, bottom: bottom * PT });
const page = (over: Partial<PrintPage> = {}, width = 6, height = 9): PrintPage =>
  ({ width: width * PT, height: height * PT, text: box(1, 1, width - 1, height - 1), art: [], dpi: null, ...over });
const book = (pages: PrintPage[], over: Partial<PrintPdf> = {}): PrintPdf =>
  ({ pages, missingFonts: [], locked: false, rightToLeft: false, ...over });
const filled = (count: number, over: Partial<PrintPage> = {}) => Array.from({ length: count }, () => page(over));
const find = (pdf: PrintPdf, id: PrintFindingId, service: PrintService = 'kdp', bleed: BleedMode = 'none') =>
  checkPrintPdf(pdf, service, bleed).find((f) => f.id === id);
const faults = (pdf: PrintPdf, service: PrintService = 'kdp', bleed: BleedMode = 'none') =>
  checkPrintPdf(pdf, service, bleed).filter((f) => f.level !== 'ok').map((f) => f.id);

describe('checkPrintPdf', () => {
  it('asks for a wider spine margin as the book gets longer', () => {
    expect([24, 150, 151, 300, 301, 500, 501, 700, 701, 828].map(kdpGutter))
      .toEqual([0.375, 0.375, 0.5, 0.5, 0.625, 0.625, 0.75, 0.75, 0.875, 0.875]);
    // The same page is fine in a 150-page book and too tight in a 152-page one.
    const pages = (n: number) => filled(n, { text: box(0.45, 1, 5.55, 8) });
    expect(faults(book(pages(150)))).toEqual([]);
    expect(find(book(pages(152)), 'gutter')).toMatchObject({ level: 'fix', values: { found: expect.closeTo(0.45), needed: 0.5 } });
  });

  it('looks for the spine on the left of odd pages, or on the right in a right-to-left book', () => {
    const pages = filled(24);
    pages[2] = page({ text: box(0.3, 1, 5, 8) });
    pages[3] = page({ text: box(0.3, 1, 5, 8) });
    expect(find(book(pages), 'gutter')?.pages).toEqual([3]);
    expect(find(book(pages, { rightToLeft: true }), 'gutter')?.pages).toEqual([4]);
  });

  it('refuses narrow margins for KDP and only advises against them for IngramSpark', () => {
    const pages = filled(24, { text: box(0.45, 0.4, 5.55, 8.6) });
    expect(faults(book(pages))).toEqual([]);
    expect(find(book(pages), 'margin', 'ingramSpark')).toMatchObject({ level: 'advice', values: { needed: 0.5 } });
    expect(find(book(filled(24, { text: box(1, 1, 5, 8.8) })), 'margin')?.level).toBe('fix');
  });

  it('wants bleed on the page when artwork runs to its edge', () => {
    const pages = filled(24);
    pages[4] = page({ art: [box(0, 0, 6, 9)] });
    expect(find(book(pages), 'bleedMissing')).toMatchObject({ level: 'fix', pages: [5], values: { width: 6.125, height: 9.25 } });
  });

  it('takes artwork that fills the bleed, and not artwork that stops inside it', () => {
    const at = (art: Box) => {
      const pages = Array.from({ length: 24 }, () => page({}, 6.125, 9.25));
      pages[0] = page({ art: [art] }, 6.125, 9.25);
      return book(pages);
    };
    expect(faults(at(box(0, 0, 6.125, 9.25)), 'kdp', 'outer')).toEqual([]);
    expect(find(at(box(1, 1, 6.06, 5)), 'bleedShort', 'kdp', 'outer')?.pages).toEqual([1]);
    // The same page read as having no bleed: the art is short of the edge, but in the margin.
    expect(faults(at(box(1, 1, 6.06, 5)))).toEqual(['margin']);
  });

  it('measures margins from the trim line, not from the bleed', () => {
    const pages = Array.from({ length: 24 }, (_, i) =>
      page({ text: i % 2 ? box(0.3, 1, 5, 8) : box(1, 1, 5.825, 8) }, 6.125, 9.25));
    expect(find(book(pages), 'margin', 'kdp', 'outer')?.values.found).toBeCloseTo(0.175);
  });

  it('reports page count, page size, resolution, fonts and protection', () => {
    const pages = [...filled(10, { dpi: 300 }), page({ dpi: 149.6 }, 5, 8)];
    const pdf = book(pages, { missingFonts: ['Helvetica'], locked: true });
    expect(faults(pdf)).toEqual(['locked', 'pageCount', 'mixedSizes', 'fonts', 'resolution']);
    expect(find(pdf, 'resolution')).toMatchObject({ level: 'advice', pages: [11], values: { dpi: 150 } });
    expect(find(book(filled(20)), 'pageCount')).toBeTruthy();
    expect(find(book(filled(20)), 'pageCount', 'ingramSpark')).toBeUndefined();
  });

  it('checks a drawing made of very many shapes', () => {
    const pages = filled(24);
    pages[2] = page({ art: Array.from({ length: 200_000 }, (_, i) => box(0.3 + (i % 100) / 1000, 2, 1, 3)) });
    expect(find(book(pages), 'gutter')).toMatchObject({ pages: [3], values: { found: expect.closeTo(0.3) } });
  });

  it('tells bleed from the page size', () => {
    const size = (w: number, h: number) => ({ width: w * PT, height: h * PT });
    expect(guessBleed(size(6, 9))).toBe('none');
    expect(guessBleed(size(6.125, 9.25))).toBe('outer');
    expect(guessBleed(size(6.25, 9.25))).toBe('all');
    expect(guessBleed(size(6.3, 9.9))).toBe('none');
    expect(trimOf(size(6.125, 9.25), 'outer')).toEqual({ width: 6, height: 9 });
  });

  it('writes pages as ranges', () => {
    expect(pageRanges([1, 2, 3, 7, 9, 10])).toBe('1–3, 7, 9–10');
    expect(pageRanges([1, 3, 5], 2)).toBe('1, 3…');
  });
});

describe('readPrintPdf', () => {
  /** A solid grey picture of the given size, as a PNG jsPDF can place. */
  const picture = async (width: number, height: number) => {
    const { deflateSync, crc32 } = await import('node:zlib');
    const chunk = (type: string, data: Buffer) => {
      const body = Buffer.concat([Buffer.from(type), data]);
      const out = Buffer.alloc(body.length + 8);
      out.writeUInt32BE(data.length, 0);
      body.copy(out, 4);
      out.writeUInt32BE(crc32(body), body.length + 4);
      return out;
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(width, 0);
    head.writeUInt32BE(height, 4);
    head[8] = 8;
    const rows = Buffer.alloc((width + 1) * height, 128);
    for (let y = 0; y < height; y++) rows[y * (width + 1)] = 0;
    return new Uint8Array(Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0)),
    ]));
  };
  const make = (options: object = {}) => new JsPDF({ unit: 'in', format: [6, 9], ...options });
  const read = (pdf: JsPDFType) => readPrintPdf(pdf.output('arraybuffer'));

  it('measures the resolution pictures print at, whatever they are scaled or turned to', async () => {
    const pdf = make();
    const png = await picture(300, 600);
    pdf.addImage(png, 'PNG', 1, 1, 1, 2);
    pdf.addPage();
    pdf.addImage(png, 'PNG', 1, 1, 2, 4);
    pdf.addPage();
    pdf.addImage(png, 'PNG', 2, 5, 1, 2, undefined, undefined, 30);
    const { pages } = await read(pdf);
    expect(pages.map((p) => Math.round(p.dpi!))).toEqual([300, 150, 300]);
  });

  it('finds where text and shapes sit, leaving out white backgrounds and what a clip hides', async () => {
    const pdf = make();
    pdf.setFillColor(255, 255, 255);
    pdf.rect(0, 0, 6, 9, 'F');
    pdf.setFontSize(12);
    pdf.text('Words', 0.4, 2);
    pdf.addPage();
    pdf.setFillColor(200, 0, 0);
    pdf.rect(0, 0, 6, 3, 'F');
    pdf.addPage();
    pdf.saveGraphicsState();
    pdf.rect(2, 2, 2, 2, null);
    pdf.clip();
    pdf.discardPath();
    pdf.rect(0, 0, 6, 9, 'F');
    pdf.restoreGraphicsState();
    const { pages } = await read(pdf);
    expect(pages[0].art).toEqual([]);
    expect(pages[0].text!.left / PT).toBeCloseTo(0.4, 2);
    expect(pages[0].text!.bottom / PT).toBeCloseTo(2, 2);
    expect(pages[1].art).toHaveLength(1);
    expect(pages[1].art[0].bottom / PT).toBeCloseTo(3, 2);
    expect(pages[2].art).toEqual([]);
  });

  /** A PDF written by hand: a form, twice the size of its page and cropped by its box, then a full-width band. */
  const cropped = (group: string) => {
    const stream = (dict: string, body: string) => `<< ${dict} /Length ${body.length} >>\nstream\n${body}\nendstream`;
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 432 648] /Contents 4 0 R /Resources << /XObject << /F 5 0 R >> >> >>',
      stream('', 'q 2 0 0 2 0 0 cm /F Do Q 1 0 0 rg 0 0 432 100 re f'),
      stream(`/Type /XObject /Subtype /Form /BBox [0 0 50 50] /Matrix [1 0 0 1 60 100] ${group}`, '0 0 1 rg -500 -500 2000 2000 re f'),
    ];
    let out = '%PDF-1.4\n';
    const offsets = objects.map((body, i) => {
      const at = out.length;
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
      return at;
    });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`;
    out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return new TextEncoder().encode(out).buffer as ArrayBuffer;
  };

  it('crops a figure to its box, with or without a transparency group, and nothing after it', async () => {
    for (const group of ['', '/Group << /S /Transparency >>']) {
      const { pages } = await readPrintPdf(cropped(group));
      // The figure sits well inside the page; only the band reaches an edge.
      expect(pages[0].art).toEqual([{ left: 0, top: 548, right: 432, bottom: 648 }]);
    }
  });

  it('names fonts that are not in the file, and only ones that are used', async () => {
    const pdf = make();
    pdf.setFont('helvetica', 'normal');
    pdf.text('Not embedded', 1, 1);
    expect((await read(pdf)).missingFonts).toEqual(['Helvetica']);
  });

  it('notices a file with restrictions', async () => {
    expect((await read(make())).locked).toBe(false);
    expect((await read(make({ encryption: { ownerPassword: 'x', userPermissions: ['print'] } }))).locked).toBe(true);
  });

  it('stops when told to', async () => {
    const run = new AbortController();
    run.abort();
    await expect(readPrintPdf(make().output('arraybuffer'), { signal: run.signal })).rejects.toThrow();
  });

  describe("the app's own print PDF", () => {
    const realFetch = globalThis.fetch;
    beforeAll(() => {
      globalThis.fetch = (async (url: string) =>
        new Response(readFileSync(join(__dirname, '../../public/fonts', String(url).replace(/^\/fonts\//, ''))))) as unknown as typeof fetch;
    });
    afterAll(() => { globalThis.fetch = realFetch; });

    it('passes for both services at every trim size', async () => {
      const { bookToPdf, TRIM_SIZES } = await import('./bookPdf');
      const run = (text: string) => [{ text, bold: false, italic: false, underline: false, strike: false, isBreak: false }];
      const sections = Array.from({ length: 12 }, (_, i) => ({
        kind: 'chapter' as const, title: `Chapter ${i + 1}`,
        blocks: Array.from({ length: 12 }, () => ({ kind: 'paragraph' as const, runs: run('The lighthouse had not gone dark in twenty years. '.repeat(8)) })),
      }));
      for (const trim of TRIM_SIZES) {
        const bytes = await bookToPdf({ title: 'The Lamp', author: 'Ada Wren', sections }, {
          trim, rectoChapters: true, language: 'en',
          layout: { chapterStyle: 'modern', ornament: 'rule', dropCaps: true, contents: true },
          matter: { copyright: 'Copyright © 2026 Ada Wren', dedication: 'For the keepers', aboutAuthor: 'Ada Wren lives by the sea.' },
          labels: { contents: 'Contents', aboutAuthor: 'About the Author' },
        });
        const pdf = await readPrintPdf(bytes.buffer as ArrayBuffer);
        const bleed = guessBleed(pdf.pages[0]);
        expect(bleed).toBe('none');
        expect(faults(pdf, 'kdp', bleed)).toEqual([]);
        expect(faults(pdf, 'ingramSpark', bleed)).toEqual([]);
      }
    }, 60_000);

    it('moves the text away from the spine once the book passes 700 pages', async () => {
      const { layoutBook, TRIM_SIZES } = await import('./bookPdf');
      const layout = (chapters: number) => layoutBook({
        title: 'T', author: 'A',
        sections: Array.from({ length: chapters }, () => ({
          kind: 'chapter' as const, title: '',
          blocks: [{ kind: 'paragraph' as const, runs: [{ text: 'word', bold: false, italic: false, underline: false, strike: false, isBreak: false }] }],
        })),
      }, {
        trim: TRIM_SIZES[0], rectoChapters: true, language: null,
        layout: { chapterStyle: 'classic', ornament: 'blank', dropCaps: false, contents: false },
        matter: { copyright: '', dedication: '', aboutAuthor: '' }, labels: { contents: '', aboutAuthor: '' },
      }, (text, size) => text.length * size * 0.45);
      const spine = (chapters: number) => {
        const { pages, bodyStart } = layout(chapters);
        const op = pages[bodyStart].ops[0];
        return op.t === 'text' ? op.x / PT : NaN;
      };
      expect(spine(100)).toBeCloseTo(0.75);
      expect(spine(360)).toBeCloseTo(0.875);
    });
  });
});
