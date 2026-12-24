/**
 * Page colours through the real exporter: the text of a Midnight PDF is light.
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

const { renderPDF } = await import('./pdfExporter');
const { DEFAULT_PAGE_LAYOUT } = await import('../stores/editorStore');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

const T = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });
const script: JSONContent = {
  type: 'doc',
  content: [T('sceneHeading', 'INT. HARBOUR - NIGHT'), T('action', 'Rain on the water.'), T('character', 'ANNA'), T('dialogue', 'We go now.')],
};

/** The fill colour in force each time text is drawn on page 1, as 0–255 RGB. */
async function textColours(bytes: Uint8Array): Promise<number[][]> {
  const pdf = await pdfjs.getDocument({ data: bytes, useSystemFonts: false, disableFontFace: true }).promise;
  const page = await pdf.getPage(1);
  const ops = await page.getOperatorList();
  const out: number[][] = [];
  let fill = [0, 0, 0];
  const stack: number[][] = [];
  ops.fnArray.forEach((fn, i) => {
    const args = ops.argsArray[i] as unknown[];
    if (fn === pdfjs.OPS.save) stack.push(fill);
    else if (fn === pdfjs.OPS.restore) fill = stack.pop() ?? fill;
    else if (fn === pdfjs.OPS.setFillRGBColor) fill = hexOrRgb(args);
    else if (fn === pdfjs.OPS.showText) out.push(fill);
  });
  return out;
}

function hexOrRgb(args: unknown[]): number[] {
  const v = args[0];
  if (typeof v === 'string' && v.startsWith('#')) return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16));
  return (args as number[]).slice(0, 3).map((n) => Math.round(n));
}

describe('page colours in an exported PDF', () => {
  it('draws every line of text in the light ink on Midnight, and in black on white paper', async () => {
    const midnight = await renderPDF(script, 'Test', DEFAULT_PAGE_LAYOUT, { pageColors: 'midnight', pageNumbers: false });
    const colours = await textColours(midnight.bytes);
    expect(colours.length).toBeGreaterThanOrEqual(4);
    for (const c of colours) expect(Math.min(...c)).toBeGreaterThan(200);

    const paper = await renderPDF(script, 'Test', DEFAULT_PAGE_LAYOUT, { pageNumbers: false });
    for (const c of await textColours(paper.bytes)) expect(Math.max(...c)).toBeLessThan(40);
  });
});
