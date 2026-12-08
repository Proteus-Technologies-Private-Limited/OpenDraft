/**
 * Character name ideas: the shipped lists are well formed, and ideas follow
 * the gender, country and first letters asked for.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ARAB_WORLD, matchingNames, nameCountries, nameIdeas, parseFirstNames, parseSurnames, seededRandom, surnamesFor, type NameLists } from './nameIdeas';

const read = (file: string) => readFileSync(fileURLToPath(new URL(`../data/names/${file}`, import.meta.url)), 'utf-8');

describe('the name lists', () => {
  const first = parseFirstNames(read('first-names.txt'));
  const surnames = parseSurnames(read('surnames.txt'));

  it('hold 5,000 female and 5,000 male first names and 5,000 surnames, each once', () => {
    expect(first.filter((n) => n.sex === 'F')).toHaveLength(5000);
    expect(first.filter((n) => n.sex === 'M')).toHaveLength(5000);
    expect(new Set(first.map((n) => `${n.sex}${n.name}`)).size).toBe(10000);
    expect(surnames).toHaveLength(5000);
    expect(new Set(surnames.map((s) => s.name)).size).toBe(5000);
  });

  it('give every name a country, and draw on countries across the world', () => {
    expect(first.every((n) => n.countries.length > 0)).toBe(true);
    expect(surnames.every((s) => s.countries.length > 0)).toBe(true);
    const countries = nameCountries(first);
    for (const code of ['US', 'GB', 'FR', 'DE', 'ES', 'BR', 'IN', 'CN', 'JP', 'KR', 'NG', ARAB_WORLD]) expect(countries).toContain(code);
    expect(new Set(surnames.flatMap((s) => s.countries)).size).toBeGreaterThan(50);
  });

  it('write names in the Latin alphabet, with each language’s spelling', () => {
    const names = new Set(first.map((n) => n.name));
    for (const name of ['Maria', 'John', 'José', 'João', 'Françoise', 'Bjørg', 'Mohammed', 'Priya']) expect(names.has(name)).toBe(true);
    const surnameNames = surnames.map((s) => s.name);
    for (const name of ['Smith', 'García', "O'Brien", 'McCarthy', 'Satō', 'Wang', 'Kim']) expect(surnameNames).toContain(name);
    expect([...names, ...surnameNames].every((n) => /^[\p{Script=Latin}\p{M}' .-]+$/u.test(n))).toBe(true);
  });

  it('hold no placeholders or abbreviations, and no accents a name does not have', () => {
    const all = new Set([...first.map((n) => n.name), ...surnames.map((s) => s.name)]);
    for (const junk of ['Baby', 'Infant', 'Unknown', 'Wm', 'Md', 'Ab', 'Abd', 'Maríano', 'Ortíz']) expect(all.has(junk)).toBe(false);
    for (const name of ['Mariano', 'Ortiz']) expect(all.has(name)).toBe(true);
  });

  it('give every country surnames of its own or of a country or region sharing its customs, but for those whose names have no family name or no source', () => {
    const without = nameCountries(first).filter((code) => surnamesFor(surnames, code).length === 0).sort();
    expect(without).toEqual(NO_SURNAMES);
    expect(surnamesFor(surnames, 'EG').every((s) => s.countries.includes(ARAB_WORLD))).toBe(true);
    expect(surnamesFor(surnames, 'UY').every((s) => s.countries.includes('AR'))).toBe(true);
  });
});

// Countries the lists have first names for but whose ideas come without a surname: where names
// traditionally have no family name (Brunei, Bhutan, Ethiopia, Indonesia, Myanmar, Mongolia,
// Malaysia, Thailand), and where the sources have no surnames and no country shares its customs.
const NO_SURNAMES = ['BN', 'BT', 'CI', 'ET', 'GN', 'GQ', 'GW', 'ID', 'IR', 'LR', 'LT', 'ML', 'MM', 'MN', 'MY', 'NG', 'SL', 'SN', 'TH', 'ZA'];

describe('name ideas', () => {
  const lists: NameLists = {
    first: parseFirstNames('# comment\nÉmile\tM\tFR CA\nEmma\tF\tGB FR\nEllen\tF\tUS\nOle\tM\tNO\nbad line\n'),
    surnames: parseSurnames('Smith\tUS GB\nDupont\tFR\nHansen\tNO\n'),
  };

  it('match first letters the same in every interface language, reading Ø as O, Ł as L and Æ as AE', () => {
    const nordic = parseFirstNames('Øystein\tM\tNO\nŁukasz\tM\tPL\nÆgir\tM\tIS\nİbrahim\tM\tTR\nIrmak\tF\tTR\n');
    const starting = (startsWith: string) => matchingNames(nordic, { sex: null, country: null, startsWith }).map((n) => n.name);
    expect(starting('o')).toEqual(['Øystein']);
    expect(starting('Ł')).toEqual(['Łukasz']);
    expect(starting('ae')).toEqual(['Ægir']);
    expect(starting('I')).toEqual(['İbrahim', 'Irmak']);
  });

  it('match by gender, country and first letters, accents aside', () => {
    expect(matchingNames(lists.first, { sex: null, country: null, startsWith: 'e' }).map((n) => n.name)).toEqual(['Émile', 'Emma', 'Ellen']);
    expect(matchingNames(lists.first, { sex: 'F', country: 'FR', startsWith: '' }).map((n) => n.name)).toEqual(['Emma']);
    expect(matchingNames(lists.first, { sex: 'M', country: null, startsWith: 'em' }).map((n) => n.name)).toEqual(['Émile']);
  });

  it('give different names, with a surname when asked, up to the number wanted', () => {
    const ideas = nameIdeas(lists, { sex: null, country: null, startsWith: '' }, 10, true, () => 0);
    expect(ideas.map((i) => i.first)).toEqual(['Émile', 'Emma', 'Ellen', 'Ole']);
    expect(ideas.map((i) => i.surname)).toEqual(['Dupont', 'Smith', 'Smith', 'Hansen']);
    expect(nameIdeas(lists, { sex: 'F', country: null, startsWith: '' }, 1, false, () => 0.99)).toEqual([{ first: 'Ellen', surname: '', sex: 'F' }]);
  });

  it('give a name used for both sexes once when either is wanted', () => {
    const shared: NameLists = { first: parseFirstNames('Alex\tF\tUS\nAlex\tM\tUS\nSam\tM\tUS'), surnames: [] };
    expect(nameIdeas(shared, { sex: null, country: null, startsWith: '' }, 3, false, () => 0).map((i) => i.first)).toEqual(['Alex', 'Sam']);
  });

  it('take the surname from the country asked for, or from the first name’s own, or from a region sharing its customs', () => {
    const french = nameIdeas(lists, { sex: null, country: 'FR', startsWith: '' }, 2, true, () => 0);
    expect(french.map((i) => i.surname)).toEqual(['Dupont', 'Dupont']);
    const arab: NameLists = { first: parseFirstNames('Omar\tM\tEG'), surnames: parseSurnames('Smith\tUS\nHaddad\tARAB') };
    expect(nameIdeas(arab, { sex: null, country: null, startsWith: '' }, 1, true, () => 0)[0].surname).toBe('Haddad');
  });

  it('leave a name without a surname rather than give it another country’s', () => {
    const unmatched: NameLists = { first: parseFirstNames('Chidi\tM\tNG'), surnames: lists.surnames };
    expect(nameIdeas(unmatched, { sex: null, country: null, startsWith: '' }, 1, true, () => 0)[0].surname).toBe('');
    expect(nameIdeas(unmatched, { sex: null, country: 'NG', startsWith: '' }, 1, true, () => 0)[0].surname).toBe('');
  });
});

describe('a seed', () => {
  it('gives the same ideas again, and another seed others', () => {
    const lists: NameLists = { first: parseFirstNames(Array.from({ length: 50 }, (_, i) => `N${i}\tF\tUS`).join('\n')), surnames: [] };
    const pick = (seed: number) => nameIdeas(lists, { sex: null, country: null, startsWith: '' }, 5, false, seededRandom(seed)).map((i) => i.first);
    expect(pick(7)).toEqual(pick(7));
    expect(pick(7)).not.toEqual(pick(8));
  });
});
