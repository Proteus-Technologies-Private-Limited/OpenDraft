/**
 * Character name ideas: the shipped lists are well formed, and ideas follow
 * the gender, country and first letters asked for.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ARAB_WORLD, matchingNames, nameCountries, nameIdeas, parseFirstNames, parseSurnames, seededRandom, type NameLists } from './nameIdeas';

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
});

describe('name ideas', () => {
  const lists: NameLists = {
    first: parseFirstNames('# comment\nÉmile\tM\tFR CA\nEmma\tF\tGB FR\nEllen\tF\tUS\nOle\tM\tNO\nbad line\n'),
    surnames: parseSurnames('Smith\tUS GB\nDupont\tFR\nHansen\tNO\n'),
  };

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

  it('take the surname from the country asked for, or from the first name’s own', () => {
    const french = nameIdeas(lists, { sex: null, country: 'FR', startsWith: '' }, 2, true, () => 0);
    expect(french.map((i) => i.surname)).toEqual(['Dupont', 'Dupont']);
    const unmatched: NameLists = { first: parseFirstNames('Kenji\tM\tJP'), surnames: lists.surnames };
    expect(nameIdeas(unmatched, { sex: null, country: null, startsWith: '' }, 1, true, () => 0)[0].surname).toBe('Smith');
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
