/**
 * File → Export → Script Coverage…: a reader's report on the open script, as
 * studios, agencies and contests write it: what the script is, its logline and
 * synopsis, the reader's comments, a ratings grid whose areas the reader can
 * change, a score from 1 to 10, and Pass to Recommend for the script and for
 * the writer. Every opinion is the reader's own: nothing here is worked out
 * from the script.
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
export const COVERAGE_DETAILS = ['title', 'author', 'genre', 'format', 'draft', 'setting', 'period', 'comparables', 'reader', 'date'] as const;
/** What the reader writes at length, in the order it prints. */
export const COVERAGE_TEXTS = ['logline', 'synopsis', 'comments'] as const;
const FIELDS = [...COVERAGE_DETAILS, ...COVERAGE_TEXTS] as const;

/** The areas a report starts with. The reader can rename, remove and add to them. */
export const COVERAGE_AREAS = ['premise', 'structure', 'character', 'dialogue', 'pacing', 'marketability'] as const;
export const COVERAGE_RATINGS = ['excellent', 'good', 'fair', 'poor'] as const;
export const COVERAGE_VERDICTS = ['pass', 'weakConsider', 'consider', 'strongConsider', 'recommend'] as const;
export const COVERAGE_SCORES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
/** What the script would cost to make, as coverage puts it. */
export const COVERAGE_BUDGETS = ['low', 'medium', 'high'] as const;
export const MAX_AREAS = 20;
export const MAX_AREA_NAME = 60;

export type CoverageDetail = (typeof COVERAGE_DETAILS)[number];
export type CoverageText = (typeof COVERAGE_TEXTS)[number];
export type CoverageField = CoverageDetail | CoverageText;
export type CoverageArea = (typeof COVERAGE_AREAS)[number];
export type CoverageRating = (typeof COVERAGE_RATINGS)[number];
export type CoverageVerdict = (typeof COVERAGE_VERDICTS)[number];
export type CoverageBudget = (typeof COVERAGE_BUDGETS)[number];

/** A row of the ratings grid: one of COVERAGE_AREAS, under the reader's name for it if they gave one, or an area of their own. */
export interface RatedArea { id: string; name?: string }

export interface CoverageOpinion {
  /** By area id. */
  ratings: Record<string, CoverageRating>;
  scriptVerdict: CoverageVerdict | null;
  writerVerdict: CoverageVerdict | null;
  score: number | null;
  budget: CoverageBudget | null;
  /** List the main characters in the report. */
  characters: boolean;
}

/** The form: every field as it stands. `date` is `YYYY-MM-DD`. */
export type Coverage = Record<CoverageField, string> & CoverageOpinion & { areas: RatedArea[] };

/**
 * What the script keeps: the fields the reader changed, and their opinion.
 * The score, the budget and the areas are only there when the reader set
 * them, so a report without them is the same as one kept before they existed.
 */
export type SavedCoverage = Partial<Record<CoverageField, string>>
  & Omit<CoverageOpinion, 'score' | 'budget'> & { score?: number; budget?: CoverageBudget; areas?: RatedArea[] };

const oneOf = <T extends string>(options: readonly T[], value: unknown): T | null =>
  options.find((option) => option === value) ?? null;

export const standardAreas = (): RatedArea[] => COVERAGE_AREAS.map((id) => ({ id }));

const isStandard = (id: string) => COVERAGE_AREAS.some((area) => area === id);

/** Areas as they can be kept: whatever isn't one, repeats another or has no name is left out. Null when it isn't a list. */
export function readAreas(raw: unknown): RatedArea[] | null {
  if (!Array.isArray(raw)) return null;
  const areas: RatedArea[] = [];
  for (const item of raw as unknown[]) {
    const { id, name: given } = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    if (typeof id !== 'string' || areas.length === MAX_AREAS || areas.some((area) => area.id === id)) continue;
    const name = typeof given === 'string' ? given.trim().slice(0, MAX_AREA_NAME) : '';
    if (isStandard(id) || (/^area\d+$/.test(id) && name)) areas.push({ id, ...(name ? { name } : {}) });
  }
  return areas;
}

export const sameAreas = (a: readonly RatedArea[], b: readonly RatedArea[]) =>
  JSON.stringify(readAreas(a)) === JSON.stringify(readAreas(b));

/** An empty area for the reader to name, under an id no other area has. */
export function newArea(areas: readonly RatedArea[]): RatedArea {
  const used = areas.map((area) => Number(/^area(\d+)$/.exec(area.id)?.[1] ?? 0));
  return { id: `area${Math.max(0, ...used) + 1}`, name: '' };
}

/**
 * The form with these areas instead of the ones it had. A removed area takes
 * its rating with it, so a new one that gets the same id starts unrated.
 */
export function withAreas(coverage: Coverage, areas: RatedArea[]): Coverage {
  const kept = areas.flatMap(({ id }) => (coverage.ratings[id] ? [[id, coverage.ratings[id]] as const] : []));
  return { ...coverage, areas, ratings: Object.fromEntries(kept) };
}

const AREAS_STORAGE_KEY = 'opendraft:coverageAreas';

/** The areas new reports start with on this device: the reader's own set, or the standard ones. */
export function startingAreas(): RatedArea[] {
  try {
    return readAreas(JSON.parse(localStorage.getItem(AREAS_STORAGE_KEY) ?? 'null')) ?? standardAreas();
  } catch {
    return standardAreas();
  }
}

/** Start new reports with these areas. Throws when the device can't store them. */
export function setStartingAreas(areas: readonly RatedArea[]): void {
  if (sameAreas(areas, standardAreas())) localStorage.removeItem(AREAS_STORAGE_KEY);
  else localStorage.setItem(AREAS_STORAGE_KEY, JSON.stringify(readAreas(areas)));
}

const ratingsOf = (areas: readonly RatedArea[], given: Record<string, unknown>) =>
  Object.fromEntries(areas.flatMap(({ id }) => {
    const rating = oneOf(COVERAGE_RATINGS, given[id]);
    return rating ? [[id, rating]] : [];
  }));

/** Whatever the script holds under COVERAGE_KEY, with anything unreadable left out; null when it has none. */
export function readCoverage(raw: unknown): SavedCoverage | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const given = (value.ratings && typeof value.ratings === 'object' ? value.ratings : {}) as Record<string, unknown>;
  const areas = readAreas(value.areas);
  const score = COVERAGE_SCORES.find((s) => s === value.score);
  const budget = oneOf(COVERAGE_BUDGETS, value.budget);
  const saved: SavedCoverage = {
    ratings: ratingsOf(areas ?? standardAreas(), given),
    scriptVerdict: oneOf(COVERAGE_VERDICTS, value.scriptVerdict),
    writerVerdict: oneOf(COVERAGE_VERDICTS, value.writerVerdict),
    characters: value.characters !== false,
    ...(score ? { score } : {}),
    ...(budget ? { budget } : {}),
    ...(areas ? { areas } : {}),
  };
  for (const field of FIELDS) {
    const text = value[field];
    if (typeof text === 'string') saved[field] = text;
  }
  return saved;
}

/**
 * The form to open: the script's own details under whatever the reader
 * changed. `starting` is the areas a new report gets; a kept report that names
 * no areas has the standard ones, whatever this device starts new ones with,
 * and one without comparable titles has none, whatever the project says: it
 * may have been kept before the report had them.
 */
export function openCoverage(
  filled: Partial<Record<CoverageField, string>>, saved: SavedCoverage | null, starting: readonly RatedArea[] = standardAreas(),
): Coverage {
  const fields = Object.fromEntries(FIELDS.map((field) => [field, saved?.[field] ?? filled[field] ?? ''])) as Record<CoverageField, string>;
  return {
    ...fields,
    ...(saved ? { comparables: saved.comparables ?? '' } : {}),
    ratings: { ...saved?.ratings },
    scriptVerdict: saved?.scriptVerdict ?? null,
    writerVerdict: saved?.writerVerdict ?? null,
    score: saved?.score ?? null,
    budget: saved?.budget ?? null,
    areas: saved ? saved.areas ?? standardAreas() : [...starting],
    characters: saved?.characters ?? true,
  };
}

/**
 * What to keep of the form, or undefined when the reader has not started: the
 * fields that differ from what was filled in. The date is kept once there is
 * anything to date, so coverage opened again next month still says when it
 * was written. So are the comparable titles, as openCoverage reads them.
 */
export function coverageToKeep(
  coverage: Coverage, filled: Partial<Record<CoverageField, string>>, starting: readonly RatedArea[] = standardAreas(),
): SavedCoverage | undefined {
  const { scriptVerdict, writerVerdict, score, budget, characters } = coverage;
  const areas = readAreas(coverage.areas) ?? [];
  const ratings = ratingsOf(areas, coverage.ratings);
  const changed = FIELDS.filter((field) => coverage[field] !== (filled[field] ?? ''));
  if (!changed.length && !Object.keys(ratings).length && !scriptVerdict && !writerVerdict && !score && !budget
    && characters && sameAreas(areas, starting)) return undefined;
  return {
    ...Object.fromEntries([...new Set([...changed, 'date' as const, ...(coverage.comparables ? ['comparables' as const] : [])])].map((field) => [field, coverage[field]])),
    ratings, scriptVerdict, writerVerdict, characters,
    ...(score ? { score } : {}),
    ...(budget ? { budget } : {}),
    ...(sameAreas(areas, standardAreas()) ? {} : { areas }),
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
  score: string;
  /** "7 out of 10". */
  scoreValue: (score: number) => string;
  budget: string;
  budgetLevel: Record<CoverageBudget, string>;
  characters: string;
  page: (number: number, total: number) => string;
  /** The date as the report prints it. */
  formatDate: (date: Date) => string;
}

/** An area as the form and the report name it; empty for one the reader hasn't named yet. */
export const areaLabel = ({ id, name }: RatedArea, labels: Pick<CoverageLabels, 'area'>): string =>
  name?.trim() || (isStandard(id) ? labels.area[id as CoverageArea] : '');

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
    if (field === 'format') return [...own, { label: labels.length, value: length }];
    if (field === 'period') return [...own, { label: labels.budget, value: coverage.budget ? labels.budgetLevel[coverage.budget] : '' }];
    return own;
  }).filter((fact) => fact.value);
  const verdicts = ([[labels.scriptVerdict, coverage.scriptVerdict], [labels.writerVerdict, coverage.writerVerdict]] as const)
    .flatMap(([label, verdict]) => (verdict ? [{ label, value: labels.verdict[verdict] }] : []));
  if (coverage.score) verdicts.push({ label: labels.score, value: labels.scoreValue(coverage.score) });
  const rows = coverage.areas.flatMap((area) => {
    const rating = coverage.ratings[area.id];
    const label = areaLabel(area, labels);
    return rating && label ? [{ label, marked: COVERAGE_RATINGS.indexOf(rating) }] : [];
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
