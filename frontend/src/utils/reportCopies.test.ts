/**
 * A report saved as watermarked copies: the budget sent to several people.
 *
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import type { ReportTable } from '../plugins/registry';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

const saved: Array<{ bytes: Uint8Array; name: string }> = [];
let cancel = false;
vi.mock('./fileOps', () => ({
  saveFile: async (bytes: Uint8Array, name: string) => {
    if (cancel) return null;
    saved.push({ bytes, name });
    return name;
  },
}));
let tagged = false;
vi.mock('../stores/accessibilityStore', () => ({ tagPdfsOn: () => tagged }));
vi.mock('./documentLanguage', () => ({ writerLanguage: () => 'en' }));

const { saveReportCopies } = await import('./reportExport');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

const pageTexts = async (bytes: Uint8Array, password?: string) => {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), password }).promise;
  return Promise.all(Array.from({ length: doc.numPages }, async (_, i) =>
    (await (await doc.getPage(i + 1)).getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' ')));
};
const mark = (name: string) => ({ watermark: { text: `CONFIDENTIAL — ${name}`, style: 'diagonal' as const, opacity: 0.15 }, recipient: name });
const table: ReportTable = {
  title: 'Budget Top Sheet', columns: ['Account', 'Total'], portrait: true,
  rows: Array.from({ length: 80 }, (_, i) => [`Account ${i + 1}`, i]),
};

beforeEach(() => { saved.length = 0; cancel = false; tagged = false; });

describe('saveReportCopies', () => {
  it('puts the watermark on every page and keeps the figures', async () => {
    expect(await saveReportCopies(table, { copies: [mark('Jane')], security: null }, 'Ferry')).toBe(true);
    expect(saved[0].name).toBe('Ferry - Budget Top Sheet - Jane.pdf');
    const pages = await pageTexts(saved[0].bytes);
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) expect(page).toContain('CONFIDENTIAL — Jane');
    expect(pages.join(' ')).toContain('Account 80');
  });

  it('zips one copy per recipient, each with its own name only, and keeps two of the same name', async () => {
    await saveReportCopies(table, { copies: [mark('Jane'), mark('Sam/Lee'), mark('Jane')], security: null }, 'Ferry');
    expect(saved.map((s) => s.name)).toEqual(['Ferry - Budget Top Sheet - Watermarked.zip']);
    const { files } = await JSZip.loadAsync(saved[0].bytes);
    expect(Object.keys(files)).toHaveLength(3);
    expect(Object.keys(files).some((name) => name.includes('/'))).toBe(false);
    const [jane, sam] = await Promise.all(Object.values(files).map(async (f) => (await pageTexts(await f.async('uint8array'))).join(' ')));
    expect(jane).toContain('Jane');
    expect(jane).not.toContain('Sam');
    expect(sam).toContain('Sam/Lee');
    expect(sam).not.toContain('Jane');
  });

  it('locks the file with the password', async () => {
    await saveReportCopies(table, { copies: [{ watermark: null, recipient: null }], security: { userPassword: 'ferry' } }, 'Ferry');
    expect(saved[0].name).toBe('Ferry - Budget Top Sheet.pdf');
    await expect(pageTexts(saved[0].bytes)).rejects.toThrow(/password/i);
    expect((await pageTexts(saved[0].bytes, 'ferry')).join(' ')).toContain('Account 1');
  });

  it('leaves the watermark out of what a screen reader reads in a tagged file', async () => {
    tagged = true;
    await saveReportCopies(table, { copies: [mark('Jane')], security: null }, 'Ferry');
    const doc = await pdfjs.getDocument({ data: saved[0].bytes.slice() }).promise;
    expect(await doc.getMarkInfo()).toMatchObject({ Marked: true });
    const { items } = await (await doc.getPage(1)).getTextContent({ includeMarkedContent: true });
    const open: string[] = [];
    let around: string[] = [];
    for (const item of items) {
      if ('str' in item) { if (item.str.includes('CONFIDENTIAL')) around = [...open]; }
      else if (item.type.startsWith('begin')) open.push((item as { tag?: string }).tag ?? '');
      else open.pop();
    }
    expect(around).toEqual(['Artifact']);
  });

  it('says when the writer cancelled', async () => {
    cancel = true;
    expect(await saveReportCopies(table, { copies: [mark('Jane')], security: null }, 'Ferry')).toBe(false);
  });
});
