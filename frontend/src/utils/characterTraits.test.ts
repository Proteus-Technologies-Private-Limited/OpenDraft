import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import {
  MAX_TRAIT_FIELDS, cleanTraitName, cleanTraits, mergeTraits, traitNames, traitValue, withTrait, withoutTrait,
} from './characterTraits';
import { renameCharacterData, savedProfileFields, type CharacterProfile } from '../stores/editorStore';
import { BUILT_IN_REPORTS, type ReportInput } from './scriptReports';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';

describe('character fields', () => {
  it('cleans names and saved values', () => {
    expect(cleanTraitName('  Age   range ')).toBe('Age range');
    expect(cleanTraits({ ' Ethnicity ': ' Tamil ', Disability: '', bad: 3, '': 'x' })).toEqual({ Ethnicity: 'Tamil', Disability: '' });
    expect(cleanTraits(['x'])).toEqual({});
    expect(cleanTraits(null)).toEqual({});
  });

  it('lists every field once, in first-seen order, and reads values without regard to case', () => {
    const profiles: { traits?: Record<string, string> }[] = [{ traits: { Ethnicity: 'Tamil' } }, { traits: { ethnicity: 'Irish', Disability: 'Deaf' } }, {}];
    expect(traitNames(profiles)).toEqual(['Ethnicity', 'Disability']);
    expect(traitValue(profiles[1], 'Ethnicity')).toBe('Irish');
    expect(traitValue(undefined, 'Ethnicity')).toBe('');
  });

  it('sets, renames-in-place and removes fields', () => {
    expect(withTrait({ ethnicity: 'Tamil' }, 'Ethnicity', 'Irish')).toEqual({ ethnicity: 'Irish' });
    expect(withTrait(undefined, ' Age  range ', '30s')).toEqual({ 'Age range': '30s' });
    expect(withoutTrait({ Ethnicity: 'Tamil', Disability: '' }, 'ethnicity')).toEqual({ Disability: '' });
  });

  it('merges with the target winning and gaps filled from the source', () => {
    expect(mergeTraits({ A: 'x', B: '' }, { B: 'y', C: 'z' })).toEqual({ A: 'x', B: 'y', C: 'z' });
    expect(mergeTraits(undefined, undefined)).toBeUndefined();
  });

  it('survives a save and a merge of two characters', () => {
    expect(savedProfileFields(JSON.parse(JSON.stringify({ name: 'A', traits: { Ethnicity: 'Tamil' } }))).traits).toEqual({ Ethnicity: 'Tamil' });
    expect(savedProfileFields({ name: 'A' }).traits).toBeUndefined();
    const data = renameCharacterData({
      characterProfiles: [
        { name: 'MAYA', images: [], traits: { Ethnicity: '' } } as unknown as CharacterProfile,
        { name: 'MAYA K', images: [], traits: { Ethnicity: 'Tamil', Disability: 'Deaf' } } as unknown as CharacterProfile,
      ],
      characterRelationships: [], tags: [],
    }, 'MAYA K', 'MAYA');
    expect(data.characterProfiles).toHaveLength(1);
    expect(data.characterProfiles[0].traits).toEqual({ Ethnicity: 'Tamil', Disability: 'Deaf' });
  });
});

const el = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({
  type, content: [{ type: 'text', text }], ...(attrs ? { attrs } : {}),
});
const doc: JSONContent = {
  type: 'doc',
  content: [
    el('sceneHeading', 'INT. KITCHEN - NIGHT', { sceneNumber: '1' }),
    el('action', 'Maya cooks. Dev watches.'),
    el('character', 'MAYA'),
    el('dialogue', 'One two three four.'),
    el('sceneHeading', 'EXT. ROOF - DAY', { sceneNumber: '2' }),
    el('character', 'DEV'),
    el('dialogue', 'Five six.'),
    el('character', 'SAM'),
    el('dialogue', 'Seven eight.'),
  ],
};
const input: ReportInput = {
  doc, tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS,
  characterProfiles: [
    { name: 'MAYA', gender: 'Female', traits: { Ethnicity: 'Tamil' } },
    { name: 'DEV', gender: 'Male', traits: { Ethnicity: 'tamil' } },
    { name: 'SAM', gender: '' },
  ] as unknown as CharacterProfile[],
};
const build = (id: string) => BUILT_IN_REPORTS.find((r) => r.id === id)!.build(input);

describe('Representation report', () => {
  it('groups dialogue and scenes by gender and by each field, unset last', () => {
    const table = build('representation');
    const rows = table.rows.map((r) => [r[0], r[1], r[2], r[4], r[5], r[6], r[9]]);
    expect(rows).toEqual([
      ['Gender', 'Female', 1, 4, '50.0%', 1, 'MAYA'],
      ['Gender', 'Male', 1, 2, '25.0%', 2, 'DEV'],
      ['Gender', 'Not set', 1, 2, '25.0%', 1, 'SAM'],
      ['Ethnicity', 'Tamil', 2, 6, '75.0%', 2, 'DEV, MAYA'],
      ['Ethnicity', 'Not set', 1, 2, '25.0%', 1, 'SAM'],
    ]);
  });

  it('finds a profile whose name is spelt differently from its cue', () => {
    const profiles = input.characterProfiles.map((p) => (p.name === 'MAYA' ? { ...p, name: ' maya  (V.O.)' } : p));
    const table = BUILT_IN_REPORTS.find((r) => r.id === 'representation')!.build({ ...input, characterProfiles: profiles });
    expect(table.rows[0].slice(0, 3)).toEqual(['Gender', 'Female', 1]);
    expect(table.rows[0][9]).toBe('MAYA');
  });
});

describe('field names that are not ordinary keys', () => {
  it('drops __proto__, constructor and prototype wherever a name comes in', () => {
    const raw = JSON.parse('{"__proto__": "x", "constructor": "y", "prototype": "z", "Age": "40s"}');
    expect(cleanTraits(raw)).toEqual({ Age: '40s' });
    expect(withTrait({}, '__proto__', 'x')).toEqual({});
    expect(Object.getPrototypeOf(withTrait({}, '__proto__', 'x'))).toBe(Object.prototype);
    expect(traitValue({ traits: {} }, 'constructor')).toBe('');
  });

  it('adds no field past the limit, but still edits one that exists', () => {
    const full = Object.fromEntries(Array.from({ length: MAX_TRAIT_FIELDS }, (_, i) => [`F${i}`, '']));
    expect(withTrait(full, 'One more', 'x')).toBe(full);
    expect(withTrait(full, 'f0', 'x').F0).toBe('x');
  });
});

describe('First Appearances report', () => {
  it('lists each character by the scene they are first in, and where they first speak', () => {
    const table = build('first-appearances');
    expect(table.rows).toEqual([
      ['DEV', '1', 'INT. KITCHEN - NIGHT', 'Silent', '2', 2],
      ['MAYA', '1', 'INT. KITCHEN - NIGHT', 'Speaks', '1', 1],
      ['SAM', '2', 'EXT. ROOF - DAY', 'Speaks', '2', 1],
    ]);
  });
});

describe('a field the script already lists', () => {
  it('is refused on a profile that is already full, so nothing accepted is lost on reload', () => {
    const full = Object.fromEntries(Array.from({ length: MAX_TRAIT_FIELDS }, (_, i) => [`Field ${i}`, 'x']));
    expect(withTrait(full, 'Accent', 'Irish')).toBe(full);
    // Save and reload: what withTrait accepts, cleanTraits keeps.
    const roomy = Object.fromEntries(Array.from({ length: MAX_TRAIT_FIELDS - 1 }, (_, i) => [`Field ${i}`, 'x']));
    const saved = JSON.parse(JSON.stringify(withTrait(roomy, 'Accent', 'Irish')));
    expect(cleanTraits(saved)).toMatchObject({ Accent: 'Irish' });
    expect(Object.keys(cleanTraits(saved))).toHaveLength(MAX_TRAIT_FIELDS);
  });

  it('merges a field named like an inherited property', () => {
    expect(mergeTraits({ toString: 'kept' }, {})).toEqual({ toString: 'kept' });
    expect(mergeTraits({ constructor: '' }, {})).toEqual({ constructor: '' });
  });
});

