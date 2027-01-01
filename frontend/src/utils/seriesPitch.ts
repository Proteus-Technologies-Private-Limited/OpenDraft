/**
 * The pages a series pitch adds to the Pitch Document (utils/pitchDocument):
 * its world, its tone, season one and the seasons after it. Kept on the
 * project, so every episode pitches the same series.
 */
import type { ProjectProperties } from '../services/api';

/** What a series pitch says beyond one script. */
export interface SeriesPitch {
  world: string;
  tone: string;
  seasonOne: string;
  laterSeasons: string;
}

export const SERIES_FIELDS = ['world', 'tone', 'seasonOne', 'laterSeasons'] as const satisfies readonly (keyof SeriesPitch)[];

/** Where the project keeps each one. */
export const SERIES_PROPERTY = {
  world: 'series_world',
  tone: 'series_tone',
  seasonOne: 'series_season_one',
  laterSeasons: 'series_later_seasons',
} as const satisfies Record<keyof SeriesPitch, keyof ProjectProperties>;

/** Every page about the series kept that way: the pitch's, and those only a writers' guide has (utils/writersGuide). */
export const SERIES_PAGE_PROPERTY = {
  ...SERIES_PROPERTY,
  format: 'series_format',
  formula: 'series_formula',
  dos: 'series_dos',
  donts: 'series_donts',
} as const satisfies Record<string, keyof ProjectProperties>;
export type SeriesPages = Record<keyof typeof SERIES_PAGE_PROPERTY, string>;
export const SERIES_PAGES = Object.keys(SERIES_PAGE_PROPERTY) as (keyof SeriesPages)[];

type SeriesProperty = (typeof SERIES_PAGE_PROPERTY)[keyof SeriesPages];

export function seriesPitchOf(props: Partial<ProjectProperties> | null): SeriesPitch {
  const read = (key: keyof SeriesPitch) => props?.[SERIES_PROPERTY[key]] ?? '';
  return { world: read('world'), tone: read('tone'), seasonOne: read('seasonOne'), laterSeasons: read('laterSeasons') };
}

/** The pages given, as project properties. */
export function seriesPitchProperties(series: Partial<SeriesPages>): Partial<ProjectProperties> {
  return Object.fromEntries(SERIES_PAGES.filter((key) => series[key] !== undefined).map((key) => [SERIES_PAGE_PROPERTY[key], series[key]]));
}

export const hasSeriesPitch = (series: SeriesPitch) => SERIES_FIELDS.some((key) => series[key].trim());

/** Project types that are a series, as Project Properties stores them. */
const SERIES_TYPES = new Set(['TV Pilot', 'TV Episode', 'Web Series']);

/** Whether a pitch starts out as a series: its pages are written, the script's format is for a series (FormattingTemplate.forSeries), or the project is one. */
export function startsAsSeries(series: SeriesPitch, seriesFormat: boolean | undefined, projectType: string | undefined): boolean {
  return hasSeriesPitch(series) || seriesFormat === true || SERIES_TYPES.has(projectType ?? '');
}

/**
 * Project properties without the series pages, for every write but their own:
 * they are written whole, from a copy that can be older than the pages.
 */
export function withoutSeriesPitch<P extends Partial<ProjectProperties>>(properties: P): Omit<P, SeriesProperty> {
  const rest = { ...properties };
  for (const key of SERIES_PAGES) delete rest[SERIES_PAGE_PROPERTY[key]];
  return rest;
}

/** The pages the writer changed, so that saving them leaves the others as they are stored. */
export function changedSeriesPages(before: Partial<ProjectProperties> | null, after: Partial<ProjectProperties>): Partial<ProjectProperties> {
  const was = seriesPitchOf(before);
  const now = seriesPitchOf(after);
  return seriesPitchProperties(Object.fromEntries(SERIES_FIELDS.filter((key) => now[key] !== was[key]).map((key) => [key, now[key]])));
}
