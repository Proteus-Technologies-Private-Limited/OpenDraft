import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { bookDetailProblems, bookFacts, normalizeBookDetails, parseIsbn, type BookDetails } from './bookDetails';
import { bookAuthors, bookToJsonLd, bookToOnix, epubDetails, epubIdentifier, narratorCredit, onixMissing, type BookMetadata } from './bookMetadata';
import { bookToEpub } from './bookEpub';
import { proseToEpub } from './epubExporter';

const full = (change: Partial<BookDetails> = {}): BookDetails => normalizeBookDetails({
  isbnEbook: '978-0-306-40615-7', isbnPaperback: '0-14-044913-2', publisher: 'Wren & Co', publishedOn: '2027-03-01',
  seriesName: 'The Harbour <Books>', seriesNumber: '2.5',
  subjects: [
    { scheme: 'bisac', code: 'fic019000', heading: 'FICTION / Literary' },
    { scheme: 'thema', code: 'FBA', heading: 'Modern & contemporary fiction' },
    { scheme: 'thema', code: '1DDU-GB-ESL', heading: '' },
    { scheme: 'thema', code: 'FXB', heading: '' },
  ],
  keywords: 'lighthouse, small town; Lighthouse;\nsea', description: 'A lamp goes out.\n\nMara <climbs> & waits.',
  advice: ['violence', 'grief'], adviceNote: 'storms at sea', ...change,
});
const metadata = (change: Partial<BookDetails> = {}, book: Partial<BookMetadata> = {}): BookMetadata => ({
  title: 'The Lamp', author: 'Ada Wren and Bo Li', language: 'pt-BR', facts: bookFacts(full(change)),
  adviceText: 'Content warnings: violence', narratorText: narratorCredit(bookFacts(full(change)).narration), ...book,
});
const now = new Date('2026-12-23T12:00:00Z');

/** Every value of an element, in order. */
const values = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<${name}[^>]*>([^<]*)</${name}>`, 'g'))].map((m) => m[1]);

describe('parseIsbn', () => {
  it('takes 13 digits with hyphens or spaces, and turns 10 digits into 13', () => {
    expect(parseIsbn('978-0-306-40615-7')).toBe('9780306406157');
    expect(parseIsbn('ISBN-13: 978 0 306 40615 7')).toBe('9780306406157');
    expect(parseIsbn('0-306-40615-2')).toBe('9780306406157');
    expect(parseIsbn('0-8044-2957-X')).toBe('9780804429573');
    expect(parseIsbn('979-8-88645-174-0')).toBe('9798886451740');
  });

  it('refuses a wrong check digit, a wrong length, another barcode and printed music', () => {
    for (const bad of ['978-0-306-40615-8', '0-306-40615-3', '97803064', '4006381333931', '979-0-2600-0043-8', 'none']) {
      expect(parseIsbn(bad), bad).toBeNull();
    }
  });
});

describe('book details', () => {
  it('reads anything a script holds without failing', () => {
    for (const raw of [null, 'x', [], { subjects: 'x', advice: 4 }, { subjects: [null, { scheme: 'other' }], advice: ['nope'], publisher: 7 }]) {
      const details = normalizeBookDetails(raw);
      expect(details).toMatchObject({ publisher: '', subjects: [], advice: [] });
      expect(bookDetailProblems(details)).toEqual({});
    }
  });

  it('finds what needs correcting, and leaves only that out of what is published', () => {
    const details = full({
      isbnEbook: '978-0-306-40615-8', isbnHardcover: '9780140449136', publishedOn: '2027-02-30', seriesNumber: 'two',
      subjects: [{ scheme: 'bisac', code: 'FBA', heading: '' }, { scheme: 'thema', code: 'FBA', heading: '' }, { scheme: 'thema', code: '', heading: '' }],
      ageFrom: '12', ageTo: '9',
    });
    expect(bookDetailProblems(details)).toEqual({
      isbnEbook: 'isbn', isbnHardcover: 'isbnRepeated', publishedOn: 'date', seriesNumber: 'seriesNumber', 'subject.0': 'subjectCode', ageTo: 'ageOrder',
    });
    const facts = bookFacts(details);
    expect(facts.editions).toEqual([{ format: 'paperback', isbn: '9780140449136' }]);
    expect(facts).toMatchObject({ publishedOn: '', series: { name: 'The Harbour <Books>', number: '' }, ages: null });
    expect(facts.subjects.map((s) => s.code)).toEqual(['FBA']);
    expect(bookDetailProblems(full({ seriesName: '' }))).toEqual({ seriesName: 'seriesName' });
  });

  it('separates keywords by semicolon, comma or line, once each', () => {
    expect(bookFacts(full()).keywords).toEqual(['lighthouse', 'small town', 'sea']);
    expect(bookFacts(full({ keywords: 'منارة؛ بحر، مدينة' })).keywords).toEqual(['منارة', 'بحر', 'مدينة']);
  });
});

describe('bookAuthors', () => {
  it('tells several people from one name with a comma in it', () => {
    expect(bookAuthors('Ada Wren & Bo Li')).toEqual(['Ada Wren', 'Bo Li']);
    expect(bookAuthors('A. Wren, B. Li and C. Oyelaran')).toEqual(['A. Wren', 'B. Li', 'C. Oyelaran']);
    expect(bookAuthors('Sam Reed, Jr.')).toEqual(['Sam Reed, Jr.']);
    expect(bookAuthors('Sam Reed, Jr. and Anderson Sand')).toEqual(['Sam Reed, Jr.', 'Anderson Sand']);
    expect(bookAuthors('')).toEqual([]);
  });
});

describe('bookToOnix', () => {
  it('writes one linked record for each ISBN', () => {
    const xml = bookToOnix(metadata(), now);
    expect(values(xml, 'RecordReference')).toEqual(['opendraft.9780306406157', 'opendraft.9780140449136']);
    expect(values(xml, 'IDValue')).toEqual(['9780306406157', '9780140449136', '9780140449136', '9780306406157']);
    expect(xml).toContain('<ProductForm>ED</ProductForm><ProductFormDetail>E101</ProductFormDetail>');
    expect(values(xml, 'PersonName')).toEqual(['Ada Wren', 'Bo Li', 'Ada Wren', 'Bo Li']);
    expect(values(xml, 'LanguageCode')).toEqual(['por', 'por']);
    expect(xml).toContain('<TitleText>The Harbour &lt;Books&gt;</TitleText>');
    expect(xml).toContain('<p>A lamp goes out.</p><p>Mara &lt;climbs&gt; &amp; waits.</p>');
    expect(xml).toContain('<SentDateTime>20261223T120000Z</SentDateTime>');
  });

  it('marks one main subject a list, and gives a Thema qualifier its own scheme', () => {
    const xml = bookToOnix(metadata({ isbnPaperback: '' }), now);
    expect(values(xml, 'SubjectSchemeIdentifier')).toEqual(['10', '93', '94', '93', '20']);
    expect(xml.match(/<MainSubject\/>/g)).toHaveLength(2);
    expect(values(xml, 'SubjectHeadingText').at(-1)).toBe('lighthouse; small town; sea');
  });

  it('says whether the book is out, coming soon or further off', () => {
    const status = (publishedOn: string) => {
      const xml = bookToOnix(metadata({ isbnPaperback: '', publishedOn }), now);
      return [values(xml, 'NotificationType')[0], values(xml, 'PublishingStatus')[0]];
    };
    expect(status('2026-12-23')).toEqual(['03', '04']);
    expect(status('2027-03-01')).toEqual(['02', '02']);
    expect(status('2028-03-01')).toEqual(['01', '02']);
    expect(status('')).toEqual(['01', undefined]);
  });

  it('keeps the adult content rating for adult books, and tells everyone in words', () => {
    const audience = (ageFrom: string, ageTo: string) => {
      const xml = bookToOnix(metadata({ isbnPaperback: '', ageFrom, ageTo }), now);
      expect(xml).toContain('<AudienceDescription>Content warnings: violence</AudienceDescription>');
      return [values(xml, 'AudienceCodeValue'), values(xml, 'AudienceRangePrecision'), values(xml, 'AudienceRangeValue')];
    };
    expect(audience('', '')).toEqual([['01', '04', '12'], [], []]);
    expect(audience('9', '12')).toEqual([['02'], ['03', '04'], ['9', '12']]);
    expect(audience('14', '')).toEqual([['03'], ['03'], ['14']]);
    expect(audience('', '8')).toEqual([['02'], ['04'], ['8']]);
    expect(audience('18', '18')).toEqual([['01', '04', '12'], ['01'], ['18']]);
  });

  it('says what it cannot be written without', () => {
    expect(onixMissing(metadata())).toEqual([]);
    expect(onixMissing(metadata({ isbnEbook: '', isbnPaperback: 'x', publisher: ' ' }))).toEqual(['isbn', 'publisher']);
  });
});

describe('the audiobook', () => {
  const audio = (change: Partial<BookDetails>) => metadata({ isbnAudiobook: '9780804429573', ...change });
  /** The audiobook's own record. */
  const record = (change: Partial<BookDetails>) => bookToOnix(audio(change), now).split('<Product>').find((r) => r.includes('opendraft.9780804429573'))!;

  it('needs to know what reads when a narrator is named, and whose voice a copy is', () => {
    expect(bookDetailProblems(full({ narratorName: 'Sam Reed' }))).toEqual({ narration: 'narration' });
    expect(bookDetailProblems(full({ narration: 'replica' }))).toEqual({ narratorName: 'narratorName' });
    expect(bookDetailProblems(full({ narration: 'ai' }))).toEqual({});
    expect(normalizeBookDetails({ narration: 'robot', abridged: 'yes' })).toMatchObject({ narration: '', abridged: false });
  });

  it('is an audio record that says a person reads it, and only there', () => {
    const xml = bookToOnix(audio({ narration: 'human', narratorName: 'Sam Reed' }), now);
    expect(xml.match(/E07/g)).toHaveLength(1);
    const own = record({ narration: 'human', narratorName: 'Sam Reed' });
    expect(own).toContain('<ProductForm>AJ</ProductForm>');
    expect(own).toContain('<PrimaryContentType>01</PrimaryContentType>');
    expect(own).toContain('<SequenceNumber>3</SequenceNumber><ContributorRole>E07</ContributorRole><PersonName>Sam Reed</PersonName>');
    expect(own).toContain('<EditionType>UBR</EditionType>');
    expect(record({ abridged: true })).toContain('<EditionType>ABR</EditionType>');
  });

  it('labels an AI voice and an authorized replica with their own codes', () => {
    expect(record({ narration: 'ai' })).toContain('<ContributorRole>E07</ContributorRole><UnnamedPersons>07</UnnamedPersons></Contributor>');
    expect(record({ narration: 'ai', narratorName: 'Amir' }))
      .toContain('<UnnamedPersons>07</UnnamedPersons><AlternativeName><NameType>07</NameType><PersonName>Amir</PersonName></AlternativeName>');
    expect(record({ narration: 'replica', narratorName: 'Sam Reed' }))
      .toContain('<UnnamedPersons>08</UnnamedPersons><AlternativeName><NameType>04</NameType><PersonName>Sam Reed</PersonName></AlternativeName>');
  });

  it('is an edition in JSON-LD, with or without an ISBN', () => {
    const editions = (change: Partial<BookDetails>) => JSON.parse(bookToJsonLd(metadata({ narration: 'ai', narratorName: 'Amir', ...change }))).workExample;
    const own = { '@type': 'Audiobook', bookFormat: 'https://schema.org/AudiobookFormat', readBy: { '@type': 'Person', name: 'Amir (AI voice)' }, abridged: false };
    expect(editions({})).toHaveLength(3);
    expect(editions({})[2]).toEqual(own);
    expect(editions({ isbnAudiobook: '9780804429573' })[2]).toEqual({ ...own, isbn: '9780804429573' });
    // Alone, it is still one edition: the book does not become an audiobook.
    const only = JSON.parse(bookToJsonLd(metadata({ narration: 'ai', narratorName: 'Amir', isbnEbook: '', isbnPaperback: '' })));
    expect(only).toMatchObject({ '@type': 'Book', workExample: [own] });
  });
});

describe('bookToJsonLd', () => {
  it('lists editions of one book, its series, subjects and ages', () => {
    const data = JSON.parse(bookToJsonLd(metadata({ ageFrom: '14' })));
    expect(data).toMatchObject({
      '@context': 'https://schema.org', '@type': 'Book', name: 'The Lamp', inLanguage: 'pt-BR', datePublished: '2027-03-01', position: '2.5',
      author: [{ '@type': 'Person', name: 'Ada Wren' }, { '@type': 'Person', name: 'Bo Li' }],
      isPartOf: { '@type': 'BookSeries', name: 'The Harbour <Books>' }, typicalAgeRange: '14-', keywords: ['lighthouse', 'small town', 'sea'],
      workExample: [{ isbn: '9780306406157', bookFormat: 'https://schema.org/EBook' }, { isbn: '9780140449136', bookFormat: 'https://schema.org/Paperback' }],
    });
    expect(data.about[0]).toMatchObject({ name: 'FICTION / Literary', termCode: 'FIC019000' });
    expect(data.isbn).toBeUndefined();
  });

  it('puts a single ISBN on the book, leaves empty fields out, and cannot end a script element', () => {
    const text = bookToJsonLd(metadata({ isbnPaperback: '', description: '</script><b>', subjects: [], keywords: '' }));
    expect(text).not.toContain('<');
    const data = JSON.parse(text);
    expect(data).toMatchObject({ isbn: '9780306406157', bookFormat: 'https://schema.org/EBook', description: '</script><b>' });
    for (const key of ['workExample', 'about', 'keywords', 'typicalAgeRange']) expect(data).not.toHaveProperty(key);
  });
});

describe('book details in the EPUB', () => {
  const opf = async (bytes: Uint8Array) => (await JSZip.loadAsync(bytes)).file('OEBPS/content.opf')!.async('string');

  it('writes the publisher, series and subjects beside the accessibility metadata', async () => {
    const m = metadata({ ageFrom: '9', ageTo: '12' });
    const xml = await opf(await bookToEpub({ title: m.title, author: m.author, sections: [] }, {
      language: 'pt-BR', layout: { chapterStyle: 'classic', ornament: 'rule', dropCaps: false, contents: false },
      matter: { copyright: '', dedication: '', aboutAuthor: '' }, labels: { contents: 'Contents', aboutAuthor: 'About' },
      details: epubDetails(m), identifier: epubIdentifier(m.facts),
    }));
    expect(xml).toContain('<dc:identifier id="bookid">urn:isbn:9780306406157</dc:identifier>');
    expect(xml).toContain('<dc:publisher>Wren &amp; Co</dc:publisher>');
    expect(xml).toContain('<dc:date>2027-03-01</dc:date>');
    expect(xml).toContain('<meta property="belongs-to-collection" id="series">The Harbour &lt;Books&gt;</meta>');
    expect(xml).toContain('<meta refines="#series" property="group-position">2.5</meta>');
    expect(xml).toContain('<dc:subject id="subject1">FICTION / Literary</dc:subject>');
    expect(xml).toContain('<meta refines="#subject1" property="term">FIC019000</meta>');
    expect(xml).toContain('<dc:subject>small town</dc:subject>');
    expect(xml).toContain('<meta property="schema:typicalAgeRange">9-12</meta>');
    expect(xml).toContain('schema:accessibilityFeature');
  });

  it('leaves an EPUB without details as it was, with an id of its own', async () => {
    const xml = await opf(await proseToEpub({ type: 'doc', content: [] }, { title: 'T', language: 'en', contentsLabel: 'C', identifier: 'urn:uuid:t' }));
    expect(xml).toMatch(/<dc:language>en<\/dc:language>\n {4}<meta property="dcterms:modified">/);
    expect(epubIdentifier(bookFacts(full({ isbnEbook: '' })))).toBeUndefined();
  });
});
