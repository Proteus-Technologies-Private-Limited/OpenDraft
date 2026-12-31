/**
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import type { CoverageLabels } from './scriptCoverage';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') { testWindow.atob = atob; testWindow.btoa = btoa; }

const {
  COVERAGE_AREAS, MAX_AREAS, coverageDate, coverageReport, coverageToKeep, newArea, openCoverage, parseCoverageDate, readAreas, readCoverage, standardAreas, withAreas,
} = await import('./scriptCoverage');
const { coverageDocx, coveragePdf } = await import('./scriptCoverageExport');
const { extractPdfPages } = await import('./pdfImport');

const filled = { title: 'Night Watch', author: 'A. Writer', genre: 'Drama', logline: 'A comet slows down.', date: '2026-12-23' };
const labels: CoverageLabels = {
  title: 'Script Coverage',
  detail: {
    title: 'Title', author: 'Written by', genre: 'Genre', format: 'Format', draft: 'Draft', setting: 'Setting', period: 'Time period',
    comparables: 'Comparable titles', reader: 'Reader', date: 'Date',
  },
  text: { logline: 'Logline', synopsis: 'Synopsis', comments: 'Comments' },
  length: 'Length', ratings: 'Ratings',
  area: { premise: 'Premise', structure: 'Structure', character: 'Characters', dialogue: 'Dialogue', pacing: 'Pacing', marketability: 'Marketability' },
  rating: { excellent: 'Excellent', good: 'Good', fair: 'Fair', poor: 'Poor' },
  scriptVerdict: 'Script verdict', writerVerdict: 'Writer verdict',
  verdict: { pass: 'Pass', weakConsider: 'Weak Consider', consider: 'Consider', strongConsider: 'Strong Consider', recommend: 'Recommend' },
  score: 'Overall score', scoreValue: (score) => `${score} out of 10`,
  budget: 'Budget level', budgetLevel: { low: 'Low', medium: 'Medium', high: 'High' },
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

describe('the score, the budget and the areas', () => {
  /** As the report was kept before any of them existed. */
  const older = { comments: 'Slow start.', date: '2026-12-23', ratings: { premise: 'good', pacing: 'poor' }, scriptVerdict: 'consider', writerVerdict: 'pass', characters: true };
  const own = [{ id: 'premise', name: 'Concept' }, { id: 'dialogue' }, { id: 'area1', name: 'Visual elements' }];

  it('opens a report kept before them as it was, and keeps it the same', () => {
    const form = openCoverage(filled, readCoverage(older), own);
    expect(form).toMatchObject({ ...older, score: null, budget: null });
    expect(form.areas.map((a) => a.id)).toEqual([...COVERAGE_AREAS]);
    expect(coverageToKeep(form, filled, own)).toEqual(older);
    expect(coverageReport(form, '', [], labels)).toMatchObject({
      verdicts: [{ value: 'Consider' }, { value: 'Pass' }],
      grid: { rows: [{ label: 'Premise', marked: 1 }, { label: 'Pacing', marked: 3 }] },
    });
  });

  it('keeps each of them through the script', () => {
    const form = {
      ...openCoverage(filled, null), areas: own, ratings: { premise: 'good', area1: 'fair' } as const,
      score: 7, budget: 'low' as const, scriptVerdict: 'strongConsider' as const, comparables: 'Contact, Arrival',
    };
    const again = openCoverage(filled, readCoverage(JSON.parse(JSON.stringify(coverageToKeep(form, filled)))));
    expect(again).toEqual(form);
    const report = coverageReport(again, '', [], labels);
    expect(report.verdicts).toEqual([{ label: 'Script verdict', value: 'Strong Consider' }, { label: 'Overall score', value: '7 out of 10' }]);
    expect(report.facts).toContainEqual({ label: 'Budget level', value: 'Low' });
    expect(report.facts).toContainEqual({ label: 'Comparable titles', value: 'Contact, Arrival' });
    expect(report.grid?.rows).toEqual([{ label: 'Concept', marked: 1 }, { label: 'Visual elements', marked: 2 }]);
  });

  it('starts a new report with the reader’s own areas, and keeps nothing until something changes', () => {
    const form = openCoverage(filled, null, own);
    expect(form.areas).toEqual(own);
    expect(coverageToKeep(form, filled, own)).toBeUndefined();
    expect(coverageToKeep({ ...form, score: 3 }, filled, own)).toMatchObject({ score: 3, areas: own });
    expect(coverageToKeep({ ...form, areas: standardAreas() }, filled, own)).toBeDefined();
  });

  it('gives a new area no rating, even under the id of one that was removed', () => {
    const form = { ...openCoverage(filled, null), areas: own, ratings: { premise: 'fair', area1: 'good' } as const };
    for (const left of [own.slice(0, 2), standardAreas()]) {
      const without = withAreas(form, left);
      expect(without.ratings).toEqual({ premise: 'fair' });
      const area = newArea(without.areas);
      expect(area.id).toBe('area1');
      expect(withAreas(without, [...without.areas, area]).ratings).not.toHaveProperty('area1');
    }
  });

  it('adds no comparable titles to a report kept without them, and keeps the ones a new report starts with', () => {
    const project = { ...filled, comparables: 'Contact' };
    const old = openCoverage(project, readCoverage(older));
    expect(old.comparables).toBe('');
    expect(openCoverage(project, readCoverage(coverageToKeep(old, project))).comparables).toBe('');
    const started = { ...openCoverage(project, null), score: 5 };
    expect(started.comparables).toBe('Contact');
    expect(coverageToKeep(openCoverage(project, null), project)).toBeUndefined();
    expect(openCoverage(project, readCoverage(coverageToKeep(started, project))).comparables).toBe('Contact');
  });

  it('drops an area that was never named, and the rating of one that was removed', () => {
    const areas = [...standardAreas().slice(1), newArea(own)];
    expect(areas.at(-1)?.id).toBe('area2');
    const form = { ...openCoverage(filled, null), areas, ratings: { premise: 'good', pacing: 'fair', area2: 'good' } as const };
    expect(coverageToKeep(form, filled)).toMatchObject({ ratings: { pacing: 'fair' }, areas: standardAreas().slice(1) });
    expect(coverageReport(form, '', [], labels).grid?.rows).toEqual([{ label: 'Pacing', marked: 2 }]);
  });

  it('leaves out areas, scores and budgets it cannot read', () => {
    expect(readAreas('nonsense')).toBeNull();
    expect(readAreas([null, 4, { id: 'constructor', name: 'X' }, { id: 'area1' }, { id: 'pacing' }, { id: 'pacing', name: 'Again' }, { id: 'area2', name: ' Tone ' }]))
      .toEqual([{ id: 'pacing' }, { id: 'area2', name: 'Tone' }]);
    expect(readAreas(Array.from({ length: 90 }, (_, i) => ({ id: `area${i}`, name: 'A' })))).toHaveLength(MAX_AREAS);
    for (const score of [0, 11, 7.5, '7', NaN]) expect(readCoverage({ score, budget: 'huge' })).not.toHaveProperty('score');
    expect(readCoverage({ budget: 'huge' })).not.toHaveProperty('budget');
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

  it('fits three results side by side, wrapping long ones, and repeats the grid’s headings on a new page', async () => {
    const areas = Array.from({ length: MAX_AREAS }, (_, i) => ({ id: `area${i + 1}`, name: `Area ${i + 1} with a name long enough to need more lines` }));
    const report = coverageReport({
      ...full, areas, ratings: Object.fromEntries(areas.map((a) => [a.id, 'good' as const])), score: 10, scriptVerdict: 'strongConsider',
    }, '', [], { ...labels, verdict: { ...labels.verdict, strongConsider: 'Strongly worth considering' } });
    const pages = await pdfPages(await coveragePdf(report, { page: { width: 5.5, height: 8.5 }, language: 'en', rtl: false, tagged: true, pageLabel: labels.page }));
    const all = pages.join('\n');
    expect(all).toMatch(/10 out/);
    expect(all).toMatch(/Strongly[\s\S]*considering/);
    for (let i = 1; i <= MAX_AREAS; i++) expect(all).toContain(`Area ${i} with`);
    const gridPages = pages.filter((p) => /Area \d+ with/.test(p));
    expect(gridPages.length).toBeGreaterThan(1);
    for (const p of gridPages) expect(p).toMatch(/Good[\s\S]*Poor/);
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
