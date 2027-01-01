import { describe, it, expect } from 'vitest';
import { hasSeriesPitch, seriesPitchOf, seriesPitchProperties, startsAsSeries } from './seriesPitch';

describe('series pitch', () => {
  const written = { world: 'A drowned city.', tone: '', seasonOne: 'The water rises.', laterSeasons: '' };

  it('comes back from the project as it was kept', () => {
    expect(seriesPitchOf(seriesPitchProperties(written))).toEqual(written);
  });

  it('is empty on a project made before it existed', () => {
    expect(hasSeriesPitch(seriesPitchOf(null))).toBe(false);
    expect(hasSeriesPitch(seriesPitchOf({ logline: 'A comet slows.' }))).toBe(false);
  });

  it('starts out for a format meant for a series, a series project or one already written, and not for a feature', () => {
    const none = seriesPitchOf(null);
    expect(startsAsSeries(none, true, undefined)).toBe(true);
    expect(startsAsSeries(none, undefined, 'Web Series')).toBe(true);
    expect(startsAsSeries(written, undefined, 'Feature Film')).toBe(true);
    expect(startsAsSeries(none, undefined, 'Feature Film')).toBe(false);
    expect(startsAsSeries(none, false, undefined)).toBe(false);
  });
});
