/**
 * Character name ideas: the shipped lists are well formed, and ideas follow
 * the gender, country and first letters asked for.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { matchingNames, nameCountries, nameIdeas, parseFirstNames, parseSurnames, seededRandom, type NameLists } from './nameIdeas';

const read = (file: string) => readFileSync(fileURLToPath(new URL(`../data/names/${file}`, import.meta.url)), 'utf-8');

describe('the name lists', () => {
  const first = parseFirstNames(read('first-names.txt'));
  const surnames = parseSurnames(read('surnames.txt'));

  it('hold 500 female and 500 male first names, each once, and 1,000 surnames', () => {
    expect(first.filter((n) => n.sex === 'F')).toHaveLength(500);
    expect(first.filter((n) => n.sex === 'M')).toHaveLength(500);
    expect(new Set(first.map((n) => `${n.sex}${n.name}`)).size).toBe(1000);
    expect(surnames).toHaveLength(1000);
    expect(new Set(surnames).size).toBe(1000);
  });

  it('give every name a country, and draw on every country', () => {
    expect(first.every((n) => n.countries.length > 0)).toBe(true);
    expect(nameCountries(first).sort()).toEqual(['BR', 'CA', 'FR', 'GB', 'IE', 'NO', 'US']);
  });

  it('keep each language’s spelling', () => {
    const names = new Set(first.map((n) => n.name));
    for (const name of ['Maria', 'John', 'José', 'João', 'Françoise', 'Bjørg']) expect(names.has(name)).toBe(true);
    expect(surnames.slice(0, 3)).toEqual(['Smith', 'Johnson', 'Williams']);
    expect(surnames).toContain("O'Brien");
  });
});

describe('name ideas', () => {
  const lists: NameLists = {
    first: parseFirstNames('# comment\nÉmile\tM\tFR CA\nEmma\tF\tGB FR\nEllen\tF\tUS\nOle\tM\tNO\nbad line\n'),
    surnames: parseSurnames('Smith\nGarcia\n'),
  };

  it('match by gender, country and first letters, accents aside', () => {
    expect(matchingNames(lists.first, { sex: null, country: null, startsWith: 'e' }).map((n) => n.name)).toEqual(['Émile', 'Emma', 'Ellen']);
    expect(matchingNames(lists.first, { sex: 'F', country: 'FR', startsWith: '' }).map((n) => n.name)).toEqual(['Emma']);
    expect(matchingNames(lists.first, { sex: 'M', country: null, startsWith: 'em' }).map((n) => n.name)).toEqual(['Émile']);
  });

  it('give different names, with a surname when asked, up to the number wanted', () => {
    const ideas = nameIdeas(lists, { sex: null, country: null, startsWith: '' }, 10, true, () => 0);
    expect(ideas.map((i) => i.first)).toEqual(['Émile', 'Emma', 'Ellen', 'Ole']);
    expect(ideas.every((i) => i.surname === 'Smith')).toBe(true);
    expect(nameIdeas(lists, { sex: 'F', country: null, startsWith: '' }, 1, false, () => 0.99)).toEqual([{ first: 'Ellen', surname: '', sex: 'F' }]);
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
