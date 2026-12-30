import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import { testSchema, block, doc } from '../test/screenplaySchema';
import { sceneHeadingPositions, sceneIndexAt, topLevelSceneHeadingPositions, topLevelSceneOrdinals } from './sceneHeadingPositions';

describe('the Outline’s scenes', () => {
  it('match each top-level heading to its place among all headings, AV cells included', () => {
    const cell = (...content: JSONContent[]) => ({ type: 'avCell', content });
    const av = { type: 'avBlock', content: [{ type: 'avRow', content: [cell(block('avPara', 'Music.')), cell(block('sceneHeading', 'INT. B'))] }] };
    const script = testSchema.nodeFromJSON(doc(block('sceneHeading', 'INT. A'), av, block('sceneHeading', 'INT. C')));
    expect(sceneHeadingPositions(script)).toHaveLength(3);
    expect(topLevelSceneHeadingPositions(script)).toHaveLength(2);
    // Row 2 of the Outline is INT. C, the third heading in the navigator's list.
    expect(topLevelSceneOrdinals(script)).toEqual([0, 2]);
  });
});

describe('the scene the cursor is in', () => {
  const script = testSchema.nodeFromJSON(doc(
    block('action', 'Before.'), block('sceneHeading', 'INT. A'), block('action', 'One.'), block('sceneHeading', 'INT. B'),
  ));
  const headings = sceneHeadingPositions(script);
  const at = (pos: number) => sceneIndexAt(headings, pos);

  it('is none before the first heading', () => {
    expect(at(1)).toBe(-1);
    expect(sceneIndexAt([], 1)).toBe(-1);
  });

  it('starts inside its heading and runs up to the next one', () => {
    expect(at(headings[0] + 1)).toBe(0);
    expect(at(headings[1] - 1)).toBe(0);
    expect(at(headings[1] + 1)).toBe(1);
    expect(at(script.content.size - 1)).toBe(1);
  });
});
