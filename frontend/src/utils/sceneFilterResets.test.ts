import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { useEditorStore } from '../stores/editorStore';
import { resetStoresForImport } from './importScreenplay';
import { restoreSceneNumbering } from './sceneNumbering';
import { applySampleMetadataToStores, getSampleScript } from './sampleScripts';

const store = () => useEditorStore.getState();

// Saved filters belong to one script. Left in the store, they were written into the next one saved.
describe('saved scene filters when the script is replaced', () => {
  beforeEach(() => {
    store().setSavedSceneFilters([{ id: 'f', name: 'Nights in script A', filter: {} }]);
    expect(store().savedSceneFilters).toHaveLength(1);
  });

  it('are cleared by an import', () => {
    resetStoresForImport();
    expect(store().savedSceneFilters).toEqual([]);
  });

  it('are cleared by a sample', () => {
    applySampleMetadataToStores(getSampleScript('short-film'));
    expect(store().savedSceneFilters).toEqual([]);
  });

  it.each([['MenuBar', 1], ['ProjectView', 1], ['ScreenplayEditor', 3]] as const)('are cleared by every reset in %s', (file, resets) => {
    const source = readFileSync(new URL(`../components/${file}.tsx`, import.meta.url), 'utf8');
    expect(source.match(/tore\.setShootingSchedule\(\[\]\)/g)).toHaveLength(resets);
    expect(source.match(/tore\.setScheduleBaseline\(null\)/g)).toHaveLength(resets);
    expect(source.match(/tore\.setSavedSceneFilters\(\[\]\)/g)).toHaveLength(resets);
  });
});

// Relationships are saved with the script as well. File > New, a new script in a project and an
// import cleared the characters but not how they were related.
describe('character relationships when the script is replaced', () => {
  beforeEach(() => {
    store().setCharacterRelationships([{ id: 'r', characterA: 'SARAH', characterB: 'TOM', type: 'sibling', description: '', dynamic: '' }]);
    expect(store().characterRelationships).toHaveLength(1);
  });

  it('are cleared by an import', () => {
    resetStoresForImport();
    expect(store().characterRelationships).toEqual([]);
  });

  it('are cleared by a sample', () => {
    applySampleMetadataToStores(getSampleScript('short-film'));
    expect(store().characterRelationships).toEqual([]);
  });

  it.each([['MenuBar', 1], ['ProjectView', 1], ['ScreenplayEditor', 3]] as const)('are cleared wherever %s clears the characters', (file, resets) => {
    const source = readFileSync(new URL(`../components/${file}.tsx`, import.meta.url), 'utf8');
    expect(source.match(/tore\.setCharacterProfiles\(\[\]\)/g)).toHaveLength(resets);
    expect(source.match(/tore\.setCharacterRelationships\(\[\]\)/g)).toHaveLength(resets);
  });
});

// Numbering is saved with the script too. A new script started with the last one's locked numbers,
// and File > Open wrote them into the script it opened.
describe('scene numbering when the script is replaced', () => {
  const numbering = () => {
    const { sceneNumbersVisible, sceneNumbersLocked, sceneLetters, elementNumbersVisible } = store();
    return { sceneNumbersVisible, sceneNumbersLocked, sceneLetters, elementNumbersVisible };
  };
  const fresh = { sceneNumbersVisible: false, sceneNumbersLocked: false, sceneLetters: false, elementNumbersVisible: true };

  beforeEach(() => {
    useEditorStore.setState({ sceneNumbersVisible: true, sceneNumbersLocked: true, sceneLetters: true, elementNumbersVisible: false });
  });

  it('is cleared by an import', () => {
    resetStoresForImport();
    expect(numbering()).toEqual(fresh);
  });

  it('is cleared by a sample', () => {
    applySampleMetadataToStores(getSampleScript('short-film'));
    expect(numbering()).toEqual(fresh);
  });

  it('is cleared for a new script and one saved without it', () => {
    restoreSceneNumbering(null);
    expect(numbering()).toEqual(fresh);
    useEditorStore.setState({ sceneNumbersVisible: true, sceneNumbersLocked: true });
    restoreSceneNumbering({ type: 'doc' });
    expect(numbering()).toEqual(fresh);
  });

  it('is the opened script\'s own', () => {
    restoreSceneNumbering(null);
    restoreSceneNumbering({ _sceneNumbersVisible: true, _sceneNumbersLocked: true, _sceneLetters: true, _elementNumbersVisible: false });
    expect(numbering()).toEqual({ sceneNumbersVisible: true, sceneNumbersLocked: true, sceneLetters: true, elementNumbersVisible: false });
  });

  it.each([['MenuBar', 1], ['ProjectView', 1], ['ScreenplayEditor', 3]] as const)('is set wherever %s clears the characters', (file, resets) => {
    const source = readFileSync(new URL(`../components/${file}.tsx`, import.meta.url), 'utf8');
    expect(source.match(/restoreSceneNumbering\(/g)).toHaveLength(resets);
  });
});
