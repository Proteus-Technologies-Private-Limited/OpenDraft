import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import HeaderFooterBand from './HeaderFooterBand';

// The editor screen draws two bands for every page of the script. Reading the
// whole store re-rendered all of it each time the current page changed, so
// scrolling a long script stalled at every page break (#229).
describe('editor screen renders', () => {
  it('reads named fields of the editor store, never the whole store', () => {
    const source = readFileSync(new URL('./ScreenplayEditor.tsx', import.meta.url), 'utf8');
    expect(source).not.toMatch(/\buseEditorStore\(\s*\)/);
    expect(source).not.toMatch(/useEditorFields\([^)]*'currentPage'/);
  });

  // The screen loads a script on two paths, by address and by File > Open. One
  // that skips a field clears it, and the next save drops it from the script.
  it.each(['setSceneFieldSetup(c._sceneFields', 'setSavedSceneFilters(c._sceneFilters', 'setDismissedTagSuggestions(c._dismissedTagSuggestions'])(
    'loads the same script data however a script is opened: %s', (call) => {
      const source = readFileSync(new URL('./ScreenplayEditor.tsx', import.meta.url), 'utf8');
      expect(source.split(call).length - 1).toBe(2);
    });

  it('skips a page header or footer whose props are unchanged', () => {
    expect((HeaderFooterBand as unknown as { $$typeof: symbol }).$$typeof).toBe(Symbol.for('react.memo'));
  });
});
