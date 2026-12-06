/**
 * Story days and the shot list: the story day kept with a scene's details,
 * the continuity it lets a report check, and every shot with who is in it.
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { shotListReport, storyDaysReport } from './continuityReports';
import { readSceneDetails, storyDayAfter, withStoryDay, EMPTY_SCENE_DETAILS } from './sceneDetails';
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
    expect(table.summary).toBe('Story days: 2 · Scenes without one: 1 · To check: 1');
  });
});

describe('shot list', () => {
  it('lists every shot by scene, with who it shows, what they wear and what is tagged in it', () => {
    expect(shotListReport(INPUT).rows).toEqual([
      ['1', 1, 'CLOSE ON MAYA', 'MAYA (Yellow raincoat)', ''],
      ['1', 2, 'The radio', '', 'Radio'],
      ['2', 1, 'WIDE: MAYA and SAM on the quay', 'MAYA (Blue dress), SAM', ''],
    ]);
    expect(shotListReport(INPUT).summary).toBe('Shots: 3 · Scenes with shots: 2');
  });
});
