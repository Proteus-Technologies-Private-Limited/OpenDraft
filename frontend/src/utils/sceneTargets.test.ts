import { describe, it, expect } from 'vitest';
import { testSchema, block, doc } from '../test/screenplaySchema';
import { cleanPageTarget, EMPTY_SCENE_DETAILS, readSceneDetails, withPageTarget } from './sceneDetails';
import { Schema } from '@tiptap/pm/model';
import { scenePageTargets, targetProgress } from './sceneTargets';

describe('a scene’s page target', () => {
  it('is kept to the nearest eighth, and cleared by 0, a blank or nonsense', () => {
    expect(cleanPageTarget('1,5')).toBe(1.5);
    expect(cleanPageTarget(2.3)).toBe(2.25);
    expect(cleanPageTarget(0.01)).toBe(0.125);
    for (const none of ['', '0', '-1', 'abc', null, Infinity]) expect(cleanPageTarget(none)).toBe(0);
    const d = withPageTarget(EMPTY_SCENE_DETAILS, '2');
    expect(d.pageTarget).toBe(2);
    expect(withPageTarget(d, '2')).toBe(d);
    expect(readSceneDetails(withPageTarget(d, ''))).toBe(EMPTY_SCENE_DETAILS);
  });

  it('survives being read back with the rest of the details', () => {
    expect(readSceneDetails({ pageTarget: 3, setting: 'Rain' })).toMatchObject({ pageTarget: 3, setting: 'Rain' });
    expect(readSceneDetails(JSON.stringify({ pageTarget: 'x' }))).toBe(EMPTY_SCENE_DETAILS);
  });

  it('is read per scene from the document', () => {
    const d = doc(
      { ...block('sceneHeading', 'INT. A - DAY'), attrs: { sceneDetails: { pageTarget: 2 } } },
      block('action', 'One.'),
      block('sceneHeading', 'INT. B - DAY'),
    );
    expect(scenePageTargets(testSchema.nodeFromJSON(d))).toEqual([2, 0]);
  });

  it('counts the scenes the Outline lists, not headings nested in a block', () => {
    const schema = new Schema({ nodes: {
      doc: { content: 'block+' }, text: {},
      sceneHeading: { group: 'block', content: 'text*', attrs: { sceneDetails: { default: null } } },
      cell: { group: 'block', content: 'block+' },
    } });
    const heading = (target?: number) => ({ type: 'sceneHeading', attrs: { sceneDetails: target ? { pageTarget: target } : null } });
    const d = schema.nodeFromJSON({ type: 'doc', content: [
      heading(2), { type: 'cell', content: [heading(5)] }, heading(3),
    ] });
    expect(scenePageTargets(d)).toEqual([2, 3]);
  });
});

describe('progress against targets', () => {
  it('adds up only the scenes that have a target', () => {
    expect(targetProgress([0, 1, 2], [1.5, 4, 0.5], [2, 0, 1])).toEqual({ pages: 2, target: 3 });
    expect(targetProgress([1], [4], [0])).toBeNull();
  });
});
