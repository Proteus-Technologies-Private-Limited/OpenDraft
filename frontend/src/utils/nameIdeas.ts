/**
 * Character name ideas: names drawn from the common first names and
 * surnames in data/names (official statistics; see its README), filtered by
 * gender, country and first letters. The lists are loaded only when asked
 * for, so they cost nothing until a writer opens Character Name Ideas.
 */

export interface FirstName {
  name: string;
  sex: 'F' | 'M';
  /** ISO codes of the countries it is common in, most common there first. */
  countries: string[];
}

export interface NameLists {
  first: FirstName[];
  surnames: string[];
}

export interface NameFilter {
  sex: 'F' | 'M' | null;
  country: string | null;
  /** The first letters the name starts with; empty for any. */
  startsWith: string;
}

export interface NameIdea {
  first: string;
  surname: string;
  sex: 'F' | 'M';
}

const lines = (text: string) => text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

export function parseFirstNames(text: string): FirstName[] {
  return lines(text).flatMap((line) => {
    const [name, sex, countries = ''] = line.split('\t');
    if (!name || (sex !== 'F' && sex !== 'M')) return [];
    return [{ name, sex, countries: countries.split(' ').filter(Boolean) }];
  });
}

export function parseSurnames(text: string): string[] {
  return lines(text);
}

let loading: Promise<NameLists> | null = null;

/** The name lists, read once and kept. */
export function loadNameLists(): Promise<NameLists> {
  loading ??= Promise.all([
    import('../data/names/first-names.txt?raw'),
    import('../data/names/surnames.txt?raw'),
  ]).then(([first, surnames]) => ({ first: parseFirstNames(first.default), surnames: parseSurnames(surnames.default) }))
    .catch((err) => {
      loading = null;
      throw err;
    });
  return loading;
}

/** The countries the first names come from, in the order they first appear. */
export function nameCountries(first: FirstName[]): string[] {
  return [...new Set(first.flatMap((n) => n.countries))];
}

/** A name's start, compared without case or accents: "e" finds Émile. */
const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase();

export function matchingNames(first: FirstName[], filter: NameFilter): FirstName[] {
  const start = fold(filter.startsWith.trim());
  return first.filter((n) => (!filter.sex || n.sex === filter.sex)
    && (!filter.country || n.countries.includes(filter.country))
    && (!start || fold(n.name).startsWith(start)));
}

/**
 * `count` different names matching `filter`, picked at random (`random`
 * returns 0 to 1, as Math.random does), each with a surname when asked.
 */
export function nameIdeas(lists: NameLists, filter: NameFilter, count: number, withSurname: boolean, random: () => number = Math.random): NameIdea[] {
  const pool = [...matchingNames(lists.first, filter)];
  const ideas: NameIdea[] = [];
  while (ideas.length < count && pool.length > 0) {
    const [pick] = pool.splice(Math.floor(random() * pool.length), 1);
    const surname = withSurname && lists.surnames.length ? lists.surnames[Math.floor(random() * lists.surnames.length)] : '';
    ideas.push({ first: pick.name, surname, sex: pick.sex });
  }
  return ideas;
}

/** A repeatable stream of numbers from 0 to 1 for `seed` (mulberry32), so the same seed gives the same ideas. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
