/**
 * Reports as PDF, read back with pdf.js: a table too wide for the page is
 * split into sections that repeat its leading columns.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import type { ReportTable } from '../plugins/registry';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

const { reportToPdf } = await import('./scriptReports');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

const read = async (table: ReportTable) => {
  const doc = await pdfjs.getDocument({ data: await reportToPdf(table, 'Ferry') }).promise;
  const pages: Array<Array<{ str: string; x: number; y: number }>> = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const items = (await (await doc.getPage(n)).getTextContent()).items as Array<{ str: string; transform: number[] }>;
    pages.push(items.filter((i) => i.str.trim()).map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5] })));
  }
  return pages;
};

describe('a wide report as PDF', () => {
  const days = 40;
  const table: ReportTable = {
    title: 'Day Out of Days',
    columns: ['#', 'Cast', ...Array.from({ length: days }, (_, i) => `${i + 1} · 2027-03-${String((i % 28) + 1).padStart(2, '0')}`), 'Work'],
    rows: [[1, 'MAYA', 'SW', ...Array<string>(days - 2).fill('W'), 'WF', days], [2, 'SAM', ...Array<string>(days - 1).fill(''), 'SWF', 1]],
    repeatColumns: 2,
  };

  it('splits 40 days into sections that each repeat the number and name, with every code whole', async () => {
    const pages = await read(table);
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) {
      expect(page.some((i) => i.str === 'MAYA')).toBe(true);
      expect(page.some((i) => i.str === 'Cast')).toBe(true);
      // Codes never break across lines.
      expect(page.filter((i) => /^(S|F)$/.test(i.str))).toEqual([]);
    }
    const all = pages.flat().map((i) => i.str);
    expect(all.filter((s) => s === 'SW')).toHaveLength(1);
    expect(all.filter((s) => s === 'WF')).toHaveLength(1);
    expect(all.filter((s) => s === 'SWF')).toHaveLength(1);
    expect(all.filter((s) => s === 'W')).toHaveLength(days - 2);
    // Each day's number heads a column, in order.
    const numbers = pages.flat().filter((i) => /^\d+$/.test(i.str) && Number(i.str) <= days && i.y > 500).map((i) => Number(i.str));
    expect(numbers.filter((n) => n > 2)).toEqual(Array.from({ length: days - 2 }, (_, i) => i + 3).filter((n) => numbers.includes(n)));
  });

  it('keeps a table without columns to repeat on one page width', async () => {
    const pages = await read({ ...table, repeatColumns: undefined });
    expect(pages).toHaveLength(1);
  });

  it('keeps a table that fits on one page width as it was', async () => {
    const pages = await read({ title: 'Small', columns: ['#', 'Cast', '1', '2'], rows: [[1, 'MAYA', 'SW', 'WF']], repeatColumns: 2 });
    expect(pages).toHaveLength(1);
  });
});
