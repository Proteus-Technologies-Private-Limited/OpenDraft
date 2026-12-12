import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import { testSchema, block, doc } from '../test/screenplaySchema';
import { sceneHeadingPositions, topLevelSceneHeadingPositions, topLevelSceneOrdinals } from './sceneHeadingPositions';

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
