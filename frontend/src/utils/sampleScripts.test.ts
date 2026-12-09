import { describe, it, expect } from 'vitest';
import { SAMPLE_SCRIPTS, getSampleScript, resolveSampleParam } from './sampleScripts';

describe('sampleScripts', () => {
  it('provides four distinct curated samples with title pages, characters, and beats', () => {
    expect(SAMPLE_SCRIPTS.length).toBe(4);
    const ids = new Set(SAMPLE_SCRIPTS.map((s) => s.id));
    expect(ids.size).toBe(4);

    for (const sample of SAMPLE_SCRIPTS) {
      expect(sample.title.trim().length).toBeGreaterThan(0);
      expect(sample.doc.type).toBe('doc');
      const content = sample.doc.content ?? [];
      expect(content.some((n) => n.type === 'titlePage')).toBe(true);
      expect(content.some((n) => n.type === 'sceneHeading')).toBe(true);
      expect(content.some((n) => n.type === 'dialogue')).toBe(true);
      expect(sample.characterProfiles.length).toBeGreaterThan(0);
      expect(sample.beats.length).toBeGreaterThan(0);
      expect(sample.beatColumns.length).toBeGreaterThan(0);
    }
  });

  it('resolves known sample IDs and falls back to thriller for unknown ones', () => {
    expect(getSampleScript('short-film').id).toBe('short-film');
    expect(getSampleScript('TV-PILOT').id).toBe('tv-pilot');
    expect(getSampleScript('stage-play').id).toBe('stage-play');
    expect(getSampleScript('unknown').id).toBe('thriller');
    expect(getSampleScript(null).id).toBe('thriller');
  });

  it('parses ?sample=... URL search parameters safely', () => {
    expect(resolveSampleParam('')).toBeNull();
    expect(resolveSampleParam('?foo=bar')).toBeNull();
    expect(resolveSampleParam('?sample=0')).toBeNull();
    expect(resolveSampleParam('?sample=false')).toBeNull();
    expect(resolveSampleParam('?sample=short-film')).toBe('short-film');
    expect(resolveSampleParam('?sample=1')).toBe('thriller');
    expect(resolveSampleParam('?sample=true')).toBe('thriller');
  });
});
