import { describe, it, expect } from 'vitest';
import { EditorState } from '@tiptap/pm/state';
import { testSchema, block, doc } from '../test/screenplaySchema';
import { addSceneAlternateTransaction } from '../editor/sceneAlternates';
import { omitSceneTransaction } from '../editor/omitScene';
import { omittedScenes, sceneListText, scenesWithVersions } from './sceneLists';

function script() {
  const d = testSchema.nodeFromJSON(doc(
    { ...block('sceneHeading', 'INT. KITCHEN - DAY'), attrs: { sceneNumber: '1' } },
    block('action', 'Toast burns.'),
    { ...block('sceneHeading', 'EXT. GARDEN - NIGHT'), attrs: { sceneNumber: '2' } },
    block('action', 'Owls.'),
    block('sceneHeading', 'INT. ATTIC - DAY'),
    block('action', 'Dust.'),
  ));
  return EditorState.create({ schema: testSchema, doc: d });
}

const headingPos = (state: EditorState, n: number) => {
  const found: number[] = [];
  state.doc.forEach((node, pos) => { if (node.type.name === 'sceneHeading') found.push(pos); });
  return found[n];
};

describe('scene lists', () => {
  it('lists scenes with other versions, with the version showing', () => {
    let state = script();
    state = state.apply(addSceneAlternateTransaction(state, headingPos(state, 2) + 1)!);
    expect(scenesWithVersions(state.doc)).toEqual([
      expect.objectContaining({ number: '3', heading: 'INT. ATTIC - DAY', version: 2, versions: 2 }),
    ]);
    expect(omittedScenes(state.doc)).toEqual([]);
  });

  it('lists omitted scenes by their kept numbers', () => {
    let state = script();
    state = state.apply(omitSceneTransaction(state, headingPos(state, 1) + 1)!);
    const rows = omittedScenes(state.doc);
    expect(rows.map((r) => [r.number, r.heading])).toEqual([['2', 'OMITTED']]);
    expect(scenesWithVersions(state.doc)).toEqual([]);
  });

  it('copies as tab-separated lines', () => {
    let state = script();
    state = state.apply(addSceneAlternateTransaction(state, headingPos(state, 0) + 1)!);
    const rows = scenesWithVersions(state.doc);
    expect(sceneListText(rows, (r) => `${r.version}/${r.versions}`)).toBe('1\tINT. KITCHEN - DAY\t2/2');
  });
});
