/**
 * Act and sequence colour bands in the PDF margin.
 *
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest';
import { bandRuns } from './pdfExporter';

// bandRuns draws nothing; jsPDF itself does not load outside a browser.
vi.mock('jspdf', () => ({ jsPDF: class {}, default: class {} }));

describe('bandRuns', () => {
  const bands = [
    { act: '#ef4444', sequence: null },
    { act: '#ef4444', sequence: '#059669' },
    { act: '#2563eb', sequence: '#059669' },
  ];
  const placements = [
    { srcIndex: 0, sheet: 1, top: 72, bottom: 96 },
    { srcIndex: 1, sheet: 1, top: 108, bottom: 200 },
    { srcIndex: 2, sheet: 1, top: 212, bottom: 300 },
    { srcIndex: 2, sheet: 2, top: 72, bottom: 120 },
  ];

  it('joins neighbours of one colour into a run', () => {
    expect(bandRuns(placements, bands, 1, 'act')).toEqual([
      { top: 72, bottom: 200, color: '#ef4444' },
      { top: 212, bottom: 300, color: '#2563eb' },
    ]);
    expect(bandRuns(placements, bands, 1, 'sequence')).toEqual([{ top: 108, bottom: 300, color: '#059669' }]);
  });

  it('starts again on each sheet', () => {
    expect(bandRuns(placements, bands, 2, 'act')).toEqual([{ top: 72, bottom: 120, color: '#2563eb' }]);
  });
});
