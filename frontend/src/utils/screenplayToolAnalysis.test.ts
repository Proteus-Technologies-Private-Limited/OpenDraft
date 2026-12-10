import { describe, it, expect } from 'vitest';
import {
  analyzeScreenplayDocument,
  buildSpeakablePreviewLines,
  formatToolDuration,
} from './screenplayToolAnalysis';
import { getSampleScript } from './sampleScripts';

describe('screenplayToolAnalysis', () => {
  it('formats seconds into readable durations', () => {
    expect(formatToolDuration(0)).toBe('0s');
    expect(formatToolDuration(42)).toBe('42s');
    expect(formatToolDuration(120)).toBe('2m');
    expect(formatToolDuration(195)).toBe('3m 15s');
    expect(formatToolDuration(3720)).toBe('1h 2m');
  });

  it('extracts speakable preview lines while skipping title page nodes', () => {
    const thriller = getSampleScript('thriller');
    const lines = buildSpeakablePreviewLines(thriller.doc);
    expect(lines.length).toBeGreaterThan(10);
    expect(lines[0].kind).toBe('sceneHeading');
    expect(lines[0].spokenText).toContain('Interior, COFFEE SHOP');
    expect(lines.some((l) => l.kind === 'dialogue' && l.speaker === 'SARAH')).toBe(true);
  });

  it('extracts both columns of dual dialogue into speakable preview lines', () => {
    const pilot = getSampleScript('tv-pilot');
    const lines = buildSpeakablePreviewLines(pilot.doc);
    expect(lines.some((l) => l.speaker === 'DEVON' && l.displayText.includes('Absolutely not'))).toBe(true);
    expect(lines.some((l) => l.speaker === 'PRIYA' && l.displayText.includes('rewards member'))).toBe(true);
  });

  it('analyzes sample scripts with positive timing, overview, and character stats', () => {
    const shortFilm = getSampleScript('short-film');
    const analysis = analyzeScreenplayDocument(shortFilm.doc, shortFilm.characterProfiles);
    expect(analysis.timing.totalSeconds).toBeGreaterThan(0);
    expect(analysis.pacingPreviews.length).toBe(3);
    expect(analysis.estimatedPages).toBeGreaterThanOrEqual(1);
    expect(analysis.overview.totalScenes).toBe(2);
    expect(analysis.characters.length).toBe(3);
    expect(analysis.sceneBreakdown.intCount).toBe(2);
  });
});
