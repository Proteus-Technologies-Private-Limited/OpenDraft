/**
 * Ages by scene: reading dates, working out an age, dating each scene, and
 * the Character Ages report.
 */
import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { ageOn, ageText, cleanStoryDate, headingYear, sceneDates } from './characterAges';
import { characterAgesReport } from './characterAgesReport';
import { breakdownSheetDocument } from './breakdownSheets';
import { jsonBlockText } from './nodeText';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { EMPTY_SCENE_DETAILS, isEmptySceneDetails, readSceneDetails, withStoryDate } from './sceneDetails';
import { savedProfileFields } from '../stores/editorStore';

describe('dates', () => {
  it('keeps a year, a year and month, or a day', () => {
    expect(['1994', ' 1994-6 ', '1994/06/12', '1994.6.2', '312', '۱۹۹۴', '2024-02-29'].map(cleanStoryDate))
      .toEqual(['1994', '1994-06', '1994-06-12', '1994-06-02', '312', '1994', '2024-02-29']);
  });

  it('refuses what is not a date', () => {
    for (const bad of ['', '0', 'June 1994', '1994-13', '1994-00', '2023-02-29', '1994-04-31', '12/06/1994', '12345', null, 1994]) {
      expect(cleanStoryDate(bad)).toBe('');
    }
  });

  it('is kept on the scene and the profile, and cleared when emptied', () => {
    const d = withStoryDate(EMPTY_SCENE_DETAILS, '1994-6-12');
    expect(d.storyDate).toBe('1994-06-12');
    expect(isEmptySceneDetails(d)).toBe(false);
    expect(readSceneDetails(JSON.stringify(d))).toEqual(d);
    expect('storyDate' in withStoryDate(d, '')).toBe(false);
    expect(withStoryDate(d, '1994-06-12')).toBe(d);
    expect(savedProfileFields({ birthDate: '1982-5' }).birthDate).toBe('1982-05');
    expect('birthDate' in savedProfileFields({ birthDate: 'spring' })).toBe(false);
  });
});

describe('an age', () => {
  const age = (born: string, on: string) => {
    const a = ageOn(born, on);
    return a && ageText(a);
  };

  it('is exact to the birthday when both days are known', () => {
    expect(age('1982-06-12', '1994-06-11')).toBe('11');
    expect(age('1982-06-12', '1994-06-12')).toBe('12');
    expect(age('2000-02-29', '2001-02-28')).toBe('0');
    expect(age('2000-02-29', '2001-03-01')).toBe('1');
  });

  it('gives both ages when the birthday may or may not have passed', () => {
    expect(age('1982', '1994')).toBe('11–12');
    expect(age('1982-06', '1994')).toBe('11–12');
    expect(age('1982-06', '1994-07')).toBe('12');
    expect(age('1982', '1994-12-31')).toBe('12');
  });

  it('says so before the birth, and nothing without a date', () => {
    expect(age('1982', '1981')).toBe('Not born yet');
    expect(age('1982', '1982')).toBe('0');
    expect(ageOn('1982', undefined)).toBeNull();
    expect(ageOn(undefined, '1994')).toBeNull();
  });
});

describe('a heading’s year', () => {
  it('is read in brackets or between dashes', () => {
    for (const h of ['INT. BARN - DAY (1994)', 'EXT. FARM - DAY - 1994', 'EXT. FARM - FLASHBACK 1994 - DAY', 'INT. BARN [1994] - DAY', 'INT. BARN - DAY (FLASHBACK, 1994)', 'INT. BARN – FLASHBACK 1994', 'INT. BARN (FLASHBACK - 1994) - DAY']) {
      expect(headingYear(h), h).toBe('1994');
    }
  });

  it('is not any other number', () => {
    for (const h of ['INT. ROOM 1802 - DAY', 'INT. HOTEL - ROOM 1802 - DAY', 'INT. HOTEL (ROOM 1802)', 'INT. BARN - DAY', '1994 HONDA - DAY', 'INT. BARN (1994) - 1996', 'INT. BARN - 1408', 'INT. HOTEL - 1802 - DAY', 'EXT. FARM - 1994 - DAY']) {
      expect(headingYear(h), h).toBe('');
    }
  });
});

describe('scene dates', () => {
  const S = (number: string, extra: { heading?: string; storyDate?: string; storyDay?: string } = {}) => ({ number, heading: 'INT. BARN - DAY', ...extra });

  it('come from the scene, its heading, its story day, then the scene before; a heading\'s year stays with its scene', () => {
    expect(sceneDates([
      S('1'),
      S('2', { storyDate: '2024', storyDay: 'DAY 1' }),
      S('3'),
      S('4', { heading: 'INT. BARN - DAY (1994)' }),
      S('5'),
      S('6', { storyDay: 'DAY 1' }),
      S('7'),
      S('8', { heading: 'INT. BARN - DAY (1994)', storyDate: '1995' }),
    ])).toEqual([
      null,
      { date: '2024', source: 'own' },
      { date: '2024', source: 'scene', scene: '2' },
      { date: '1994', source: 'heading' },
      { date: '2024', source: 'scene', scene: '2' },
      { date: '2024', source: 'scene', scene: '2' },
      { date: '2024', source: 'scene', scene: '2' },
      { date: '1995', source: 'own' },
    ]);
  });
});

const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });
const scene = (heading: string, details: Record<string, unknown>, ...speakers: string[]) => [
  T('sceneHeading', heading, { sceneDetails: { costumes: {}, present: [], lookId: null, setting: '', ...details } }),
  ...speakers.flatMap((s) => [T('character', s), T('dialogue', 'Yes.')]),
];
const INPUT = {
  doc: { type: 'doc', content: [
    ...scene('INT. ATTIC - DAY', {}, 'MAYA'),
    ...scene('INT. KITCHEN - DAY', { storyDate: '2024-09-01', storyDay: 'DAY 1' }, 'MAYA (V.O.)', 'TOM'),
    ...scene('EXT. FARM - DAY (1994)', { present: ['MAYA', 'SAM'] }, 'TOM'),
    ...scene('INT. KITCHEN - NIGHT', { storyDay: 'DAY 1' }, 'MAYA'),
  ] } as JSONContent,
  characterProfiles: [{ name: 'MAYA', birthDate: '1982-06-12' }, { name: 'TOM', birthDate: '2001' }] as never,
  tags: [],
  tagCategories: [],
  timing: DEFAULT_TIMING_OPTIONS,
};

describe('the Character Ages report', () => {
  it('lists each character’s ages, youngest first, with their scenes and dates', () => {
    const table = characterAgesReport(INPUT);
    expect(table.rows).toEqual([
      ['MAYA', '1982-06-12', '11–12', '1994', 1, '3'],
      ['MAYA', '1982-06-12', '42', '2024-09-01', 2, '2, 4'],
      ['MAYA', '1982-06-12', '(no date)', '', 1, '1'],
      ['TOM', '2001', 'Not born yet', '1994', 1, '3'],
      ['TOM', '2001', '22–23', '2024-09-01', 1, '2'],
    ]);
    expect(table.columns).toHaveLength(table.rows[0].length);
    expect(table.summary).toBe('Characters: 2 · No date of birth: 1 · Scenes without a date: 1');
  });

  it('puts the ages on the breakdown sheets, and the date where the scene gives one', () => {
    const lines = (breakdownSheetDocument(INPUT, 'Harvest').content ?? []).map((n) => jsonBlockText(n));
    expect(lines).toContain('• MAYA · Age 42');
    expect(lines).toContain('• MAYA (not speaking) · Age 11–12');
    expect(lines).toContain('• TOM · Not born yet');
    expect(lines).toContain('• SAM (not speaking)');
    expect(lines.filter((l) => l.startsWith('Date in the story'))).toEqual(['Date in the story: 2024-09-01', 'Date in the story: 1994']);
  });

  it('leaves a heading\'s year off the sheets when no one has a date of birth', () => {
    const lines = (breakdownSheetDocument({ ...INPUT, characterProfiles: [] }, 'Harvest').content ?? []).map((n) => jsonBlockText(n));
    expect(lines.filter((l) => l.startsWith('Date in the story'))).toEqual(['Date in the story: 2024-09-01']);
  });
});
