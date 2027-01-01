/**
 * Reports as PDF, read back with pdf.js: a table too wide for the page is
 * split into sections that repeat its leading columns.
 *
 * @vitest-environment node
 */
import { describe, it, expect, vi } from 'vitest';
import type { ReportTable } from '../plugins/registry';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

// A 1×1 PNG for every picture, except one whose file is gone, as a missing frame's is.
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
vi.mock('./imageAsset', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./imageAsset')>()),
  loadImageData: async (url: string) => (url.includes('gone') ? null : { dataUrl: PIXEL, width: 1, height: 1 }),
}));

const { reportToPdf } = await import('./scriptReports');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

const read = async (table: ReportTable | ReportTable[]) => {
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

  it('makes room for a long value far down the table', async () => {
    const wide = 'Takes the lamp down the stairs and out to the harbour';
    const long = 'The Lighthouse Keeper of Saint Andrew';
    const rows = Array.from({ length: 260 }, (_, i) => [i + 1, i === 240 ? long : 'MAYA', wide, wide]);
    const all = (await read({ title: 'Cast', columns: ['#', 'Name', 'Work', 'Notes'], rows })).flat().map((i) => i.str);
    expect(all).toContain(long);
  });

  it('ignores a negative or fractional number of columns to repeat', async () => {
    const plain = await read({ ...table, repeatColumns: undefined });
    expect(await read({ ...table, repeatColumns: -2 })).toEqual(plain);
    expect(await read({ ...table, repeatColumns: 0.5 })).toEqual(plain);
  });

  it('gives repeated columns at most a third of the page, so wide ones do not split the days a page each', async () => {
    const long = 'A NAME LONG ENOUGH TO TAKE A GREAT DEAL OF THE PAGE WIDTH';
    const pages = await read({ ...table, columns: [long, long, ...table.columns.slice(2)], rows: table.rows.map((r) => [long, long, ...r.slice(2)]) });
    expect(pages.length).toBeLessThanOrEqual((await read(table)).length + 1);
  });

  it('keeps a table that fits on one page width as it was', async () => {
    const pages = await read({ title: 'Small', columns: ['#', 'Cast', '1', '2'], rows: [[1, 'MAYA', 'SW', 'WF']], repeatColumns: 2 });
    expect(pages).toHaveLength(1);
  });
});

describe('a report that repeats no columns', () => {
  it('is laid out exactly as before, its headers on one line', async () => {
    const [page] = await read({
      title: 'Cast Report',
      columns: ['Character', 'Role', 'Gender', 'Age', 'Speaking Scenes', 'Silent Scenes', 'Silent In', 'Description'],
      rows: [['MAYA', 'Lead', 'Female', '30s', 12, 3, '4, 9, 15', 'A ferry captain who has never left the harbour'], ['SAM', 'Supporting', 'Male', '20s', 5, 0, '', 'Her deckhand']],
    });
    // Where the columns stood before tables could repeat columns.
    const header = page.filter((i) => Math.round(i.y * 100) / 100 === 528.5).map((i) => [i.str, Math.round(i.x * 100) / 100]);
    expect(header).toEqual([
      ['Character', 39], ['Role', 100.46], ['Gender', 167.14], ['Age', 218.52],
      ['Speaking Scenes', 269.91], ['Silent Scenes', 372.13], ['Silent In', 454.34], ['Description', 506.46],
    ]);
  });
});

describe('a report that shares out its columns', () => {
  it('sets each column where its share puts it, however long the text beside it', async () => {
    const prose = 'What matters is that she never says it out loud. '.repeat(12);
    const [page] = await read({ title: 'Tone', columns: ['Scene', 'Matters', 'Tone'], rows: [['1', prose, prose]], columnShares: [10, 45, 45] });
    // 720 points of width from a 36-point margin, with 3 of padding.
    expect(page.filter((i) => ['Scene', 'Matters', 'Tone'].includes(i.str) && i.y < 540).map((i) => Math.round(i.x))).toEqual([39, 111, 435]);
  });
});

describe('several tables as one PDF', () => {
  it('puts short tables one under another on a page, the script title only on the first', async () => {
    const table = (title: string): ReportTable => ({ title, columns: ['Scene', 'Set'], rows: [['1', 'INT. KITCHEN']] });
    const pages = await read([table('Call Sheet: Day 1'), table('Cast'), table('Locations')]);
    expect(pages).toHaveLength(1);
    const y = (s: string) => pages[0].find((i) => i.str === s)!.y;
    expect(y('Call Sheet: Day 1')).toBeGreaterThan(y('Cast'));
    expect(y('Cast')).toBeGreaterThan(y('Locations'));
    expect(pages[0].filter((i) => i.str.includes('Ferry'))).toHaveLength(1);
  });
});

describe('long rows and empty tables as PDF', () => {
  it('carries a row taller than a page over onto the next', async () => {
    const note = Array.from({ length: 120 }, (_, i) => `Line ${i + 1} of the note`).join('\n');
    const pages = await read({ title: 'Notes', columns: ['Note'], rows: [[note]] });
    expect(pages.length).toBeGreaterThan(1);
    const text = pages.flat().map((i) => i.str);
    expect(text).toContain('Line 1 of the note');
    expect(text).toContain('Line 120 of the note');
  });

  it('starts the next table below "Nothing to report."', async () => {
    const [page] = await read([{ title: 'Empty', columns: ['A'], rows: [] }, { title: 'Next', columns: ['B'], rows: [['b']] }]);
    const nothing = page.find((i) => i.str.includes('Nothing'))!;
    const next = page.find((i) => i.str === 'Next')!;
    expect(nothing.y - next.y).toBeGreaterThan(28);
  });
});

describe('a report with a picture for each row', () => {
  const rows = Array.from({ length: 40 }, (_, i) => [i + 1, `Shot ${i + 1}`]);
  const table: ReportTable = { title: 'Shot List', columns: ['#', 'Description'], rows };

  it('moves the text past the picture column, and gives each picture row its height', async () => {
    const plain = await read(table);
    const pictured = await read({ ...table, rowImages: rows.map(() => 'data:image/png;base64,AAAA') });
    const x = (pages: typeof plain) => pages[0].find((i) => i.str === '#')!.x;
    expect(x(pictured)).toBeGreaterThan(x(plain) + 80);
    expect(pictured.length).toBeGreaterThan(plain.length);
    const all = pictured.flat().map((i) => i.str);
    for (let n = 1; n <= 40; n++) expect(all).toContain(`Shot ${n}`);
  });

  it('gives a row whose picture is gone only the height of its text', async () => {
    const plain = await read(table);
    const gone = await read({ ...table, rowImages: rows.map(() => 'https://example.test/gone.png') });
    expect(gone.length).toBe(plain.length);
  });
});

describe('a report PDF for screen readers', () => {
  interface StructNode { role?: string; children?: StructNode[] }
  const flatten = (node: StructNode | null): StructNode[] => (node ? [node, ...(node.children ?? []).flatMap(flatten)] : []);

  it('is a heading and a table with column headers, its header read once however many pages it runs to', async () => {
    const rows = Array.from({ length: 80 }, (_, i) => [i + 1, `SCENE ${i + 1}`]);
    const bytes = await reportToPdf({ title: 'Scenes', columns: ['#', 'Heading'], rows }, 'Ferry', 'en', true);
    if (process.env.OPENDRAFT_PDF_OUT) (await import('node:fs')).writeFileSync(`${process.env.OPENDRAFT_PDF_OUT}/report.pdf`, bytes);
    const doc = await pdfjs.getDocument({ data: bytes }).promise;
    expect(doc.numPages).toBeGreaterThan(1);
    const tree = flatten(await (await doc.getPage(1)).getStructTree() as StructNode).map((n) => n.role).filter(Boolean);
    expect(tree.slice(0, 5)).toEqual(['Root', 'Document', 'H1', 'P', 'Table']);
    expect(tree.filter((r) => r === 'TH')).toHaveLength(2);
    expect(tree.filter((r) => r === 'TR')).toHaveLength(81);
    expect(tree.filter((r) => r === 'TD')).toHaveLength(160);
    const { info } = await doc.getMetadata() as unknown as { info: Record<string, unknown> };
    expect(info.Title).toBe('Scenes — Ferry');
  });
});

describe('a report with a long summary as PDF', () => {
  const long = (words: number) => Array.from({ length: words }, (_, i) => `Warning ${i + 1} (Scene ${i + 1})`).join('; ');
  const note = (lines: number) => Array.from({ length: lines }, (_, i) => `line ${i + 1}`).join('\n');
  const table = (summary: string, lines: number): ReportTable => ({ title: 'Content', summary, columns: ['Scene', 'Comment'], rows: [['1', note(lines)], ['2', 'last']] });
  const text = (page: Array<{ str: string }>) => page.map((i) => i.str).join(' ');

  it('ends for rows up to and past a page tall, with every line of the row and all of the summary printed', async () => {
    for (const lines of [38, 40, 42, 44, 45, 46, 60]) {
      const pages = await read(table(long(60), lines));
      expect(pages.length).toBeLessThan(5);
      const all = text(pages.flat());
      for (let n = 1; n <= lines; n++) expect(all.split(`line ${n} `).length + (all.endsWith(`line ${n}`) ? 1 : 0)).toBeGreaterThan(1);
      expect(all).toContain('last');
      expect(text(pages[0])).toContain('Warning 60 ');
      // Later pages repeat the first line of the summary only.
      expect(text(pages[1])).toContain('Warning 1 ');
      expect(text(pages[1])).not.toContain('Warning 60 ');
    }
  });

  it('keeps a summary longer than a page on the page, and still prints the rows', async () => {
    const pages = await read(table(long(2000), 3));
    expect(pages.length).toBeLessThan(4);
    expect(Math.min(...pages.flat().map((i) => i.y))).toBeGreaterThan(0);
    expect(text(pages.flat())).toContain('…');
    expect(text(pages.flat())).toContain('last');
  });

  it('starts a later table on a new page when its summary does not fit under the one before', async () => {
    const pages = await read([{ title: 'First', columns: ['A'], rows: Array.from({ length: 22 }, (_, i) => [`row ${i}`]) }, table(long(100), 2)]);
    expect(text(pages[0])).not.toContain('Content');
    expect(text(pages[1])).toContain('Warning 100 ');
  });
});

describe('notes under a report', () => {
  it('are printed whole after the last row, on a new page when they do not fit', async () => {
    const limits = 'The writers and the order of the drafts were typed in and have not been checked. '.repeat(4).trim();
    for (const count of [2, 32]) {
      const pages = await read({
        title: 'Credit', columns: ['Line'], rows: Array.from({ length: count }, (_, i) => [`row ${i + 1}`]),
        notes: ['Drafts compared:', limits],
      });
      const text = pages.flat().map((i) => i.str).join(' ');
      expect(text).toContain(limits);
      expect(text.indexOf('Drafts compared:')).toBeGreaterThan(text.indexOf(`row ${count}`));
      expect(Math.min(...pages.flat().filter((i) => !i.str.includes(' / ')).map((i) => i.y))).toBeGreaterThan(36);
    }
  });
});

describe('a column of running text', () => {
  const note = 'A long note about where this quote came from and what it includes. '.repeat(6);
  const table: ReportTable = {
    title: 'Detail', columns: ['Account', 'Description', 'Line', 'How many', 'Quantity', 'Unit', 'Rate', 'Notes', 'Total'],
    rows: [['2400', 'Camera and grip equipment', 'Camera package with two bodies', '1', '20', 'Days', 850, note, 17000]], textColumn: 7,
  };

  it('wraps in what the others leave, so their headings stay whole', async () => {
    const words = async (t: ReportTable) => (await read(t)).flat().map((i) => i.str);
    expect(await words(table)).toEqual(expect.arrayContaining(['Account', 'Quantity', 'Notes']));
    expect(await words({ ...table, textColumn: undefined })).not.toContain('Quantity');
  });
});
