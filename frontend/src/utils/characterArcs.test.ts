import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { characterArcGrid, characterArcsReport, shownDesires, wantAndNeedReport } from './characterArcs';
import { EMPTY_SCENE_DETAILS, arcIn, readSceneDetails, renameCharacterInDetails, testsIn, withArc, withTest } from './sceneDetails';
import type { ReportInput } from './scriptReports';

const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });

const DOC: JSONContent = {
  type: 'doc',
  content: [
    T('sceneHeading', 'INT. LAB - DAY', { sceneDetails: { arcs: { MAYA: 'Wants the grant' }, present: ['SAM'] } }),
    T('character', 'MAYA (V.O.)'), T('dialogue', 'Again.'),
    T('sceneHeading', ''),
    T('sceneHeading', 'EXT. QUAY - NIGHT', { sceneDetails: { arcs: { SAM: 'Lies to her', ROSA: 'Not here yet' } } }),
    T('character', 'SAM'), T('dialogue', 'Fine.'),
    T('character', 'MAYA'), T('dialogue', 'Is it?'),
  ],
};

describe('a scene’s arc notes', () => {
  it('are set, cleared and kept by character', () => {
    const d = withArc(EMPTY_SCENE_DETAILS, 'maya (cont’d)', 'Doubts');
    expect(arcIn(d, 'MAYA')).toBe('Doubts');
    expect(withArc(d, 'MAYA', 'Doubts')).toBe(d);
    expect(readSceneDetails(withArc(d, 'MAYA', '  '))).toBe(EMPTY_SCENE_DETAILS);
  });

  it('drop what is not a note when read back', () => {
    expect(readSceneDetails({ arcs: { maya: 'Hope', SAM: 4, '': 'x', __proto__: 'y' } }).arcs).toEqual({ MAYA: 'Hope' });
  });

  it('follow a rename, after any note the new name already had', () => {
    const d = readSceneDetails({ arcs: { MAYA: 'Hope', MAI: 'Fear' } });
    expect(renameCharacterInDetails(d, 'MAYA', 'MAI').arcs).toEqual({ MAI: 'Fear\nHope' });
    expect(renameCharacterInDetails(readSceneDetails({ arcs: { MAYA: 'Hope' } }), 'MAYA', 'MAY').arcs).toEqual({ MAY: 'Hope' });
  });
});

describe('the Character Arcs grid', () => {
  const grid = characterArcGrid(DOC, [{ name: 'Rosa' } as never], DEFAULT_TIMING_OPTIONS);

  it('lists characters by how many scenes they are in, then those with only a profile or a note', () => {
    expect(grid.characters).toEqual(['MAYA', 'SAM', 'ROSA']);
  });

  it('keeps each scene’s heading position, notes and who is there', () => {
    expect(grid.scenes.map((s) => [s.nodeIndex, s.number, [...s.inScene]])).toEqual([
      [0, '1', ['MAYA', 'SAM']],
      [4, '2', ['SAM', 'MAYA']],
    ]);
    expect(grid.scenes[1].arcs).toEqual({ SAM: 'Lies to her', ROSA: 'Not here yet' });
  });

  it('reports only the scenes and characters with notes', () => {
    const input: ReportInput = { doc: DOC, characterProfiles: [], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS };
    const table = characterArcsReport(input);
    expect(table.columns.slice(2)).toEqual(['MAYA', 'SAM', 'ROSA']);
    expect(table.rows).toEqual([
      ['1', 'INT. LAB - DAY', 'Wants the grant', '', ''],
      ['2', 'EXT. QUAY - NIGHT', '', 'Lies to her', 'Not here yet'],
    ]);
  });
});

describe('what a scene tests in a character', () => {
  it('is marked, taken off and kept in one order', () => {
    const d = withTest(withTest(EMPTY_SCENE_DETAILS, 'maya (V.O.)', 'need', true), 'MAYA', 'want', true);
    expect(testsIn(d, 'Maya')).toEqual(['want', 'need']);
    expect(readSceneDetails(JSON.stringify(d)).tests).toEqual({ MAYA: ['want', 'need'] });
    expect(withTest(d, 'MAYA', 'want', true)).toBe(d);
    expect(readSceneDetails(withTest(withTest(d, 'MAYA', 'want', false), 'MAYA', 'need', false))).toBe(EMPTY_SCENE_DETAILS);
  });

  it('drops what is not a mark when read back', () => {
    expect(readSceneDetails({ tests: { maya: ['need', 'need', 'fear', 3], SAM: 'want', ROSA: [], '': ['want'] } }).tests).toEqual({ MAYA: ['need'] });
    expect(readSceneDetails({ tests: ['want'] })).toBe(EMPTY_SCENE_DETAILS);
  });

  it('follows a rename, joining what the new name already had', () => {
    const d = readSceneDetails({ tests: { MAYA: ['contradiction', 'want'], MAI: ['need', 'want'] } });
    expect(renameCharacterInDetails(d, 'MAYA', 'MAI').tests).toEqual({ MAI: ['want', 'need', 'contradiction'] });
    expect(renameCharacterInDetails(readSceneDetails({ tests: { MAYA: ['need'] } }), 'MAYA', 'MAY').tests).toEqual({ MAY: ['need'] });
  });

  it('is offered for what the profile fills in, and for marks already made', () => {
    expect(shownDesires({ want: 'Out', need: '  ' } as never, ['contradiction'])).toEqual(['want', 'contradiction']);
    expect(shownDesires(undefined, [])).toEqual([]);
  });
});

describe('the Want and Need report', () => {
  const doc: JSONContent = {
    type: 'doc',
    content: [
      T('sceneHeading', 'INT. LAB - DAY', { sceneDetails: { tests: { MAYA: ['want'], ROSA: ['need'] } } }),
      T('character', 'MAYA'), T('dialogue', 'Again.'),
      T('sceneHeading', 'EXT. QUAY - NIGHT', { sceneDetails: { tests: { MAYA: ['want'] } } }),
      T('character', 'SAM'), T('dialogue', 'Fine.'),
    ],
  };
  const input: ReportInput = {
    doc, tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS,
    characterProfiles: [{ name: 'MAYA', want: 'The grant\nat any price', need: 'To be believed' } as never, { name: 'SAM' } as never],
  };

  it('lists what each character has, the scenes that test it, and what no scene tests', () => {
    const table = wantAndNeedReport(input);
    expect(table.rows).toEqual([
      ['MAYA', 'Want', 'The grant at any price', 2, '1, 2'],
      ['MAYA', 'Need', 'To be believed', 0, ''],
      ['ROSA', 'Need', '', 1, '1'],
    ]);
    expect(table.summary).toBe('Characters: 2 · Not tested in any scene: 1');
  });

  it('gives a character known only from a mark a column in the grid', () => {
    expect(characterArcGrid(doc, [], DEFAULT_TIMING_OPTIONS).characters).toContain('ROSA');
  });
});
