import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { useEditorStore } from '../stores/editorStore';
import { resetStoresForImport } from './importScreenplay';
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
    expect(source.match(/tore\.setSavedSceneFilters\(\[\]\)/g)).toHaveLength(resets);
  });
});
