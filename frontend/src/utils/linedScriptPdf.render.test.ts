/**
 * The lined script through the real exporter: what the writer is told about a
 * setup whose place is a guess, and a slate no other text on the page needs a
 * font for.
 *
 * @vitest-environment node
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_PAGE_LAYOUT } from '../stores/editorStore';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';
import type { Setup } from './shootLog';

/** jsPDF binds atob/btoa off `window` at module load — see exportFonts.integration.test.ts. */
const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

beforeAll(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const bytes = readFileSync(join(process.cwd(), 'public', url));
    return { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
  }));
});

const block = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, attrs, content: [{ type: 'text', text }] });
const doc: JSONContent = {
  type: 'doc',
  content: [
    block('sceneHeading', 'INT. KITCHEN - DAY', { sceneUid: 'k', sceneNumber: '12' }),
    block('action', 'Anna pours coffee.'), block('character', 'ANNA'), block('dialogue', 'You are late.'),
  ],
};
const setup = (slate: string, change: Partial<Setup> = {}): Setup =>
  ({ id: slate, sceneId: 'k', scene: { number: '12', heading: '' }, dayId: 'd', slate, shot: '', off: [], takes: [], ...change });

async function lined(setups: Setup[]) {
  const { renderPDF } = await import('./pdfExporter');
  const { bytes, warning } = await renderPDF(doc, 'Test', DEFAULT_PAGE_LAYOUT, { linedSetups: setups });
  return { raw: Buffer.from(bytes).toString('latin1'), warning };
}

describe('the lined script PDF', () => {
  it('names the setups to check, and only those', async () => {
    const cut = { index: 1, text: 'Anna is gone.', before: '', after: '' };
    expect((await lined([setup('12'), setup('12A', { from: cut }), setup('12B', { to: cut })])).warning).toContain('12A, 12B');
    expect((await lined([setup('12'), setup('12A')])).warning).toBeUndefined();
  });

  it('has nothing to check in a format that prints a number at the start of a line', async () => {
    // Screenplay with its action lines numbered, as a comic numbers its panels.
    const template = {
      ...INDUSTRY_STANDARD_TEMPLATE,
      rules: { ...INDUSTRY_STANDARD_TEMPLATE.rules, action: { ...INDUSTRY_STANDARD_TEMPLATE.rules.action, numbering: { enabled: true, resetOn: [], prefix: 'PANEL ', placement: 'inline' as const } } },
    };
    const own = { index: 1, text: 'Anna pours coffee.', before: 'INT. KITCHEN - DAY', after: 'You are late.' };
    const numbered = { template, elementNumbersVisible: true };
    const { renderPDF } = await import('./pdfExporter');
    const saved = await renderPDF(doc, 'Test', DEFAULT_PAGE_LAYOUT, { ...numbered, linedSetups: [setup('12', { from: own })] });
    expect(saved.warning).toBeUndefined();
  });

  it('embeds a font for a slate the built-in ones cannot write', async () => {
    expect((await lined([setup('12')])).raw).not.toContain('/FontFile2');
    expect((await lined([setup('12Ж')])).raw).toContain('/FontFile2');
  });
});
