/**
 * Export presets: what a kept choice writes, the name it starts with, and
 * what survives being stored.
 */
import { describe, it, expect } from 'vitest';
import { describeChoice, effectiveChoice, normalizeExportPresets } from './exportPresets';

describe('export presets', () => {
  it('keeps the PDF options only when a PDF is written, in a fixed order of formats', () => {
    expect(effectiveChoice({ formats: ['fdx', 'pdf'], readingCopy: true, watermark: ' Bright Lane ' }))
      .toEqual({ formats: ['pdf', 'fdx'], readingCopy: true, watermark: 'Bright Lane' });
    expect(effectiveChoice({ formats: ['fdx'], readingCopy: true, watermark: 'Bright Lane' }))
      .toEqual({ formats: ['fdx'], readingCopy: false, watermark: '' });
  });

  it('starts with a name that says what it writes', () => {
    expect(describeChoice({ formats: ['pdf'], readingCopy: true, watermark: 'Bright Lane' }))
      .toBe('PDF, reading copy, for Bright Lane');
    // The reading copy and the recipient are the PDF's, not the Final Draft file's.
    expect(describeChoice({ formats: ['fdx', 'pdf'], readingCopy: true, watermark: 'Bright Lane' }))
      .toBe('PDF (reading copy, for Bright Lane) + Final Draft');
    expect(describeChoice({ formats: ['odraft'], readingCopy: true, watermark: 'x' })).toBe('OpenDraft');
  });

  it('keeps only presets that still make sense when read back', () => {
    const good = { id: 'p1', name: ' Agents ', formats: ['pdf', 'docx', 'fdx'], readingCopy: true, watermark: 'Sam' };
    expect(normalizeExportPresets([
      good,
      { ...good },
      { id: 'p2', name: 'Nothing', formats: ['docx'] },
      { id: 'p3', name: '  ', formats: ['pdf'] },
      { name: 'No id', formats: ['pdf'] },
      'junk',
      null,
      { id: 'p4', name: 'Archive', formats: ['odraft'], readingCopy: 'yes', watermark: 'Sam' },
    ])).toEqual([
      { id: 'p1', name: 'Agents', formats: ['pdf', 'fdx'], readingCopy: true, watermark: 'Sam' },
      { id: 'p4', name: 'Archive', formats: ['odraft'], readingCopy: false, watermark: '' },
    ]);
    expect(normalizeExportPresets({ not: 'a list' })).toEqual([]);
  });
});
