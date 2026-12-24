/**
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import type { CoverageLabels } from './scriptCoverage';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') { testWindow.atob = atob; testWindow.btoa = btoa; }

const { coverageDate, coverageReport, coverageToKeep, openCoverage, parseCoverageDate, readCoverage } = await import('./scriptCoverage');
const { coverageDocx, coveragePdf } = await import('./scriptCoverageExport');
const { extractPdfPages } = await import('./pdfImport');

const filled = { title: 'Night Watch', author: 'A. Writer', genre: 'Drama', logline: 'A comet slows down.', date: '2026-12-23' };
const labels: CoverageLabels = {
  title: 'Script Coverage',
  detail: {
    title: 'Title', author: 'Written by', genre: 'Genre', format: 'Format', draft: 'Draft', setting: 'Setting', period: 'Time period',
    reader: 'Reader', date: 'Date',
  },
  text: { logline: 'Logline', synopsis: 'Synopsis', comments: 'Comments' },
  length: 'Length', ratings: 'Ratings',
  area: { premise: 'Premise', structure: 'Structure', character: 'Characters', dialogue: 'Dialogue', pacing: 'Pacing', marketability: 'Marketability' },
  rating: { excellent: 'Excellent', good: 'Good', fair: 'Fair', poor: 'Poor' },
  scriptVerdict: 'Script verdict', writerVerdict: 'Writer verdict',
  verdict: { pass: 'Pass', consider: 'Consider', recommend: 'Recommend' },
  characters: 'Characters',
  page: (n, total) => `${n} of ${total}`,
  formatDate: (date) => `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`,
};
const maya = { name: 'MAYA', role: 'Lead', age: '40', description: 'An astronomer.', imageUrl: null };
const full = {
  ...openCoverage(filled, null), synopsis: 'Maya watches the sky.\nThe sky watches back.', comments: 'A strong opening.',
  ratings: { premise: 'excellent', pacing: 'poor' }, scriptVerdict: 'consider', writerVerdict: 'recommend',
} as const;
const page = { width: 8.5, height: 11 };
const pdfPages = async (bytes: Uint8Array) => (await extractPdfPages(bytes.slice().buffer as ArrayBuffer))
  .map((p) => p.lines.map((l) => l.segments.map((s) => s.text).join(' ')).join('\n'));

describe('what the script keeps', () => {
  it('keeps nothing until the reader changes something', () => {
    expect(coverageToKeep(openCoverage(filled, null), filled)).toBeUndefined();
  });

  it('keeps only what was changed, with its date, so other details follow the script', () => {
    const form = { ...openCoverage(filled, null), comments: 'Slow start.', scriptVerdict: 'pass' as const };
    const saved = readCoverage(JSON.parse(JSON.stringify(coverageToKeep(form, filled))));
    expect(saved).toEqual({ comments: 'Slow start.', date: '2026-12-23', ratings: {}, scriptVerdict: 'pass', writerVerdict: null, characters: true });
    const later = openCoverage({ ...filled, title: 'Day Watch', date: '2027-01-30' }, saved);
    expect(later).toMatchObject({ title: 'Day Watch', comments: 'Slow start.', date: '2026-12-23', scriptVerdict: 'pass' });
  });

  it('keeps a detail the reader emptied empty', () => {
    const saved = coverageToKeep({ ...openCoverage(filled, null), genre: '' }, filled)!;
    expect(openCoverage(filled, readCoverage(saved)).genre).toBe('');
  });

  it('leaves out anything it cannot read', () => {
    expect(readCoverage('nonsense')).toBeNull();
    expect(readCoverage({ ratings: { premise: 'superb', pacing: 'good', wit: 'good' }, scriptVerdict: 'maybe', title: 7 }))
      .toEqual({ ratings: { pacing: 'good' }, scriptVerdict: null, writerVerdict: null, characters: true });
  });

  it('reads its date as a day where the reader is, not in UTC', () => {
    const late = new Date(2026, 0, 5, 23, 30);
    expect(coverageDate(late)).toBe('2026-01-05');
    expect(parseCoverageDate('2026-01-05')).toEqual(new Date(2026, 0, 5));
    expect(parseCoverageDate('soon')).toBeNull();
  });
});

describe('the report', () => {
  it('leaves out every part with nothing in it', () => {
    const report = coverageReport({ ...openCoverage({ title: 'Untitled' }, null) }, '', [], labels);
    expect(report).toMatchObject({ facts: [{ label: 'Title', value: 'Untitled' }], verdicts: [], grid: null, characters: null });
    expect(Object.values(report.texts)).toEqual([null, null, null]);
  });

  it('lists the areas that were rated, and the characters only when asked', () => {
    const report = coverageReport(full, '110 pages', [maya], labels);
    expect(report.grid?.rows).toEqual([{ label: 'Premise', marked: 0 }, { label: 'Pacing', marked: 3 }]);
    expect(report.facts).toContainEqual({ label: 'Length', value: '110 pages' });
    expect(report.facts).toContainEqual({ label: 'Date', value: '23/12/2026' });
    expect(report.characters?.list).toEqual([{ name: 'MAYA', about: 'Lead, 40. An astronomer.' }]);
    expect(coverageReport({ ...full, characters: false }, '', [maya], labels).characters).toBeNull();
  });

  it('prints as a PDF with the verdicts and ratings before the synopsis, over as many pages as it takes', async () => {
    const report = coverageReport({ ...full, comments: Array.from({ length: 60 }, (_, i) => `Comment number ${i} on the script.`).join('\n') }, '110 pages', [maya], labels);
    const bytes = await coveragePdf(report, { page, language: 'en', rtl: false, tagged: true, pageLabel: labels.page });
    const pages = await pdfPages(bytes);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages[0]).toMatch(/Script Coverage[\s\S]*Night Watch[\s\S]*A comet slows down\.[\s\S]*Consider[\s\S]*Recommend[\s\S]*Premise[\s\S]*Synopsis/);
    const all = pages.join('\n');
    for (let i = 0; i < 60; i++) expect(all).toContain(`Comment number ${i} on`);
    expect(pages.at(-1)).toContain(`${pages.length} of ${pages.length}`);
    expect(new TextDecoder('latin1').decode(bytes)).toMatch(/\/S \/Table[\s\S]*\/Scope \/Row/);
  });

  it('opens in Word with headings, and right to left when the reader writes that way', async () => {
    const xml = async (rtl: boolean) => {
      const blob = await coverageDocx(coverageReport({ ...full, ...(rtl ? { comments: 'بداية قوية.' } : {}) }, '', [maya], labels), { page, language: rtl ? 'ar' : 'en', rtl });
      return (await JSZip.loadAsync(await blob.arrayBuffer())).file('word/document.xml')!.async('string');
    };
    const ltr = await xml(false);
    expect(ltr).toContain('w:val="Heading1"');
    expect(ltr).toContain('The sky watches back.');
    expect(ltr.match(/>X</g)).toHaveLength(2);
    expect(ltr).not.toContain('<w:bidiVisual/>');
    const rtl = await xml(true);
    expect(rtl).toContain('<w:bidiVisual/>');
    expect(rtl).toMatch(/<w:bidi\/>[\s\S]*بداية قوية/);
  });
});
