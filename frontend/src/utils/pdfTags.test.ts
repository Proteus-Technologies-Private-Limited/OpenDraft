/**
 * The storyboard PDF is tagged: pdf.js reads back its structure tree, with
 * each frame a figure carrying its alt text, and decorative frames left out.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

const { storyboardToPdf } = await import('./storyboardPdf');
const { pdfUnicodeString } = await import('./pdfTags');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

// A 1×1 red PNG.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

interface StructNode { role?: string; alt?: string; children?: StructNode[] }

const flatten = (node: StructNode | null): StructNode[] =>
  node ? [node, ...(node.children ?? []).flatMap((c) => flatten(c))] : [];

describe('tagged storyboard PDF', () => {
  it('reads as headings, figures with their alt text, and captions; decorative frames and page numbers are not read', async () => {
    const frame = (id: string, extra: Record<string, unknown>) => ({ id, assetId: id, projectId: 'p', filename: null, caption: '', ...extra });
    const bytes = await storyboardToPdf(
      [{
        pos: 0, heading: 'INT. KITCHEN - NIGHT', number: '1',
        frames: [
          frame('a', { alt: 'Maya at the sink, back to the door', caption: 'Wide' }),
          frame('b', { decorative: true }),
          frame('c', { caption: 'Close on the kettle' }),
          frame('d', { alt: 'Схема кухни' }),
        ],
        shots: [],
      }],
      'Harbour Lights',
      { title: 'Storyboard', frame: (n) => `Frame ${n}`, missing: 'Missing', page: (n, t) => `${n}/${t}` },
      { load: async () => ({ dataUrl: PNG, width: 1, height: 1 }), language: 'en' },
    );
    const pdf = await pdfjs.getDocument({ data: bytes, useSystemFonts: false, isEvalSupported: false }).promise;
    expect((await pdf.getMarkInfo())?.Marked).toBe(true);
    const tree = flatten(await (await pdf.getPage(1)).getStructTree() as StructNode);
    const roles = tree.map((n) => n.role).filter(Boolean);
    expect(roles).toEqual(expect.arrayContaining(['Document', 'H1', 'H2', 'Figure', 'Caption']));
    expect(tree.filter((n) => n.role === 'Figure').map((n) => n.alt)).toEqual([
      'Maya at the sink, back to the door',
      // Not described: the caption stands in, rather than nothing.
      'Close on the kettle',
      'Схема кухни',
    ]);
    const { info } = await pdf.getMetadata() as unknown as { info: Record<string, unknown> };
    expect(info.Title).toBe('Storyboard — Harbour Lights');
    expect(info.Language).toBe('en');
  });

  it('writes text for the file as UTF-16 with its byte-order mark', () => {
    expect(pdfUnicodeString('Aé')).toBe('<FEFF004100E9>');
  });
});
