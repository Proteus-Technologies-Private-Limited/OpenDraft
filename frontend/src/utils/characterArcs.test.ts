import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { characterArcGrid, characterArcsReport } from './characterArcs';
import { EMPTY_SCENE_DETAILS, arcIn, readSceneDetails, renameCharacterInDetails, withArc } from './sceneDetails';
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
