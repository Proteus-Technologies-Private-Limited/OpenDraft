/**
 * @vitest-environment node
 */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { PDFDocument, PDFName, degrees, rgb } from '@cantoo/pdf-lib';
import { stampOriginalPdf } from './pdfWatermark';

const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

async function extractTextPerPage(bytes: Uint8Array, password?: string): Promise<string[]> {
  const loadingTask = pdfjs.getDocument({ data: bytes.slice(), password });
  const doc = await loadingTask.promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '));
  }
  await doc.destroy();
  return pages;
}

async function buildSamplePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  // Page 1: portrait with vector artwork and text
  const p1 = doc.addPage([612, 792]);
  p1.drawRectangle({ x: 40, y: 650, width: 120, height: 60, color: rgb(0.2, 0.4, 0.8) });
  p1.drawText('PAGE ONE ARTWORK', { x: 72, y: 720, size: 12 });

  // Page 2: rotated landscape with CropBox offset
  const p2 = doc.addPage([612, 792]);
  p2.setCropBox(20, 20, 572, 752);
  p2.setRotation(degrees(90));
  p2.drawText('PAGE TWO ROTATED', { x: 100, y: 500, size: 14 });
  return doc.save();
}

describe('stampOriginalPdf', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(['diagonal', 'footer'] as const)('draws a name the PDF font has no letters for as a picture, not as question marks (%s)', async (style) => {
    const drawn: string[] = [];
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => ({ measureText: () => ({ width: 100 }), scale: () => {}, fillText: (text: string) => drawn.push(text) }),
        toDataURL: () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      }),
    });
    const out = await stampOriginalPdf(await buildSamplePdf(), { watermark: { text: 'Анна Петрова', style } });
    expect(drawn).toContain('Анна Петрова');
    const doc = await pdfjs.getDocument({ data: out.slice() }).promise;
    const { fnArray } = await (await doc.getPage(1)).getOperatorList();
    expect(fnArray).toContain(pdfjs.OPS.paintImageXObject);
    expect((await extractTextPerPage(out)).join(' ')).not.toContain('?');
  });

  it('preserves original pages, artwork, dimensions, cropBox, and rotation while stamping diagonal watermark', async () => {
    const src = await buildSamplePdf();
    const out = await stampOriginalPdf(src, {
      watermark: { text: 'CONFIDENTIAL — Jane', style: 'diagonal', opacity: 0.2 },
    });

    const loaded = await PDFDocument.load(out);
    expect(loaded.getPageCount()).toBe(2);
    expect(loaded.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    expect(loaded.getPage(1).getCropBox()).toEqual({ x: 20, y: 20, width: 572, height: 752 });
    expect(loaded.getPage(1).getRotation().angle).toBe(90);

    // Original page 1 content stream (rectangle + text) remains intact alongside the stamped overlay.
    const contents = loaded.getPage(0).node.lookup(PDFName.of('Contents'));
    expect(contents).toBeDefined();

    const text = await extractTextPerPage(out);
    expect(text[0]).toContain('PAGE ONE ARTWORK');
    expect(text[0]).toContain('CONFIDENTIAL — Jane');
    expect(text[1]).toContain('PAGE TWO ROTATED');
    expect(text[1]).toContain('CONFIDENTIAL — Jane');
  });

  it('stamps footer watermarks and applies user password & restrictions', async () => {
    const src = await buildSamplePdf();
    const out = await stampOriginalPdf(src, {
      watermark: { text: 'COPY FOR SAM', style: 'footer', opacity: 0.5 },
      security: { userPassword: 'actor', allowPrinting: false, allowCopying: false },
    });

    await expect(PDFDocument.load(out)).rejects.toThrow(/encrypt/i);
    const unlocked = await PDFDocument.load(out, { password: 'actor' });
    expect(unlocked.getPageCount()).toBe(2);

    const text = await extractTextPerPage(out, 'actor');
    expect(text[0]).toContain('COPY FOR SAM');
    expect(text[1]).toContain('COPY FOR SAM');
  });

  it('re-stamps owner-only restricted PDFs without requiring a password', async () => {
    const base = await PDFDocument.create();
    base.addPage([612, 792]).drawText('Restricted source', { x: 72, y: 700 });
    await base.encrypt({
      ownerPassword: 'owner',
      permissions: { printing: 'highResolution', copying: false },
    });
    const restricted = await base.save();

    const stamped = await stampOriginalPdf(restricted, {
      watermark: { text: 'WATERMARKED', style: 'diagonal', opacity: 0.15 },
    });
    const reloaded = await PDFDocument.load(stamped);
    expect(reloaded.getPageCount()).toBe(1);
    const text = await extractTextPerPage(stamped);
    expect(text[0]).toContain('Restricted source');
    expect(text[0]).toContain('WATERMARKED');
  });
});
