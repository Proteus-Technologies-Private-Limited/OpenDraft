/**
 * Book details: what a shop, a library or a distributor needs to know about a
 * book that the manuscript itself does not say (ISBNs, series, subjects,
 * keywords, description, ages, content warnings).
 *
 * They belong to one book, so they are kept in the script's document data
 * beside the book's front and back matter, as the writer typed them. What goes
 * into a file is read through `bookFacts`, which leaves out anything
 * `bookDetailProblems` reports, so a mistyped ISBN is never published.
 */
import { pluginRegistry } from '../plugins/registry';

/** The script's document-data key for its book details, namespaced like core's other keys. */
export const BOOK_DETAILS_KEY = 'opendraft.bookDetails';

export type SubjectScheme = 'bisac' | 'thema';
export const SUBJECT_SCHEMES: readonly SubjectScheme[] = ['bisac', 'thema'];

export interface BookSubject {
  scheme: SubjectScheme;
  code: string;
  /** The code's heading in words, as its list gives it ("FICTION / Literary"). */
  heading: string;
}

/** The content warnings ONIX has codes for (its Adult Audience Rating, List 203). */
export const CONTENT_ADVICE = [
  'sex', 'violence', 'drugs', 'language', 'intolerance', 'abuse', 'selfHarm', 'animalCruelty', 'illness', 'grief', 'suicide',
] as const;
export type ContentAdvice = typeof CONTENT_ADVICE[number];

/**
 * Whose voice reads the audiobook, as audiobook publishers label it: a person,
 * a voice made by software ("AI voice"), or a licensed copy of a named
 * person's voice ("authorized voice replica").
 */
export const NARRATIONS = ['human', 'ai', 'replica'] as const;
export type Narration = typeof NARRATIONS[number];

const TEXT_FIELDS = [
  'isbnEbook', 'isbnPaperback', 'isbnHardcover', 'isbnAudiobook', 'narratorName', 'publisher', 'publishedOn', 'seriesName', 'seriesNumber',
  'keywords', 'description', 'ageFrom', 'ageTo', 'adviceNote',
] as const;
export type BookTextField = typeof TEXT_FIELDS[number];

export interface BookDetails extends Record<BookTextField, string> {
  subjects: BookSubject[];
  advice: ContentAdvice[];
  /** Empty until the writer says. */
  narration: Narration | '';
  abridged: boolean;
}

export type BookFormat = 'ebook' | 'paperback' | 'hardcover' | 'audiobook';
export const ISBN_FIELDS: ReadonlyArray<{ field: BookTextField; format: BookFormat }> = [
  { field: 'isbnEbook', format: 'ebook' },
  { field: 'isbnPaperback', format: 'paperback' },
  { field: 'isbnHardcover', format: 'hardcover' },
  { field: 'isbnAudiobook', format: 'audiobook' },
];

const record = (value: unknown): Record<string, unknown> =>
  (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});

/** Whatever a script holds as book details, with every field present. */
export function normalizeBookDetails(raw: unknown): BookDetails {
  const saved = record(raw);
  const text = Object.fromEntries(TEXT_FIELDS.map((k) => [k, typeof saved[k] === 'string' ? saved[k] : ''])) as Record<BookTextField, string>;
  const subjects = (Array.isArray(saved.subjects) ? saved.subjects : []).map(record)
    .filter((s) => SUBJECT_SCHEMES.includes(s.scheme as SubjectScheme))
    .map((s) => ({
      scheme: s.scheme as SubjectScheme,
      code: typeof s.code === 'string' ? s.code : '',
      heading: typeof s.heading === 'string' ? s.heading : '',
    }));
  const advice = Array.isArray(saved.advice) ? saved.advice : [];
  return {
    ...text, subjects, advice: CONTENT_ADVICE.filter((a) => advice.includes(a)),
    narration: NARRATIONS.find((n) => n === saved.narration) ?? '', abridged: saved.abridged === true,
  };
}

export const readBookDetails = (): BookDetails =>
  normalizeBookDetails(pluginRegistry.getDocumentData(BOOK_DETAILS_KEY));

/**
 * An ISBN as its 13 digits, or null when it is not one: spaces and hyphens are
 * allowed, the check digit must be right, and an older 10-digit ISBN becomes
 * its 13-digit form. 979-0 is printed music (ISMN), not a book.
 */
export function parseIsbn(raw: string): string | null {
  const digits = raw.replace(/^\s*isbn(?:-1[03])?:?/i, '').replace(/[\s\u2010-\u2015-]/g, '').toUpperCase();
  const checkDigit = (first12: string) => (10 - ([...first12].reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 3 : 1), 0) % 10)) % 10;
  if (/^\d{9}[\dX]$/.test(digits)) {
    const sum = [...digits].reduce((n, d, i) => n + (d === 'X' ? 10 : Number(d)) * (10 - i), 0);
    if (sum % 11) return null;
    const first12 = `978${digits.slice(0, 9)}`;
    return `${first12}${checkDigit(first12)}`;
  }
  return /^97(?:8\d|9[1-9])\d{9}$/.test(digits) && checkDigit(digits.slice(0, 12)) === Number(digits[12]) ? digits : null;
}

const CODE_SHAPE: Record<SubjectScheme, RegExp> = {
  bisac: /^[A-Z]{3}\d{6}$/,
  // A category ("FBA"), or a qualifier, which opens with 1 to 6 ("1DDU-GB-ESL").
  thema: /^(?:[A-Y][A-Z0-9]{0,8}|[1-6][A-Z0-9]*(?:-[A-Z0-9]+)*)$/,
};
const subjectCode = (raw: string) => raw.replace(/\s+/g, '').toUpperCase();

const validDate = (raw: string) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T00:00:00Z`) : null;
  return !!date && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(raw);
};

const line = (raw: string) => raw.replace(/\s+/g, ' ').trim();

export type BookProblem = 'isbn' | 'isbnRepeated' | 'date' | 'seriesName' | 'seriesNumber' | 'subjectCode' | 'age' | 'ageOrder' | 'narration' | 'narratorName';
/** Fields a problem can belong to; a subject is named by its place in the list. */
export type BookField = BookTextField | 'narration' | `subject.${number}`;

/** What is wrong with the details, by field. An empty field is never wrong. */
export function bookDetailProblems(details: BookDetails): Partial<Record<BookField, BookProblem>> {
  const out: Partial<Record<BookField, BookProblem>> = {};
  const seen = new Set<string>();
  for (const { field } of ISBN_FIELDS) {
    if (!details[field].trim()) continue;
    const isbn = parseIsbn(details[field]);
    if (!isbn) out[field] = 'isbn';
    else if (seen.has(isbn)) out[field] = 'isbnRepeated';
    else seen.add(isbn);
  }
  if (details.publishedOn && !validDate(details.publishedOn)) out.publishedOn = 'date';
  const number = details.seriesNumber.trim();
  if (number && !/^\d+(?:\.\d+)*$/.test(number)) out.seriesNumber = 'seriesNumber';
  else if (number && !details.seriesName.trim()) out.seriesName = 'seriesName';
  details.subjects.forEach((s, i) => {
    if ((s.code.trim() || s.heading.trim()) && !CODE_SHAPE[s.scheme].test(subjectCode(s.code))) out[`subject.${i}`] = 'subjectCode';
  });
  for (const field of ['ageFrom', 'ageTo'] as const) {
    if (details[field].trim() && !/^\d{1,2}$/.test(details[field].trim())) out[field] = 'age';
  }
  if (!out.ageFrom && !out.ageTo && details.ageFrom.trim() && details.ageTo.trim() && Number(details.ageFrom) > Number(details.ageTo)) {
    out.ageTo = 'ageOrder';
  }
  // A name alone does not say whether a person reads, and a copied voice is always somebody's.
  if (details.narratorName.trim() && !details.narration) out.narration = 'narration';
  if (details.narration === 'replica' && !details.narratorName.trim()) out.narratorName = 'narratorName';
  return out;
}

/** The details that can be published: checked, tidied, and nothing else. */
export interface BookFacts {
  editions: Array<{ format: BookFormat; isbn: string }>;
  publisher: string;
  /** YYYY-MM-DD, or empty. */
  publishedOn: string;
  series: { name: string; number: string } | null;
  subjects: BookSubject[];
  keywords: string[];
  /** Paragraphs. */
  description: string[];
  ages: { from: number | null; to: number | null } | null;
  advice: ContentAdvice[];
  adviceNote: string;
  /** Who reads the audiobook, or null when the details do not say. */
  narration: { by: Narration; name: string } | null;
  abridged: boolean;
}

export function bookFacts(details: BookDetails): BookFacts {
  const problems = bookDetailProblems(details);
  const age = (field: 'ageFrom' | 'ageTo') => (details[field].trim() && !problems.ageFrom && !problems.ageTo ? Number(details[field]) : null);
  const from = age('ageFrom');
  const to = age('ageTo');
  const keywords = new Map<string, string>();
  for (const word of details.keywords.split(/[;,\n\u060C\u061B]/).map(line)) {
    if (word && !keywords.has(word.toLowerCase())) keywords.set(word.toLowerCase(), word);
  }
  return {
    editions: ISBN_FIELDS.flatMap(({ field, format }) => {
      const isbn = problems[field] ? null : parseIsbn(details[field]);
      return isbn ? [{ format, isbn }] : [];
    }),
    publisher: line(details.publisher),
    publishedOn: problems.publishedOn ? '' : details.publishedOn,
    series: line(details.seriesName) ? { name: line(details.seriesName), number: problems.seriesNumber ? '' : details.seriesNumber.trim() } : null,
    subjects: details.subjects.flatMap((s, i) => (s.code.trim() && !problems[`subject.${i}`]
      ? [{ scheme: s.scheme, code: subjectCode(s.code), heading: line(s.heading) }] : [])),
    keywords: [...keywords.values()],
    description: details.description.split(/\n+/).map(line).filter(Boolean),
    ages: from === null && to === null ? null : { from, to },
    advice: details.advice,
    adviceNote: line(details.adviceNote),
    narration: details.narration && !problems.narratorName ? { by: details.narration, name: line(details.narratorName) } : null,
    abridged: details.abridged,
  };
}
