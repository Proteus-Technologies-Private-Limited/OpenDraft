import { describe, it, expect } from 'vitest';
import {
  EMPTY_SCENE_FILTER, NO_STATUS, isSceneFilterEmpty, matchesSceneFilter, newSavedSceneFilter,
  normalizeSavedSceneFilters, sameSceneFilter, scenesByTag, type SceneFilter,
} from './sceneFilters';
import { DEFAULT_SCENE_FIELD_SETUP } from './sceneStatus';

const setup = DEFAULT_SCENE_FIELD_SETUP;
const scene = { id: 's1', color: '#ef4444', synopsis: 'They argue about the GUN', status: setup.statuses[0].id, fields: { pov: 'ANNA' }, plotlineIds: ['p1'] };
const detail = { characters: ['ANNA', 'BEN'], location: 'Kitchen', prefix: 'INT.', timeOfDay: 'NIGHT' };
const tags = scenesByTag([{ name: 'Gun', sceneId: 's1' }, { name: 'Car', sceneId: 's2' }, { name: 'Loose', sceneId: null }]);
const f = (patch: Partial<SceneFilter>): SceneFilter => ({ ...EMPTY_SCENE_FILTER, ...patch });
const matches = (filter: SceneFilter) => matchesSceneFilter(filter, scene, detail, setup, tags);

describe('sceneFilters', () => {
  it('lets every scene through an empty filter', () => {
    expect(isSceneFilterEmpty(EMPTY_SCENE_FILTER, setup)).toBe(true);
    expect(matches(EMPTY_SCENE_FILTER)).toBe(true);
  });

  it('needs every condition to hold', () => {
    expect(matches(f({ characters: ['ANNA', 'BEN'], location: 'KITCHEN', prefix: 'INT.', timeOfDay: 'NIGHT' }))).toBe(true);
    expect(matches(f({ characters: ['ANNA', 'CARL'] }))).toBe(false);
    expect(matches(f({ location: 'KITCHEN', timeOfDay: 'DAY' }))).toBe(false);
    expect(matches(f({ synopsis: ' gun ' }))).toBe(true);
    expect(matches(f({ color: '#2563eb' }))).toBe(false);
  });

  it('filters by status, scene field, tag and plotline', () => {
    expect(matches(f({ status: setup.statuses[0].id }))).toBe(true);
    expect(matches(f({ status: NO_STATUS }))).toBe(false);
    expect(matches(f({ fields: { pov: 'ANNA' } }))).toBe(true);
    expect(matches(f({ fields: { pov: 'BEN' } }))).toBe(false);
    expect(matches(f({ tag: 'Gun' }))).toBe(true);
    expect(matches(f({ tag: 'Car' }))).toBe(false);
    expect(matches(f({ plotline: 'p1' }))).toBe(true);
    expect(matches(f({ plotline: 'p2' }))).toBe(false);
  });

  it('ignores a field condition once the script no longer has that field', () => {
    const gone = f({ fields: { removed: 'x' } });
    expect(isSceneFilterEmpty(gone, setup)).toBe(true);
    expect(matches(gone)).toBe(true);
  });

  it('keeps saved filters that are whole and drops the rest', () => {
    const kept = newSavedSceneFilter('  Night scenes ', f({ timeOfDay: 'NIGHT' }));
    expect(kept.name).toBe('Night scenes');
    const read = normalizeSavedSceneFilters([kept, { id: kept.id, name: 'dupe', filter: {} }, { id: 'x', name: ' ' }, 'junk',
      { id: 'y', name: 'Partial', filter: { characters: ['ANNA', 3], fields: { pov: 7 } } }]);
    expect(read.map((s) => s.name)).toEqual(['Night scenes', 'Partial']);
    expect(read[1].filter).toEqual(f({ characters: ['ANNA'] }));
    expect(normalizeSavedSceneFilters('nope')).toEqual([]);
  });

  it('tells two filters apart by their conditions only', () => {
    expect(sameSceneFilter(f({ tag: 'Gun' }), { ...f({ tag: 'Gun' }) })).toBe(true);
    expect(sameSceneFilter(f({ tag: 'Gun' }), f({ tag: 'Car' }))).toBe(false);
  });
});
