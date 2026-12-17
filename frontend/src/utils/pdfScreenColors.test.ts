import { describe, expect, it } from 'vitest';
import type { jsPDF } from 'jspdf';
import { applyPdfPageColors, isPdfPageColors, recolour, recolourOps } from './pdfScreenColors';

const palette = { paper: [0.1, 0.1, 0.1] as [number, number, number], ink: [0.9, 0.9, 0.9] as [number, number, number] };
const box = { bottomLeftX: 0, bottomLeftY: 0, topRightX: 612, topRightY: 792 };

describe('recolourOps', () => {
  it('draws the paper first and turns black ink and white boxes onto the page colors', () => {
    const out = recolourOps(['BT', '0 g', '(Hi) Tj', 'ET', '0. G', '1 g', '72 652 10 -10 re', 'f'], palette, box);
    expect(out[0]).toBe('q 0.1 0.1 0.1 rg 0 0 612 792 re f Q');
    expect(out.slice(1)).toEqual(['BT', '0.9 0.9 0.9 rg', '(Hi) Tj', 'ET', '0.9 0.9 0.9 RG', '0.1 0.1 0.1 rg', '72 652 10 -10 re', 'f']);
  });

  it('lightens dark coloured text but keeps bright colours', () => {
    const out = recolourOps(['BT', '0. 0. 0.5 rg', 'ET', 'BT', '1. 0.8 0. rg', 'ET'], palette, box);
    expect(out[2]).toBe('0.5 0.5 0.75 rg');
    expect(out[5]).toBe('1 0.8 0 rg');
  });

  it('darkens pale fills such as highlights so light text stays readable', () => {
    const [r, g, b] = recolour([1, 1, 0.6], palette, false);
    expect(Math.max(r, g, b)).toBeLessThan(0.5);
    expect(recolour([0.8, 0.1, 0.1], palette, false)).toEqual([0.8, 0.1, 0.1]);
  });

  it('leaves other operators alone', () => {
    expect(recolourOps(['0.200025 w', '72. 662. m', 'S'], palette, box).slice(1)).toEqual(['0.200025 w', '72. 662. m', 'S']);
  });
});

describe('applyPdfPageColors', () => {
  it('changes nothing for paper, and gives every page a background otherwise', () => {
    const mediaBox = { bottomLeftX: 0, bottomLeftY: 0, topRightX: 612, topRightY: 792 };
    const pages: Array<string[] | null> = [null, ['BT', '0 g', '(One) Tj', 'ET'], ['BT', '0 g', '(Two) Tj', 'ET']];
    const pdf = { internal: { pages, getPageInfo: () => ({ pageContext: { mediaBox } }) } } as unknown as jsPDF;
    const before = pages.map((p) => (p ? [...p] : p));
    applyPdfPageColors(pdf, 'paper');
    expect(pages).toEqual(before);
    applyPdfPageColors(pdf, 'midnight');
    expect(pages[1]![0]).toBe('q 0.169 0.176 0.192 rg 0 0 612 792 re f Q');
    expect(pages[2]![0]).toMatch(/re f Q$/);
    expect(pages[1]![2]).toBe('0.89 0.89 0.89 rg');
  });

  it('knows its values', () => {
    expect(['paper', 'dark-pages', 'midnight'].every(isPdfPageColors)).toBe(true);
    expect(isPdfPageColors('sepia')).toBe(false);
  });
});
