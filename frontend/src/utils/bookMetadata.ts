/**
 * A book's details as other software reads them: the EPUB's package metadata,
 * an ONIX for Books 3.0 message for distributors and shops, and Schema.org
 * Book JSON-LD for the author's own website.
 *
 * ONIX is written as release 3.0 with reference tags, which every ONIX 3
 * recipient takes; the same elements are valid in 3.1. Each ISBN is one
 * product, linked to the book's other formats. Prices and suppliers are left
 * out: they are settled with each distributor.
 */
import type { JSONContent } from '@tiptap/core';
import { t } from '../i18n';
import { escapeXml as esc, type EpubDetails } from './epubExporter';
import { bookFacts, readBookDetails, type BookDetails, type BookFacts, type BookFormat, type BookSubject, type ContentAdvice } from './bookDetails';
import { bookLanguage, type Book } from './bookModel';
import { writerLanguage } from './documentLanguage';
import { baseLanguage } from './languageNames';

export interface BookMetadata {
  title: string;
  author: string;
  /** BCP 47, or null when neither the writer nor the text says. */
  language: string | null;
  facts: BookFacts;
  /** The content warnings as one sentence for readers, or empty. */
  adviceText: string;
  /** The audiobook's narrator as a shop credits them, "Amir (AI voice)", or empty. */
  narratorText: string;
}

/** The narrator's credit, with the label that says a voice is not a person reading. */
export function narratorCredit(narration: BookFacts['narration']): string {
  if (!narration) return '';
  const { by, name } = narration;
  if (by === 'human') return name;
  if (by === 'ai') return name ? t('tools:bookDetails.credit.ai', { name }) : t('tools:bookDetails.credit.aiUnnamed');
  return t('tools:bookDetails.credit.replica', { name });
}

/** The open script's book with the details kept in it, ready to be written into a file. */
export const readBookMetadata = (doc: JSONContent, book: Book): BookMetadata => bookMetadata(doc, book, readBookDetails());

export function bookMetadata(doc: JSONContent, book: Book, details: BookDetails): BookMetadata {
  const facts = bookFacts(details);
  const warnings = [...facts.advice.map((a) => t(`tools:bookDetails.advice.${a}`)), ...(facts.adviceNote ? [facts.adviceNote] : [])];
  return {
    title: book.title || t('common:untitled'),
    author: book.author,
    language: writerLanguage(doc) ?? bookLanguage(book),
    facts,
    adviceText: warnings.length ? t('tools:bookDetails.adviceText', { warnings: warnings.join('; ') }) : '',
    narratorText: narratorCredit(facts.narration),
  };
}

/**
 * The people in a title page's author line: "Ada Wren & Bo Li",
 * "A. Wren, B. Li and C. Oyelaran". A comma alone may belong to a name
 * ("Sam Reed, Jr."), so it only separates people when another word does too.
 */
export function bookAuthors(line: string): string[] {
  const people = line.split(/\s*[&;]\s*|\s+and\s+/i);
  return (people.length > 1 ? people.flatMap((p) => p.split(/,(?!\s*(?:jr|sr|ii|iii|iv|ph\.?d|m\.?d)\b)\s*/i)) : people)
    .map((p) => p.trim()).filter(Boolean);
}

/** "9-12", "14-" or "-8", as Schema.org writes an age range. */
const ageRange = ({ from, to }: NonNullable<BookFacts['ages']>) => `${from ?? ''}-${to ?? ''}`;

const SCHEME_NAMES: Record<BookSubject['scheme'], string> = { bisac: 'BISAC', thema: 'THEMA' };

export function epubDetails({ facts, adviceText }: BookMetadata): EpubDetails {
  return {
    publisher: facts.publisher,
    published: facts.publishedOn,
    description: facts.description.join('\n\n'),
    series: facts.series ?? undefined,
    subjects: [
      ...facts.subjects.map((s) => ({ text: s.heading || s.code, authority: SCHEME_NAMES[s.scheme], term: s.code })),
      ...facts.keywords.map((text) => ({ text })),
    ],
    ageRange: facts.ages ? ageRange(facts.ages) : '',
    contentRating: adviceText,
  };
}

/** The e-book's own ISBN as an EPUB identifier; without one the file gets a random id. */
export function epubIdentifier(facts: BookFacts): string | undefined {
  const isbn = facts.editions.find((e) => e.format === 'ebook')?.isbn;
  return isbn && `urn:isbn:${isbn}`;
}

// ── Schema.org ──────────────────────────────────────────────────────────────

const SCHEMA_FORMAT: Record<BookFormat, string> = {
  ebook: 'https://schema.org/EBook', paperback: 'https://schema.org/Paperback', hardcover: 'https://schema.org/Hardcover',
  audiobook: 'https://schema.org/AudiobookFormat',
};
const SCHEMA_SCHEME: Record<BookSubject['scheme'], string> = { bisac: 'BISAC Subject Headings', thema: 'Thema' };

export function bookToJsonLd(book: BookMetadata): string {
  const { facts } = book;
  const authors = bookAuthors(book.author).map((name) => ({ '@type': 'Person', name }));
  const edition = (format: BookFormat, isbn?: string) => ({
    '@type': format === 'audiobook' ? 'Audiobook' : 'Book',
    isbn,
    bookFormat: SCHEMA_FORMAT[format],
    ...(format === 'audiobook' ? {
      readBy: book.narratorText ? { '@type': 'Person', name: book.narratorText } : undefined,
      abridged: facts.abridged,
    } : {}),
  });
  const editions = facts.editions.map((e) => edition(e.format, e.isbn));
  // Many audiobooks have no ISBN; one whose narrator is known is still an edition.
  if (facts.narration && !facts.editions.some((e) => e.format === 'audiobook')) editions.push(edition('audiobook'));
  // One format is the book itself; several are editions of it, and an audiobook always is.
  const own = editions.length === 1 && editions[0].bookFormat !== SCHEMA_FORMAT.audiobook ? editions[0] : null;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Book',
    name: book.title,
    author: authors.length > 1 ? authors : authors[0],
    inLanguage: book.language ?? undefined,
    description: facts.description.join('\n\n') || undefined,
    publisher: facts.publisher ? { '@type': 'Organization', name: facts.publisher } : undefined,
    datePublished: facts.publishedOn || undefined,
    isPartOf: facts.series ? { '@type': 'BookSeries', name: facts.series.name } : undefined,
    position: facts.series?.number || undefined,
    about: facts.subjects.length ? facts.subjects.map((s) => ({
      '@type': 'DefinedTerm',
      name: s.heading || s.code,
      termCode: s.code,
      inDefinedTermSet: { '@type': 'DefinedTermSet', name: SCHEMA_SCHEME[s.scheme] },
    })) : undefined,
    keywords: facts.keywords.length ? facts.keywords : undefined,
    typicalAgeRange: facts.ages ? ageRange(facts.ages) : undefined,
    contentRating: book.adviceText ? { '@type': 'Rating', ratingExplanation: book.adviceText } : undefined,
    ...own,
    workExample: editions.length && !own ? editions : undefined,
  };
  // Safe inside a web page's <script>, whatever the description says.
  return `${JSON.stringify(data, null, 2).replace(/</g, '\\u003c')}\n`;
}

// ── ONIX ────────────────────────────────────────────────────────────────────

/** ISO 639-2/B, which ONIX uses for languages (List 74), by ISO 639-1 code. */
const ONIX_LANGUAGE: Record<string, string> = {
  ar: 'ara', bg: 'bul', bn: 'ben', ca: 'cat', cs: 'cze', cy: 'wel', da: 'dan', de: 'ger', el: 'gre', en: 'eng', es: 'spa',
  et: 'est', eu: 'baq', fa: 'per', fi: 'fin', fr: 'fre', ga: 'gle', gl: 'glg', gu: 'guj', he: 'heb', hi: 'hin', hr: 'hrv',
  hu: 'hun', id: 'ind', is: 'ice', it: 'ita', ja: 'jpn', kn: 'kan', ko: 'kor', lt: 'lit', lv: 'lav', ml: 'mal', mr: 'mar',
  ms: 'may', nb: 'nob', ne: 'nep', nl: 'dut', nn: 'nno', no: 'nor', or: 'ori', pa: 'pan', pl: 'pol', pt: 'por', ro: 'rum',
  ru: 'rus', si: 'sin', sk: 'slo', sl: 'slv', sr: 'srp', sv: 'swe', sw: 'swa', ta: 'tam', te: 'tel', th: 'tha', tr: 'tur',
  uk: 'ukr', ur: 'urd', vi: 'vie', zh: 'chi',
};

/** List 150, and List 175 for the e-book's file format. */
const ONIX_FORM: Record<BookFormat, string> = {
  ebook: '<ProductForm>ED</ProductForm><ProductFormDetail>E101</ProductFormDetail>',
  paperback: '<ProductForm>BC</ProductForm>',
  hardcover: '<ProductForm>BB</ProductForm>',
  audiobook: '<ProductForm>AJ</ProductForm>',
};

/** List 203, the ONIX Adult Audience Rating. */
const ONIX_ADVICE: Record<ContentAdvice, string> = {
  sex: '03', violence: '04', drugs: '05', language: '06', intolerance: '07', abuse: '08', selfHarm: '09', animalCruelty: '10',
  illness: '11', grief: '12', suicide: '13',
};

/** List 27. A Thema qualifier has a scheme of its own, told by its first digit. */
const onixScheme = (s: BookSubject) =>
  (s.scheme === 'bisac' ? '10' : /^[1-6]/.test(s.code) ? String(93 + Number(s.code[0])) : '93');

const tag = (name: string, value: string) => `<${name}>${esc(value)}</${name}>`;

const personName = (name: string) => tag('PersonName', name);

/**
 * "Read by" (List 17, E07). A synthesized voice is an unnamed person from List
 * 19, with its brand name (List 18, 07) or the real person's name (04) beside it.
 */
function onixNarrator({ narration }: BookFacts, sequence: number): string[] {
  if (!narration) return [];
  const { by, name } = narration;
  // A person who is not named: List 19's "unknown" would be wrong, so nothing is said.
  if (by === 'human' && !name) return [];
  const alternative = name ? `<AlternativeName>${tag('NameType', by === 'ai' ? '07' : '04')}${personName(name)}</AlternativeName>` : '';
  const who = by === 'human' ? personName(name) : `${tag('UnnamedPersons', by === 'ai' ? '07' : '08')}${alternative}`;
  return [`<Contributor>${tag('SequenceNumber', String(sequence))}${tag('ContributorRole', 'E07')}${who}</Contributor>`];
}

function onixSubjects(facts: BookFacts): string[] {
  const main = new Set<string>();
  const out = facts.subjects.map((s) => {
    const scheme = onixScheme(s);
    // The first category from each list is the main one; a qualifier never is.
    const isMain = (scheme === '10' || scheme === '93') && !main.has(scheme);
    if (isMain) main.add(scheme);
    return `<Subject>${isMain ? '<MainSubject/>' : ''}${tag('SubjectSchemeIdentifier', scheme)}${tag('SubjectCode', s.code)}${s.heading ? tag('SubjectHeadingText', s.heading) : ''}</Subject>`;
  });
  if (facts.keywords.length) {
    out.push(`<Subject>${tag('SubjectSchemeIdentifier', '20')}${tag('SubjectHeadingText', facts.keywords.join('; '))}</Subject>`);
  }
  return out;
}

/** List 28: general/adult, children (to about 12) or teenage; null when the details do not say. */
function onixAudience({ ages, advice }: BookFacts): '01' | '02' | '03' | null {
  if (!ages) return advice.length ? '01' : null;
  const youngest = ages.from ?? 0;
  if (youngest >= 18) return '01';
  return youngest >= 12 || (ages.from === null && ages.to! > 12) ? '03' : '02';
}

function onixAudiences({ facts, adviceText }: BookMetadata): string[] {
  const audience = onixAudience(facts);
  const audienceOf = (type: string, value: string) => `<Audience>${tag('AudienceCodeType', type)}${tag('AudienceCodeValue', value)}</Audience>`;
  const bound = (precision: string, age: number) => `${tag('AudienceRangePrecision', precision)}${tag('AudienceRangeValue', String(age))}`;
  const { ages } = facts;
  let range = '';
  if (ages) {
    if (ages.from !== null && ages.from === ages.to) range = bound('01', ages.from);
    else range = `${ages.from === null ? '' : bound('03', ages.from)}${ages.to === null ? '' : bound('04', ages.to)}`;
  }
  return [
    ...(audience ? [audienceOf('01', audience)] : []),
    // ONIX keeps its rating for general adult books; the sentence below reaches everyone.
    ...(audience === '01' ? facts.advice.map((a) => audienceOf('22', ONIX_ADVICE[a])) : []),
    // Qualifier 17 is interest age in years: whom the book suits, not how well they must read.
    ...(range ? [`<AudienceRange>${tag('AudienceRangeQualifier', '17')}${range}</AudienceRange>`] : []),
    ...(adviceText ? [tag('AudienceDescription', adviceText)] : []),
  ];
}

const identifier = (isbn: string) => `<ProductIdentifier>${tag('ProductIDType', '15')}${tag('IDValue', isbn)}</ProductIdentifier>`;

const localDay = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
/** ONIX: "advance" records start about six months before publication. */
const ADVANCE_MS = 183 * 24 * 60 * 60 * 1000;

/** What an ONIX message cannot be written without. */
export function onixMissing({ facts }: BookMetadata): Array<'isbn' | 'publisher'> {
  return [...(facts.editions.length ? [] : ['isbn' as const]), ...(facts.publisher ? [] : ['publisher' as const])];
}

/** The book as an ONIX for Books 3.0 message. Check `onixMissing` first. */
export function bookToOnix(book: BookMetadata, now: Date = new Date()): string {
  const { facts } = book;
  const day = facts.publishedOn;
  const published = !!day && day <= localDay(now);
  const soon = !!day && new Date(`${day}T00:00:00`).getTime() - now.getTime() <= ADVANCE_MS;
  const language = book.language ? ONIX_LANGUAGE[baseLanguage(book.language)] : undefined;
  const titleElement = (level: string, inner: string, sequence = '') => `<TitleElement>${sequence}${tag('TitleElementLevel', level)}${inner}</TitleElement>`;
  const { series } = facts;
  const collection = series
    ? `<Collection>${tag('CollectionType', '10')}${series.number
      ? `<CollectionSequence>${tag('CollectionSequenceType', '02')}${tag('CollectionSequenceNumber', series.number)}</CollectionSequence>` : ''
    }<TitleDetail>${tag('TitleType', '01')}${titleElement('02', tag('TitleText', series.name))}</TitleDetail></Collection>`
    : '<NoCollection/>';
  const authors = bookAuthors(book.author);
  const descriptive = (format: BookFormat) => [
    collection,
    `<TitleDetail>${tag('TitleType', '01')}${titleElement('01', tag('TitleText', book.title))}</TitleDetail>`,
    ...authors.map((name, i) =>
      `<Contributor>${tag('SequenceNumber', String(i + 1))}${tag('ContributorRole', 'A01')}${personName(name)}</Contributor>`),
    ...(format === 'audiobook' ? [...onixNarrator(facts, authors.length + 1), tag('EditionType', facts.abridged ? 'ABR' : 'UBR')] : []),
    ...(language ? [`<Language>${tag('LanguageRole', '01')}${tag('LanguageCode', language)}</Language>`] : []),
    ...onixSubjects(facts),
    ...onixAudiences(book),
  ];
  const products = facts.editions.map(({ format, isbn }) => {
    const others = facts.editions.filter((e) => e.isbn !== isbn);
    return `  <Product>
    ${tag('RecordReference', `opendraft.${isbn}`)}
    ${tag('NotificationType', published ? '03' : soon ? '02' : '01')}
    ${identifier(isbn)}
    <DescriptiveDetail>
      <ProductComposition>00</ProductComposition>
      ${ONIX_FORM[format]}
      <PrimaryContentType>${format === 'audiobook' ? '01' : '10'}</PrimaryContentType>
      ${descriptive(format).join('\n      ')}
    </DescriptiveDetail>${facts.description.length ? `
    <CollateralDetail>
      <TextContent><TextType>03</TextType><ContentAudience>00</ContentAudience><Text textformat="05">${facts.description.map((p) => tag('p', p)).join('')}</Text></TextContent>
    </CollateralDetail>` : ''}
    <PublishingDetail>
      <Publisher><PublishingRole>01</PublishingRole>${tag('PublisherName', facts.publisher)}</Publisher>${day ? `
      ${tag('PublishingStatus', published ? '04' : '02')}
      <PublishingDate><PublishingDateRole>01</PublishingDateRole><Date dateformat="00">${day.replace(/-/g, '')}</Date></PublishingDate>` : ''}
    </PublishingDetail>${others.length ? `
    <RelatedMaterial>
      ${others.map((e) => `<RelatedProduct><ProductRelationCode>06</ProductRelationCode>${identifier(e.isbn)}${ONIX_FORM[e.format]}</RelatedProduct>`).join('\n      ')}
    </RelatedMaterial>` : ''}
  </Product>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<ONIXMessage release="3.0" xmlns="http://ns.editeur.org/onix/3.0/reference">
  <Header>
    <Sender>${tag('SenderName', facts.publisher)}</Sender>
    ${tag('SentDateTime', now.toISOString().replace(/[-:]|\.\d+/g, ''))}
  </Header>
${products.join('\n')}
</ONIXMessage>
`;
}
