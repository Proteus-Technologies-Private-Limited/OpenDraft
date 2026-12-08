/**
 * Character name ideas: names drawn from the common first names and
 * surnames in data/names (official statistics; see its README), filtered by
 * gender, country and first letters. The lists are loaded only when asked
 * for, so they cost nothing until a writer opens Character Name Ideas.
 */

/** The region code the lists use for names common across the Arab world. */
export const ARAB_WORLD = 'ARAB';

export interface Surname {
  name: string;
  /** ISO codes of the countries it is common in (or ARAB_WORLD). */
  countries: string[];
}

export interface FirstName extends Surname {
  sex: 'F' | 'M';
}

export interface NameLists {
  first: FirstName[];
  surnames: Surname[];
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
const codes = (field = '') => field.split(' ').filter(Boolean);

export function parseFirstNames(text: string): FirstName[] {
  return lines(text).flatMap((line) => {
    const [name, sex, countries] = line.split('\t');
    if (!name || (sex !== 'F' && sex !== 'M')) return [];
    return [{ name, sex, countries: codes(countries) }];
  });
}

export function parseSurnames(text: string): Surname[] {
  return lines(text).map((line) => {
    const [name, countries] = line.split('\t');
    return { name, countries: codes(countries) };
  });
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

/** Letters that have no accent to strip but are read as another letter: "O" finds Øystein. */
const BASE_LETTERS: Record<string, string> = { ø: 'o', đ: 'd', ð: 'd', ł: 'l', ħ: 'h', ı: 'i', æ: 'ae', œ: 'oe', ß: 'ss', þ: 'th' };

/**
 * A name's start, compared without case or accents ("e" finds Émile), the
 * same whatever the interface language (no Turkish dotless i).
 */
const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[øđðłħıæœßþ]/g, (c) => BASE_LETTERS[c]);

export function matchingNames(first: FirstName[], filter: NameFilter): FirstName[] {
  const start = fold(filter.startsWith.trim());
  return first.filter((n) => (!filter.sex || n.sex === filter.sex)
    && (!filter.country || n.countries.includes(filter.country))
    && (!start || fold(n.name).startsWith(start)));
}

/**
 * Where the lists have no surnames for a country, the country or region
 * whose naming customs it shares. Countries left out, where names
 * traditionally have no family name (Indonesia, Myanmar…) or nothing
 * shares its customs, get no surname rather than another country's.
 */
const SURNAMES_FROM: Record<string, string> = {
  ...Object.fromEntries(['AE', 'BH', 'DZ', 'EG', 'IQ', 'JO', 'KW', 'LB', 'LY', 'MA', 'MR', 'OM', 'PK', 'PS', 'QA', 'SA', 'SD', 'SO', 'SY', 'TN', 'YE']
    .map((code) => [code, ARAB_WORLD])),
  AD: 'ES', AW: 'NL', BO: 'PE', CY: 'GR', EC: 'PE', GG: 'GB', GI: 'GB', GL: 'DK', HN: 'GT', HT: 'FR', IM: 'GB',
  JE: 'GB', JM: 'GB', KG: 'KZ', LI: 'CH', MC: 'FR', NC: 'FR', NI: 'CR', NP: 'IN', PA: 'CR', PF: 'FR', PR: 'DO',
  SM: 'IT', TJ: 'KZ', TL: 'PT', UY: 'AR', UZ: 'KZ', VE: 'CO',
};

/** The surnames of `code`, or of the country or region it borrows from; none where it has neither. */
export function surnamesFor(surnames: Surname[], code: string): Surname[] {
  for (const from of [code, SURNAMES_FROM[code]]) {
    const match = from ? surnames.filter((s) => s.countries.includes(from)) : [];
    if (match.length) return match;
  }
  return [];
}

/**
 * The surnames to pair with `first`: those of the country asked for, or else
 * of the first of the first name's countries that has any, so a French first
 * name gets a French surname.
 */
function surnamesForName(surnames: Surname[], first: FirstName, country: string | null): Surname[] {
  for (const code of country ? [country] : first.countries) {
    const match = surnamesFor(surnames, code);
    if (match.length) return match;
  }
  return [];
}

/**
 * `count` different names matching `filter`, picked at random (`random`
 * returns 0 to 1, as Math.random does), each with a surname from its country
 * when asked and there is one. A name given to both sexes comes once.
 */
export function nameIdeas(lists: NameLists, filter: NameFilter, count: number, withSurname: boolean, random: () => number = Math.random): NameIdea[] {
  const pool = [...matchingNames(lists.first, filter)];
  const ideas: NameIdea[] = [];
  while (ideas.length < count && pool.length > 0) {
    const [pick] = pool.splice(Math.floor(random() * pool.length), 1);
    if (ideas.some((idea) => idea.first === pick.name)) continue;
    const choices = withSurname ? surnamesForName(lists.surnames, pick, filter.country) : [];
    const surname = choices.length ? choices[Math.floor(random() * choices.length)].name : '';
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
