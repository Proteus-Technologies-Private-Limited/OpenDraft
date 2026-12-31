/**
 * A project's saved script exported by its own saved settings, whatever the
 * editor has open — and several of them at once, in one ZIP.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import JSZip from 'jszip';
import type { JSONContent } from '@tiptap/react';
import type { ScriptMeta, ScriptResponse } from '../services/api';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';
import { STAGE_PLAY_ID } from '../stores/templates/stagePlayTemplate';
import type { FormattingTemplate } from '../stores/formattingTypes';

/** jsPDF binds atob/btoa off `window` at module load — see exportFonts.integration.test.ts. */
const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

// Loaded after the shim above, so jsPDF finds atob/btoa.
let exportSavedScript: typeof import('./savedScriptExport').exportSavedScript;
let savedPageLayout: typeof import('./savedScriptExport').savedPageLayout;
let uniqueFileNames: typeof import('./savedScriptExport').uniqueFileNames;
let batchExport: typeof import('./batchExport').batchExport;
let batchExportName: typeof import('./batchExport').batchExportName;
beforeAll(async () => {
  ({ exportSavedScript, savedPageLayout, uniqueFileNames } = await import('./savedScriptExport'));
  ({ batchExport, batchExportName } = await import('./batchExport'));
});

const meta = (id: string, title: string): ScriptMeta => ({
  id, title, author: '', format: 'screenplay', created_at: '', updated_at: '', page_count: 1,
  size_bytes: 0, color: '', pinned: false, sort_order: 0, preview: '',
});
const scene = (text: string, attrs?: Record<string, unknown>): JSONContent => ({ type: 'sceneHeading', ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });
const action = (text: string): JSONContent => ({ type: 'action', content: [{ type: 'text', text }] });
const doc = (...content: JSONContent[]): Record<string, unknown> => ({ type: 'doc', content });

/** A custom format of the script's own: every scene on a page of its own, action double-spaced. */
const OWN_FORMAT: FormattingTemplate = {
  ...structuredClone(INDUSTRY_STANDARD_TEMPLATE),
  id: 'own-format-1',
  name: 'Own format',
  category: 'user',
  forceBreakBefore: ['sceneHeading'],
  lineHeightMultiplier: { action: 2 },
};

const pdfText = (bytes: Uint8Array | string) => (typeof bytes === 'string' ? bytes : new TextDecoder('latin1').decode(bytes));
const pageCount = (bytes: Uint8Array | string) => (pdfText(bytes).match(/\/Type \/Page\b/g) ?? []).length;
const mediaBox = (bytes: Uint8Array | string) => pdfText(bytes).match(/\/MediaBox \[([^\]]+)\]/)?.[1].trim().split(/\s+/).map(Number);

describe('a saved script’s own settings', () => {
  beforeEach(() => {
    // The editor has another format open: the export must not use it.
    useFormattingTemplateStore.getState().restoreDocumentTemplate(STAGE_PLAY_ID);
  });

  it('reads the saved page layout, with the default for what it leaves out', () => {
    expect(savedPageLayout({ _pageLayout: JSON.stringify({ pageWidth: 8.27, pageHeight: 11.69 }) })).toMatchObject({ pageWidth: 8.27, pageHeight: 11.69, leftMargin: 1.5 });
    expect(savedPageLayout({}).pageWidth).toBe(8.5);
  });

  it('prints a PDF on the script’s own page size, by its own format', async () => {
    const content = {
      ...doc(scene('INT. A - DAY'), action('One.'), scene('INT. B - DAY'), action('Two.'), scene('INT. C - DAY'), action('Three.')),
      _pageLayout: { pageWidth: 8.27, pageHeight: 11.69 },
      _templateId: OWN_FORMAT.id,
      _templateSnapshot: OWN_FORMAT,
    };
    const own = await exportSavedScript(meta('s1', 'A4 Script'), content, 'pdf');
    expect(mediaBox(own.data)?.slice(2).map(Math.round)).toEqual([595, 842]);
    // Its own format starts every scene on a new page; the open one does not.
    expect(pageCount(own.data)).toBe(3);
    const standard = await exportSavedScript(meta('s2', 'Letter Script'), doc(scene('INT. A - DAY'), action('One.'), scene('INT. B - DAY')), 'pdf');
    expect(pageCount(standard.data)).toBe(1);
    expect(mediaBox(standard.data)?.slice(2).map(Math.round)).toEqual([612, 792]);
  });

  it('writes Final Draft spacing from the script’s own format', async () => {
    const content = { ...doc(scene('INT. A - DAY'), action('One.')), _templateId: OWN_FORMAT.id, _templateSnapshot: OWN_FORMAT };
    const { data } = await exportSavedScript(meta('s1', 'Own'), content, 'fdx');
    expect(String(data)).toMatch(/<ElementSettings Type="Action">[\s\S]*?Spacing="2"/);
  });

  it('writes notes that do not print only when the script says so, and otherwise tells the writer', async () => {
    const content = doc(scene('INT. A - DAY'), { type: 'note', content: [{ type: 'text', text: 'Private thought.' }] });
    const older = await exportSavedScript(meta('s1', 'Own'), content, 'fdx');
    expect(String(older.data)).not.toContain('Private thought.');
    expect(older.notice).toContain('were left out');
    const { notices } = await batchExport([meta('s1', 'Own')], { formats: ['fdx'], readingCopy: false, watermark: '' }, {
      readScript: async () => ({ meta: meta('s1', 'Own'), content }),
    });
    expect(notices).toEqual([`Own: ${older.notice}`]);

    const on = await exportSavedScript(meta('s1', 'Own'), { ...content, _pageLayout: { footnotes: { nonPrintingInFdx: true } } }, 'fdx');
    expect(String(on.data)).toContain('Private thought.');
    expect(on.notice).toBeUndefined();
  });

  it('prints the labels of locked pages, as the editor would', async () => {
    const content = {
      ...doc(scene('INT. A - DAY', { lockedPage: '12' }), action('One.'), scene('INT. B - DAY'), action('Two.'), scene('INT. C - DAY', { lockedPage: '13' })),
      _templateId: OWN_FORMAT.id,
      _templateSnapshot: OWN_FORMAT,
    };
    const { data } = await exportSavedScript(meta('s1', 'Locked'), content, 'pdf');
    const text = pdfText(data);
    expect(text).toContain('(12A.)');
    expect(text).toContain('(13.)');
    expect(text).not.toContain('(2.)');
  });

  it('reads the format of a script saved with only its snapshot, as the editor does', async () => {
    const content = {
      ...doc(scene('INT. A - DAY'), action('One.'), scene('INT. B - DAY'), action('Two.'), scene('INT. C - DAY')),
      _templateSnapshot: JSON.stringify(OWN_FORMAT),
    };
    expect(pageCount((await exportSavedScript(meta('s1', 'Older'), content, 'pdf')).data)).toBe(3);
  });

  it('writes Final Draft in the writer’s font, with scene numbers shown as the PDF shows them', async () => {
    const content = doc(scene('INT. A - DAY', { sceneNumber: '1' }), action('One.'));
    const hidden = String((await exportSavedScript(meta('s1', 'A'), content, 'fdx')).data);
    expect(hidden).not.toMatch(/Number="1"/);
    const shown = String((await exportSavedScript(meta('s1', 'A'), { ...content, _sceneNumbersVisible: true }, 'fdx')).data);
    expect(shown).toMatch(/Number="1"/);
    expect(hidden).toMatch(/<Font[^>]*Size="12"/);
  });

  it('keeps an .odraft file whole', async () => {
    const { data } = await exportSavedScript(meta('s1', 'Pilot'), { ...doc(scene('INT. A - DAY')), _notes: [] }, 'odraft');
    const file = JSON.parse(String(data));
    expect(file.meta.title).toBe('Pilot');
    expect(file.content.content[0].type).toBe('sceneHeading');
  });

  it('leaves the distribution list out of an .odraft file unless the writer includes it', async () => {
    const exported = async (includeInExports: boolean) => JSON.parse(String((await exportSavedScript(meta('s1', 'Pilot'), {
      ...doc(scene('INT. A - DAY')), _distribution: { people: [{ id: 'a', name: 'Ana', email: '', group: '' }], sends: [], includeInExports },
    }, 'odraft')).data)).content;
    expect(await exported(false)).not.toHaveProperty('_distribution');
    expect(await exported(true)).toHaveProperty('_distribution');
  });

  it('leaves the self-check out of every file', async () => {
    const content = { ...doc(scene('INT. A - DAY')), _selfCheck: [{ id: 'd1', name: 'Draft 1', entries: { hook: { note: 'secret' } } }] };
    for (const format of ['odraft', 'fdx'] as const) {
      expect(String((await exportSavedScript(meta('s1', 'Pilot'), content, format)).data)).not.toContain('secret');
    }
  });

  it('leaves the budget out of an .odraft file only when the writer asked', async () => {
    const exported = async (_budget: Record<string, unknown>) => JSON.parse(String(
      (await exportSavedScript(meta('s1', 'Pilot'), { ...doc(scene('INT. A - DAY')), _budget }, 'odraft')).data)).content;
    expect(await exported({ accounts: [] })).toHaveProperty('_budget');
    expect(await exported({ accounts: [], leaveOut: true })).not.toHaveProperty('_budget');
  });
});

describe('a copy for someone else', () => {
  const numbered = { ...doc(scene('INT. HARBOUR - DAWN', { sceneNumber: '42' }), action('Fog.')), _sceneNumbersVisible: true };

  it('prints a reading copy without the writer’s scene numbers', async () => {
    expect(pdfText((await exportSavedScript(meta('s1', 'A'), numbered, 'pdf')).data)).toContain('(42)');
    expect(pdfText((await exportSavedScript(meta('s1', 'A'), numbered, 'pdf', { readingCopy: true })).data)).not.toContain('(42)');
  });

  it('lays the recipient’s name across every page', async () => {
    const plain = pdfText((await exportSavedScript(meta('s1', 'A'), numbered, 'pdf')).data);
    const marked = pdfText((await exportSavedScript(meta('s1', 'A'), numbered, 'pdf', { watermark: '  Bright Lane  ' })).data);
    expect(plain).not.toContain('(Bright Lane)');
    expect(marked).toContain('(Bright Lane)');
  });

  it('leaves Final Draft and OpenDraft files whole', async () => {
    const options = { readingCopy: true, watermark: 'Bright Lane' };
    expect(String((await exportSavedScript(meta('s1', 'A'), numbered, 'fdx', options)).data)).toMatch(/Number="42"/);
    expect(String((await exportSavedScript(meta('s1', 'A'), numbered, 'odraft', options)).data)).not.toContain('Bright Lane');
  });
});

describe('several scripts at once', () => {
  const choice = (formats: Array<'pdf' | 'fdx' | 'odraft'>, extra: { readingCopy?: boolean; watermark?: string } = {}) =>
    ({ formats, readingCopy: false, watermark: '', ...extra });

  it('names each file after its script, uniquely', () => {
    expect(uniqueFileNames(['Pilot', 'pilot', 'Pilot', 'Ep: 2', ''], 'pdf')).toEqual([
      'Pilot.pdf', 'pilot (2).pdf', 'Pilot (3).pdf', 'Ep 2.pdf', 'Untitled.pdf',
    ]);
  });

  it('names the archive by its format, or as scripts, and by whose copy it is', () => {
    const same = (s: string) => s;
    expect(batchExportName('Season Two', choice(['fdx']), same)).toBe('Season Two - Final Draft.zip');
    expect(batchExportName('Season Two', choice(['pdf'], { watermark: 'Bright Lane' }), same)).toBe('Season Two - PDF - Bright Lane.zip');
    // Only the PDFs carry the name, so a mixed archive is not called theirs.
    expect(batchExportName('Season Two', choice(['fdx', 'pdf'], { watermark: 'Bright Lane' }), same)).toBe('Season Two - Scripts.zip');
    // A watermark is a PDF's: without one it names nobody.
    expect(batchExportName('Season Two', choice(['fdx'], { watermark: 'Bright Lane' }), same)).toBe('Season Two - Final Draft.zip');
  });

  it('puts every script it can in the ZIP, and names the ones it cannot', async () => {
    const scripts = [meta('a', 'Pilot'), meta('b', 'Pilot'), meta('c', 'Broken')];
    const progress: number[] = [];
    const result = await batchExport(scripts, choice(['odraft']), {
      readScript: async (id): Promise<ScriptResponse> => {
        if (id === 'c') throw new Error('Script not found');
        return { meta: scripts.find((s) => s.id === id)!, content: doc(scene(`INT. ${id} - DAY`)) };
      },
      onProgress: (done) => progress.push(done),
    });
    expect(result.written).toBe(2);
    expect(result.failed).toEqual([{ id: 'c', title: 'Broken', error: 'Script not found' }]);
    expect(progress).toEqual([1, 2, 3]);
    const zip = await JSZip.loadAsync(result.zip);
    expect(Object.keys(zip.files).sort()).toEqual(['Pilot (2).odraft', 'Pilot.odraft']);
  });

  it('reads each script once and writes it in every format, with the PDF options for the PDF only', async () => {
    const scripts = [meta('a', 'Pilot'), meta('b', 'Finale')];
    const reads: string[] = [];
    const calls: string[] = [];
    const result = await batchExport(scripts, choice(['odraft', 'pdf', 'fdx'], { readingCopy: true, watermark: 'Bright Lane' }), {
      readScript: async (id) => {
        reads.push(id);
        return { meta: scripts.find((s) => s.id === id)!, content: doc(scene('INT. A - DAY')) };
      },
      exportScript: async (m, _saved, format, options) => {
        calls.push(`${m.title}.${format} ${JSON.stringify(options)}`);
        if (m.title === 'Finale' && format === 'fdx') throw new Error('Could not write');
        return { data: format };
      },
    });
    expect(reads).toEqual(['a', 'b']);
    expect(calls[0]).toBe('Pilot.pdf {"readingCopy":true,"watermark":"Bright Lane"}');
    expect(result.written).toBe(5);
    expect(result.failed).toEqual([{ id: 'b', title: 'Finale', format: 'fdx', error: 'Could not write' }]);
    const zip = await JSZip.loadAsync(result.zip);
    expect(Object.keys(zip.files).sort()).toEqual(['Finale.odraft', 'Finale.pdf', 'Pilot.fdx', 'Pilot.odraft', 'Pilot.pdf']);
  });
});
