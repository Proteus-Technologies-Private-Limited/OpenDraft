/**
 * Compare with File passes on what the importer could not carry over, and
 * asks the preview for a comparison, not an import. The importer is stood in
 * for here, so this file tests only what Compare with File does with it.
 */
import { describe, it, expect, vi } from 'vitest';

const parse = vi.fn(async () => ({
  doc: { type: 'doc', content: [] }, title: '', formatLabel: 'PDF', warnings: ['Page 3 was a picture and was left out.'],
}));
vi.mock('./importScreenplay', () => ({ parseScreenplayImport: parse }));

const { compareWithFile } = await import('./compareWithFile');

describe('reading the file', () => {
  it('reads it for a comparison, leaving the stores alone, and keeps the importer’s notes', async () => {
    const result = await compareWithFile('Notes.pdf', new ArrayBuffer(0), { type: 'doc', content: [] });
    expect(parse).toHaveBeenCalledWith('Notes.pdf', expect.any(ArrayBuffer), { hydrateStores: false, reviewPurpose: 'compare' });
    expect(result.warnings).toEqual(['Page 3 was a picture and was left out.']);
  });
});
