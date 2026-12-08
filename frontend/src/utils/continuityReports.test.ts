/**
 * Story days and the shot list: the story day kept with a scene's details,
 * the continuity it lets a report check, and every shot with who is in it.
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { shotListReport, storyDaysReport } from './continuityReports';
import { isEmptySceneDetails, readSceneDetails, storyDayAfter, storyDayChoices, withStoryDay, EMPTY_SCENE_DETAILS } from './sceneDetails';
import type { ReportInput } from './scriptReports';

const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });
const heading = (text: string, storyDay: string | null, costumes: Record<string, string[]> = {}, present: string[] = []) => T('sceneHeading', text, {
  sceneDetails: {
    costumes: Object.fromEntries(Object.entries(costumes).map(([name, ids]) => [name, ids.map((costumeId) => ({ costumeId, when: '' }))])),
    present, lookId: null, setting: '', ...(storyDay ? { storyDay } : {}),
  },
});

const INPUT: ReportInput = {
  doc: {
    type: 'doc',
    content: [
      heading('INT. HARBOUR OFFICE - DAY', 'DAY 1', { MAYA: ['coat'] }),
      T('character', 'MAYA'), T('dialogue', 'Where is he?'),
      T('shot', 'CLOSE ON MAYA'),
      { type: 'shot', content: [{ type: 'text', text: 'The ' }, { type: 'text', text: 'radio', marks: [{ type: 'productionTag', attrs: { tagId: 'radio' } }] }] },
      heading('EXT. QUAY - DAY', 'DAY 1', { MAYA: ['dress'] }, ['SAM']),
      T('character', 'MAYA'), T('dialogue', 'Gone.'),
      T('shot', 'WIDE: MAYA and SAM on the quay'),
      heading('INT. FERRY - NIGHT', 'NIGHT 1', { MAYA: ['dress'] }),
      T('character', 'MAYA'), T('dialogue', 'Still here.'),
      heading('INT. CAFE - DAY', null),
      T('action', 'Empty.'),
    ],
  },
  characterProfiles: [{ name: 'MAYA', costumes: [{ id: 'coat', name: 'Yellow raincoat' }, { id: 'dress', name: 'Blue dress' }] } as never],
  tags: [{ id: 'radio', categoryId: 'props', name: 'Radio', text: 'radio' } as never],
  tagCategories: [],
  timing: DEFAULT_TIMING_OPTIONS,
};

describe('a scene’s story day', () => {
  it('is kept in capitals on one line, and cleared when emptied', () => {
    const d = withStoryDay(EMPTY_SCENE_DETAILS, '  day   2 ');
    expect(d.storyDay).toBe('DAY 2');
    expect(readSceneDetails(d)).toEqual(d);
    expect('storyDay' in withStoryDay(d, ' ')).toBe(false);
  });

  it('leaves details written before story days exactly as they were', () => {
    expect(readSceneDetails({ costumes: {}, present: ['SAM'], lookId: null, setting: '' })).toEqual({ costumes: {}, present: ['SAM'], lookId: null, setting: '' });
  });

  it('counts on to the next day', () => {
    expect(storyDayAfter('DAY 2')).toBe('DAY 3');
    expect(storyDayAfter('night 9')).toBe('NIGHT 10');
    expect(storyDayAfter('THE NEXT MORNING')).toBe('');
  });

  it('counts on in the digits the day is written in, keeping its width', () => {
    expect(storyDayAfter('DAY 09')).toBe('DAY 10');
    expect(storyDayAfter('DAY 99')).toBe('DAY 100');
    expect(storyDayAfter('দিন ১')).toBe('দিন ২');
    expect(storyDayAfter('روز ۹')).toBe('روز ۱۰');
    expect(storyDayAfter('اليوم ١٩')).toBe('اليوم ٢٠');
    expect(storyDayAfter('दिन ०९')).toBe('दिन १०');
  });

  it('counts on exactly however long the number, without throwing', () => {
    expect(storyDayAfter('DAY 1234567890123456789012')).toBe('DAY 1234567890123456789013');
    expect(storyDayAfter('DAY 9999999999999999')).toBe('DAY 10000000000000000');
    expect(storyDayAfter('DAY 1234567890123456993')).toBe('DAY 1234567890123456994');
  });

  it('offers the day before and the day after it, but not the day the scene already has', () => {
    expect(storyDayChoices(['DAY 1', undefined], undefined)).toEqual({ same: 'DAY 1', next: 'DAY 2' });
    expect(storyDayChoices(['DAY 1', 'DAY 2'], 'DAY 2')).toEqual({ same: '', next: 'DAY 3' });
    expect(storyDayChoices(['DAY 1'], 'DAY 2')).toEqual({ same: 'DAY 1', next: '' });
    expect(storyDayChoices([], 'NIGHT 4')).toEqual({ same: '', next: 'NIGHT 5' });
    expect(storyDayChoices([], undefined)).toEqual({ same: '', next: '' });
  });

  it('leaves the details as they are when the day does not change', () => {
    const d = withStoryDay(EMPTY_SCENE_DETAILS, 'DAY 2');
    expect(withStoryDay(d, ' day 2 ')).toBe(d);
    expect(withStoryDay(EMPTY_SCENE_DETAILS, '')).toBe(EMPTY_SCENE_DETAILS);
  });

  it('keeps keys from a newer version through a read and an edit', () => {
    const d = readSceneDetails({ costumes: {}, present: [], lookId: null, setting: '', props: ['radio'] });
    expect(withStoryDay(d, 'DAY 3')).toEqual({ costumes: {}, present: [], lookId: null, setting: '', props: ['radio'], storyDay: 'DAY 3' });
    expect(isEmptySceneDetails(d)).toBe(false);
  });

  it('never keeps a key that names a prototype', () => {
    const d = readSceneDetails(JSON.parse('{"setting":"x","__proto__":{"polluted":1},"constructor":1,"prototype":1,"props":[]}'));
    expect(Object.keys(d).sort()).toEqual(['costumes', 'lookId', 'present', 'props', 'setting']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('story days', () => {
  it('lists each day’s characters, their scenes and costumes, and flags a change between scenes of one day', () => {
    const table = storyDaysReport(INPUT);
    expect(table.rows).toEqual([
      ['DAY 1', 'MAYA', '1, 2', 'Yellow raincoat (1); Blue dress (2)', 'Wears Blue dress in scene 2 after Yellow raincoat in scene 1.'],
      ['DAY 1', 'SAM', '2', '', ''],
      ['NIGHT 1', 'MAYA', '3', 'Blue dress (3)', ''],
      ['(no story day)', '', '4', '', ''],
    ]);
    expect(table.summary).toBe('2 story days · 1 scene without a story day · 1 change to check');
  });
});

describe('shot list', () => {
  it('lists every shot by scene, with who it shows, what they wear and what is tagged in it', () => {
    expect(shotListReport(INPUT).rows).toEqual([
      ['1', 1, 'CLOSE ON MAYA', 'MAYA (Yellow raincoat)', ''],
      ['1', 2, 'The radio', '', 'Radio'],
      ['2', 1, 'WIDE: MAYA and SAM on the quay', 'MAYA (Blue dress), SAM', ''],
    ]);
    expect(shotListReport(INPUT).summary).toBe('3 shots · 2 scenes');
  });
});

describe('a character under more than one cue, a deleted costume and a heading with no text', () => {
  const input: ReportInput = {
    ...INPUT,
    doc: {
      type: 'doc',
      content: [
        heading('INT. FLAT - DAY', 'DAY 1', { MAYA: ['coat'] }),
        T('character', 'MAYA (ON TV)'), T('dialogue', 'Tonight.'),
        T('character', 'MAYA'), T('dialogue', 'Turn it off.'),
        T('shot', 'CLOSE ON MAYA'),
        heading('INT. HALL - DAY', 'DAY 1', { MAYA: ['gone', 'coat'] }),
        T('character', 'MAYA'), T('dialogue', 'Keys.'),
        heading('INT. STAIRS - DAY', 'DAY 1', { MAYA: ['gone'] }),
        T('character', 'MAYA'), T('dialogue', 'Late.'),
        T('sceneHeading', ''),
        T('shot', 'MAYA runs'),
      ],
    },
  };

  it('lists the character once, skips the deleted costume and flags nothing', () => {
    expect(storyDaysReport(input).rows).toEqual([
      ['DAY 1', 'MAYA', '1, 2, 3', 'Yellow raincoat (1); Yellow raincoat (2)', ''],
    ]);
  });

  it('puts a shot under a heading with no text in no scene', () => {
    expect(shotListReport(input).rows).toEqual([
      ['1', 1, 'CLOSE ON MAYA', 'MAYA (Yellow raincoat)', ''],
      ['', 1, 'MAYA runs', '', ''],
    ]);
  });

  it('compares costumes by id, not by name', () => {
    const twoCoats: ReportInput = {
      ...input,
      characterProfiles: [{ name: 'MAYA', costumes: [{ id: 'coat', name: 'Coat' }, { id: 'coat2', name: 'Coat' }] } as never],
      doc: { type: 'doc', content: [
        heading('INT. FLAT - DAY', 'DAY 1', { MAYA: ['coat'] }), T('character', 'MAYA'), T('dialogue', 'Hi.'),
        heading('INT. HALL - DAY', 'DAY 1', { MAYA: ['coat2'] }), T('character', 'MAYA'), T('dialogue', 'Bye.'),
      ] },
    };
    expect(storyDaysReport(twoCoats).rows[0][4]).toBe('Wears Coat in scene 2 after Coat in scene 1.');
  });
});
