/**
 * File → Export → Script Coverage…: a reader's report on the open script, as
 * studios, agencies and contests write it: what the script is, its logline and
 * synopsis, the reader's comments, a ratings grid, and Pass, Consider or
 * Recommend for the script and for the writer.
 *
 * What the script and its project already say fills the form in. Only what the
 * reader changed is kept, in the script's document data, so a detail left
 * alone keeps following the script; see utils/scriptCoverageExport for the
 * PDF and Word files.
 */
import type { PitchCharacter } from './pitchDocument';

/**
 * The script's document-data key for its coverage. Namespaced like core's
 * other keys, so a plugin's id can't collide with it.
 */
export const COVERAGE_KEY = 'opendraft.coverage';

/** The details at the top of the report, in the order they print. */
export const COVERAGE_DETAILS = ['title', 'author', 'genre', 'format', 'draft', 'setting', 'period', 'reader', 'date'] as const;
/** What the reader writes at length, in the order it prints. */
export const COVERAGE_TEXTS = ['logline', 'synopsis', 'comments'] as const;
const FIELDS = [...COVERAGE_DETAILS, ...COVERAGE_TEXTS] as const;

export const COVERAGE_AREAS = ['premise', 'structure', 'character', 'dialogue', 'pacing', 'marketability'] as const;
export const COVERAGE_RATINGS = ['excellent', 'good', 'fair', 'poor'] as const;
export const COVERAGE_VERDICTS = ['pass', 'consider', 'recommend'] as const;

export type CoverageDetail = (typeof COVERAGE_DETAILS)[number];
export type CoverageText = (typeof COVERAGE_TEXTS)[number];
export type CoverageField = CoverageDetail | CoverageText;
export type CoverageArea = (typeof COVERAGE_AREAS)[number];
export type CoverageRating = (typeof COVERAGE_RATINGS)[number];
export type CoverageVerdict = (typeof COVERAGE_VERDICTS)[number];

export interface CoverageOpinion {
  ratings: Partial<Record<CoverageArea, CoverageRating>>;
  scriptVerdict: CoverageVerdict | null;
  writerVerdict: CoverageVerdict | null;
  /** List the main characters in the report. */
  characters: boolean;
}

/** The form: every field as it stands. `date` is `YYYY-MM-DD`. */
export type Coverage = Record<CoverageField, string> & CoverageOpinion;

/** What the script keeps: the fields the reader changed, and their opinion. */
export type SavedCoverage = Partial<Record<CoverageField, string>> & CoverageOpinion;

const oneOf = <T extends string>(options: readonly T[], value: unknown): T | null =>
  options.find((option) => option === value) ?? null;

/** Whatever the script holds under COVERAGE_KEY, with anything unreadable left out; null when it has none. */
export function readCoverage(raw: unknown): SavedCoverage | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const given = (value.ratings && typeof value.ratings === 'object' ? value.ratings : {}) as Record<string, unknown>;
  const ratings: CoverageOpinion['ratings'] = {};
  for (const area of COVERAGE_AREAS) {
    const rating = oneOf(COVERAGE_RATINGS, given[area]);
    if (rating) ratings[area] = rating;
  }
  const saved: SavedCoverage = {
    ratings,
    scriptVerdict: oneOf(COVERAGE_VERDICTS, value.scriptVerdict),
    writerVerdict: oneOf(COVERAGE_VERDICTS, value.writerVerdict),
    characters: value.characters !== false,
  };
  for (const field of FIELDS) {
    const text = value[field];
    if (typeof text === 'string') saved[field] = text;
  }
  return saved;
}

/** The form to open: the script's own details under whatever the reader changed. */
export function openCoverage(filled: Partial<Record<CoverageField, string>>, saved: SavedCoverage | null): Coverage {
  const fields = Object.fromEntries(FIELDS.map((field) => [field, saved?.[field] ?? filled[field] ?? ''])) as Record<CoverageField, string>;
  return {
    ...fields,
    ratings: { ...saved?.ratings },
    scriptVerdict: saved?.scriptVerdict ?? null,
    writerVerdict: saved?.writerVerdict ?? null,
    characters: saved?.characters ?? true,
  };
}

/**
 * What to keep of the form, or undefined when the reader has not started: the
 * fields that differ from what was filled in. The date is kept once there is
 * anything to date, so coverage opened again next month still says when it
 * was written.
 */
export function coverageToKeep(coverage: Coverage, filled: Partial<Record<CoverageField, string>>): SavedCoverage | undefined {
  const { ratings, scriptVerdict, writerVerdict, characters } = coverage;
  const changed = FIELDS.filter((field) => coverage[field] !== (filled[field] ?? ''));
  if (!changed.length && !Object.keys(ratings).length && !scriptVerdict && !writerVerdict && characters) return undefined;
  return {
    ...Object.fromEntries([...new Set([...changed, 'date' as const])].map((field) => [field, coverage[field]])),
    ratings, scriptVerdict, writerVerdict, characters,
  };
}

/** Today as the form's date, in the reader's own time zone. */
export function coverageDate(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The form's date as a day in the reader's own time zone, or null when it is not one. */
export function parseCoverageDate(value: string): Date | null {
  const parts = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(value);
  return parts ? new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])) : null;
}

/** The report's own words, in the reader's language. */
export interface CoverageLabels {
  title: string;
  detail: Record<CoverageDetail, string>;
  text: Record<CoverageText, string>;
  length: string;
  ratings: string;
  area: Record<CoverageArea, string>;
  rating: Record<CoverageRating, string>;
  scriptVerdict: string;
  writerVerdict: string;
  verdict: Record<CoverageVerdict, string>;
  characters: string;
  page: (number: number, total: number) => string;
  /** The date as the report prints it. */
  formatDate: (date: Date) => string;
}

/** The report as both files lay it out. A part with nothing in it is left out. */
export interface CoverageReport {
  heading: string;
  title: string;
  reader: string;
  facts: { label: string; value: string }[];
  verdicts: { label: string; value: string }[];
  /** `marked` is the index of the rating given, among `ratings`. */
  grid: { heading: string; ratings: string[]; rows: { label: string; marked: number }[] } | null;
  texts: Record<CoverageText, { heading: string; body: string } | null>;
  characters: CoverageList | null;
  /** More lists after the characters, for a document that is mostly lists (utils/notesRounds). */
  lists?: CoverageList[];
}

/** Bold names, each with what there is to say about it; a new line starts a new paragraph. Without a name, it is plain text. */
export interface CoverageList { heading: string; list: { name: string; about: string }[] }

export function coverageReport(
  coverage: Coverage, length: string, characters: readonly PitchCharacter[], labels: CoverageLabels,
): CoverageReport {
  const detail = (field: CoverageDetail) => {
    const value = coverage[field].trim();
    if (field !== 'date') return value;
    const date = parseCoverageDate(value);
    return date ? labels.formatDate(date) : value;
  };
  const facts = COVERAGE_DETAILS.flatMap((field) => {
    const own = [{ label: labels.detail[field], value: detail(field) }];
    return field === 'format' ? [...own, { label: labels.length, value: length }] : own;
  }).filter((fact) => fact.value);
  const verdicts = ([[labels.scriptVerdict, coverage.scriptVerdict], [labels.writerVerdict, coverage.writerVerdict]] as const)
    .flatMap(([label, verdict]) => (verdict ? [{ label, value: labels.verdict[verdict] }] : []));
  const rows = COVERAGE_AREAS.flatMap((area) => {
    const rating = coverage.ratings[area];
    return rating ? [{ label: labels.area[area], marked: COVERAGE_RATINGS.indexOf(rating) }] : [];
  });
  const text = (field: CoverageText) => {
    const body = coverage[field].trim();
    return body ? { heading: labels.text[field], body } : null;
  };
  return {
    heading: labels.title,
    title: coverage.title.trim(),
    reader: coverage.reader.trim(),
    facts,
    verdicts,
    grid: rows.length ? { heading: labels.ratings, ratings: COVERAGE_RATINGS.map((rating) => labels.rating[rating]), rows } : null,
    texts: { logline: text('logline'), synopsis: text('synopsis'), comments: text('comments') },
    characters: coverage.characters && characters.length
      ? {
        heading: labels.characters,
        list: characters.map((c) => ({
          name: c.name,
          about: [[c.role, c.age].map((v) => v.trim()).filter(Boolean).join(', '), c.description.trim()].filter(Boolean).join('. '),
        })),
      }
      : null,
  };
}
