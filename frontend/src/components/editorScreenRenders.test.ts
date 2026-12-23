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

  it('skips a page header or footer whose props are unchanged', () => {
    expect((HeaderFooterBand as unknown as { $$typeof: symbol }).$$typeof).toBe(Symbol.for('react.memo'));
  });
});
