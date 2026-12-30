import { describe, it, expect } from 'vitest';
import {
  isEmptyRights, newSale, newSource, normalizeRights, rightsTables, saleWarnings, sourceWarnings, storedRights, titlePageSource, withoutBlanks,
  type RightsSale, type SourceWork,
} from './rightsRecord';
import { exportedContent } from './exportPrivacy';

const source = (change: Partial<SourceWork> = {}): SourceWork => ({ ...newSource(), title: 'The Lamp', ...change });
const sale = (change: Partial<RightsSale> = {}): RightsSale => ({ ...newSale(), right: 'translation', ...change });
const now = new Date(2026, 11, 27);

describe('rights record', () => {
  it('reads anything a script holds without failing', () => {
    for (const raw of [undefined, null, 'x', [], { sources: 'x', sales: 4 }, { realPeople: 'maybe', peopleNote: 3 }]) {
      expect(isEmptyRights(normalizeRights(raw))).toBe(true);
    }
    const read = normalizeRights({ sources: [null, { title: 'A', kind: 'opera', status: 'stolen', year: 1922 }], sales: [{ right: 'print', exclusive: 'yes' }] });
    expect(read.sources[1]).toEqual({ ...newSource(), title: 'A' });
    expect(read.sales[0]).toEqual({ ...newSale(), right: 'print' });
  });

  it('comes back from a saved script as it was kept', () => {
    const kept = { sources: [source({ kind: 'book', status: 'licensed', until: '2028-01-01' })], realPeople: 'yes' as const, peopleNote: 'Ann', sales: [sale({ exclusive: true })], includeInExports: true };
    expect(normalizeRights(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
  });

  it('drops works and sales that were never filled in', () => {
    const rights = { sources: [newSource(), source()], realPeople: '' as const, peopleNote: '', sales: [newSale(), { ...newSale(), exclusive: true }], includeInExports: false };
    expect(withoutBlanks(rights).sources).toHaveLength(1);
    expect(withoutBlanks(rights).sales).toHaveLength(1);
    expect(isEmptyRights({ ...rights, sources: [newSource()], sales: [newSale()] })).toBe(true);
    expect(storedRights(rights)).toEqual(withoutBlanks(rights));
    for (const raw of [undefined, null, 'x', { sources: [newSource()] }, { includeInExports: true }]) expect(storedRights(raw)).toBeNull();
  });

  it('stays out of exported files unless the writer includes it', () => {
    const rights = storedRights({ sources: [source()] })!;
    const included = { type: 'doc', _rights: { ...rights, includeInExports: true } };
    expect(exportedContent({ type: 'doc', _rights: rights })).toEqual({ type: 'doc' });
    expect(exportedContent(included)).toBe(included);
    // An older version follows the choice made now, and the distribution list has its own.
    expect(exportedContent(included, { type: 'doc', _rights: rights })).toEqual({ type: 'doc' });
    expect(exportedContent({ ...included, _distribution: { people: [] } })).toEqual(included);
  });
});

describe('warnings', () => {
  it('points at a work without permission, but not at one just added', () => {
    expect(sourceWarnings(newSource(), now)).toEqual([]);
    expect(sourceWarnings(source(), now)[0]).toContain('no permission');
    expect(sourceWarnings(source({ status: 'own' }), now)).toEqual([]);
    expect(sourceWarnings(source({ status: 'licensed' }), now)).toEqual([]);
  });

  it('counts the 95 years of US protection to the end of the year', () => {
    const years = (year: string, at = now) => sourceWarnings(source({ status: 'publicDomain', year }), at).length;
    expect(years('1930')).toBe(1);
    expect(years('1931')).toBe(2);
    expect(years('1931', new Date(2027, 0, 1))).toBe(1);
    expect(years('c. 1955')).toBe(2);
    expect(years('1890 to 1955')).toBe(1);
    expect(years('')).toBe(1);
    expect(years('19551')).toBe(1);
  });

  it('points at agreements that ended, end within 90 days, or end before they start', () => {
    expect(saleWarnings(sale({ until: '2026-12-26' }), now)[0]).toContain('ended on Dec 26, 2026');
    expect(saleWarnings(sale({ until: '2026-12-27' }), now)[0]).toContain('ends on');
    expect(saleWarnings(sale({ until: '2027-03-27' }), now)[0]).toContain('ends on');
    expect(saleWarnings(sale({ until: '2027-03-28' }), now)).toEqual([]);
    expect(saleWarnings(sale({ from: '2028-01-01', until: '2027-01-01' }), now)[0]).toContain('before the start');
    expect(sourceWarnings(source({ status: 'option', until: '2026-01-01' }), now)[0]).toContain('ended');
    // Dates left from an earlier choice are not shown, so they do not count.
    expect(sourceWarnings(source({ status: 'own', until: '2026-01-01' }), now)).toEqual([]);
  });
});

describe('rights tables', () => {
  it('has a table for each part with something in it, every row as wide as its columns', () => {
    const tables = rightsTables({
      sources: [source({ status: 'option', holder: 'Wren & Co', from: '2026-01-01' }), source({ title: 'Old', status: 'publicDomain', holder: 'Hidden' })],
      realPeople: 'yes', peopleNote: 'Ann signed a release', sales: [sale({ language: 'German', territory: 'Germany', buyer: 'Verlag' })], includeInExports: false,
    });
    expect(tables.map((t) => t.title)).toEqual(['Source material', 'Real people', 'Rights sold']);
    for (const table of tables) for (const row of table.rows) expect(row).toHaveLength(table.columns.length);
    expect(tables[0].rows[0]).toEqual(['The Lamp', 'Permission: Optioned\nRights holder: Wren & Co\nStarts: Jan 1, 2026']);
    expect(tables[0].rows[1]).toEqual(['Old', 'Permission: Public domain']);
    expect(tables[2].rows[0][1]).toBe('Language: German\nTerritories: Germany\nSold to: Verlag\nExclusive: No');
    expect(tables[2].notes).toHaveLength(1);
    expect(rightsTables(normalizeRights(null))).toEqual([]);
  });

  it('leaves out the note about real people whenever the dialog hides it', () => {
    const printed = (realPeople: string) => JSON.stringify(rightsTables(normalizeRights({ realPeople, peopleNote: 'Ann signed' })));
    expect(printed('yes')).toContain('Ann signed');
    expect(printed('no')).not.toContain('Ann signed');
    expect(printed('')).toBe('[]');
  });
});

it('reads what the title page says the script is based on', () => {
  expect(titlePageSource({ type: 'doc', content: [{ type: 'titlePage', attrs: { tpBasedOn: 'Based on the novel\nby Ann Lee' } }] })).toBe('Based on the novel by Ann Lee');
  expect(titlePageSource({ type: 'doc', content: [{ type: 'action' }] })).toBe('');
});
