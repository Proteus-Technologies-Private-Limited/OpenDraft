import { describe, expect, it } from 'vitest';
import { hasStructureBands, structureBands, withStructureBands } from './structureBands';

const act = (actColor?: string) => ({ type: 'newAct', attrs: { actColor } });
const scene = (sequenceId?: string, sequenceColor?: string) => ({ type: 'sceneHeading', attrs: { sequenceId, sequenceColor } });
const action = { type: 'action', attrs: {} };

describe('structureBands', () => {
  it('colours an act from its marker to its end', () => {
    const bands = structureBands([action, act('#ef4444'), scene(), action, { type: 'endOfAct' }, action]);
    expect(bands.map((b) => b.act)).toEqual([null, '#ef4444', '#ef4444', '#ef4444', '#ef4444', null]);
  });

  it('starts a new colour at the next act', () => {
    const bands = structureBands([act('#ef4444'), action, act('#2563eb'), action]);
    expect(bands.map((b) => b.act)).toEqual(['#ef4444', '#ef4444', '#2563eb', '#2563eb']);
  });

  it('colours a sequence scene by scene', () => {
    const bands = structureBands([scene('a', '#059669'), action, scene(), action, scene('a', '#059669')]);
    expect(bands.map((b) => b.sequence)).toEqual(['#059669', '#059669', null, null, '#059669']);
  });

  it('ends a sequence at an act break', () => {
    const bands = structureBands([scene('a', '#059669'), action, act(), action]);
    expect(bands.map((b) => b.sequence)).toEqual(['#059669', '#059669', null, null]);
  });

  it('ignores colours that are not plain hex', () => {
    const bands = structureBands([act('red; background:url(x)'), scene('a', 'javascript:1')]);
    expect(hasStructureBands(bands)).toBe(false);
  });

  it('leaves a script without colours unbanded', () => {
    expect(hasStructureBands(structureBands([act(), scene(), action]))).toBe(false);
  });
});

describe('withStructureBands', () => {
  it('keeps the act colour of a range cut from the middle of an act', () => {
    const stamped = withStructureBands([act('#ef4444'), scene('a', '#059669'), action, scene(), action]);
    // Export scenes 2 on: the act marker and scene 1 are cut away.
    const bands = structureBands(stamped.slice(3));
    expect(bands).toEqual([{ act: '#ef4444', sequence: null }, { act: '#ef4444', sequence: null }]);
  });

  it('still refuses colours that are not plain hex', () => {
    const block = { type: 'action', attrs: { structureBand: { act: 'url(x)', sequence: '#059669' } } };
    expect(structureBands([block])).toEqual([{ act: null, sequence: '#059669' }]);
  });
});
