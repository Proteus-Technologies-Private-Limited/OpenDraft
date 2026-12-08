/**
 * PDF export choices: which scenes, and whether page numbers are drawn.
 *
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { sceneRangeDocument, sceneSelectionDocument, sceneHeadings } from './pdfSceneExport';
import { withoutSuggestionsJSON } from '../editor/suggestions';

interface DrawCall { text: string; page: number }

const draws: DrawCall[] = [];
let currentPage = 1;

vi.mock('jspdf', () => {
  class FakeJsPDF {
    // Document info and bookmarks (utils/pdfDocumentInfo), which these tests do not look at.
    outline = { root: { children: [] }, add: () => ({}), objStart: () => {}, makeString: (s: string) => s };
    setDocumentProperties() { return this; }
    viewerPreferences() { return this; }
    setLanguage() { return this; }
    setDisplayMode() { return this; }
    private font = 'courier';
    setFont(font: string) { this.font = font; }
    getFont() { return { fontName: this.font, fontStyle: 'normal' }; }
    addFileToVFS() {}
    addFont() {}
    setFontSize() {}
    setLineWidth() {}
    line() {}
    addPage() { currentPage++; }
    setPage(n: number) { currentPage = n; }
    addImage() {}
    getTextWidth(text: string) { return 7.2 * text.length; }
    text(text: string) { draws.push({ text, page: currentPage }); }
    output() { return new ArrayBuffer(0); }
  }
  return { default: FakeJsPDF };
});

vi.mock('./fileOps', () => ({ saveFile: vi.fn(async () => {}) }));

const { exportPDF } = await import('./pdfExporter');
const { DEFAULT_PAGE_LAYOUT } = await import('../stores/editorStore');

const block = (type: string, text: string): JSONContent => ({
  type, content: [{ type: 'text', text }],
});

const script = (): JSONContent => ({
  type: 'doc',
  content: [
    { type: 'titlePage', attrs: { field: 'title', tpTitle: 'THE SCRIPT' }, content: [{ type: 'text', text: 'THE SCRIPT' }] },
    block('sceneHeading', 'INT. HOUSE - DAY'),
    block('action', 'She waits.'),
    block('sceneHeading', 'EXT. STREET - NIGHT'),
    block('action', 'A car passes.'),
    block('sceneHeading', 'INT. CAR - CONTINUOUS'),
    block('action', 'She drives away.'),
  ],
});

/** Opening matter before scene 1, and an act break before scene 2. */
const scriptWithOpening = (): JSONContent => ({
  type: 'doc',
  content: [
    { type: 'titlePage', attrs: { field: 'title', tpTitle: 'THE SCRIPT' }, content: [{ type: 'text', text: 'THE SCRIPT' }] },
    block('action', 'FADE IN:'),
    block('action', 'A dark room.'),
    block('sceneHeading', 'INT. HOUSE - DAY'),
    block('action', 'She waits.'),
    block('newAct', 'ACT TWO'),
    block('sceneHeading', 'EXT. STREET - NIGHT'),
    block('action', 'A car passes.'),
  ],
});

const textsOf = (doc: JSONContent): string[] => (doc.content ?? []).map(
  (node) => (node.content ?? []).map((child) => child.text ?? '').join(''),
);

beforeEach(() => { draws.length = 0; currentPage = 1; });

describe('PDF scene range', () => {
  it('keeps the title page and only the chosen scenes', () => {
    const out = sceneRangeDocument(script(), { from: 1, to: 2, oneScenePerPage: false });
    expect(textsOf(out)).toEqual([
      'THE SCRIPT',
      'EXT. STREET - NIGHT',
      'A car passes.',
      'INT. CAR - CONTINUOUS',
      'She drives away.',
    ]);
  });

  it('leaves a full export untouched when no scene break is asked for', () => {
    const doc = script();
    expect(sceneRangeDocument(doc, { from: 0, to: 2, oneScenePerPage: false })).toBe(doc);
  });

  it('marks every scene after the first to start its own page', () => {
    const out = sceneRangeDocument(script(), { from: 0, to: 2, oneScenePerPage: true });
    const headings = (out.content ?? []).filter((node) => node.type === 'sceneHeading');
    expect(headings).toHaveLength(3);
    // The title page already ends with a break, so scene 1 needs none.
    expect(headings[0].attrs?.startsNewPage).toBeFalsy();
    for (const heading of headings.slice(1)) expect(heading.attrs?.startsNewPage).toBe(true);
  });

  it('clamps a range that runs past the script', () => {
    const out = sceneRangeDocument(script(), { from: 0, to: 99, oneScenePerPage: false });
    expect(textsOf(out)).toEqual(textsOf(script()));
  });
});

describe('PDF hand-picked scenes', () => {
  it('keeps the title page and only the ticked scenes, in script order', () => {
    const out = sceneSelectionDocument(script(), { scenes: [2, 0], oneScenePerPage: false });
    expect(textsOf(out)).toEqual([
      'THE SCRIPT',
      'INT. HOUSE - DAY',
      'She waits.',
      'INT. CAR - CONTINUOUS',
      'She drives away.',
    ]);
  });

  it('leaves the middle scene out', () => {
    const out = sceneSelectionDocument(script(), { scenes: [0, 2], oneScenePerPage: false });
    expect(textsOf(out).join('\n')).not.toContain('EXT. STREET - NIGHT');
  });

  it('starts every ticked scene after the first on its own page', () => {
    const out = sceneSelectionDocument(script(), { scenes: [0, 2], oneScenePerPage: true });
    const headings = (out.content ?? []).filter((node) => node.type === 'sceneHeading');
    expect(headings).toHaveLength(2);
    // The title page already breaks; only the scene after it needs one.
    expect(headings[0].attrs?.startsNewPage).toBeFalsy();
    expect(headings[1].attrs?.startsNewPage).toBe(true);
  });
});

describe('PDF page numbers', () => {
  const layout = {
    ...DEFAULT_PAGE_LAYOUT,
    headerStartPage: 1,
    headerContent: { left: '', center: '', right: '{page}.' },
  };

  it('draws them by default', async () => {
    await exportPDF(script(), 'Test', layout, { includeTitlePage: false });
    expect(draws.map((d) => d.text)).toContain('1.');
  });

  it('leaves them out when the writer turns them off', async () => {
    await exportPDF(script(), 'Test', layout, { includeTitlePage: false, pageNumbers: false });
    expect(draws.map((d) => d.text)).not.toContain('1.');
  });
});

describe('PDF scene boundaries', () => {
  it('keeps the opening matter when the export starts at scene 1', () => {
    const out = sceneRangeDocument(scriptWithOpening(), { from: 0, to: 1, oneScenePerPage: true });
    const texts = textsOf(out);
    expect(texts).toContain('FADE IN:');
    expect(texts).toContain('A dark room.');
    expect(texts.indexOf('FADE IN:')).toBeLessThan(texts.indexOf('INT. HOUSE - DAY'));
  });

  it('moves an act break to the scene it opens', () => {
    const second = sceneRangeDocument(scriptWithOpening(), { from: 1, to: 1, oneScenePerPage: false });
    const texts = textsOf(second);
    expect(texts).toContain('ACT TWO');
    expect(texts.indexOf('ACT TWO')).toBeLessThan(texts.indexOf('EXT. STREET - NIGHT'));

    const first = sceneRangeDocument(scriptWithOpening(), { from: 0, to: 0, oneScenePerPage: false });
    expect(textsOf(first)).not.toContain('ACT TWO');
  });

  it('numbers the scenes from the document that is exported', () => {
    const doc = scriptWithOpening();
    const headings = sceneHeadings(doc);
    expect(headings).toEqual(['INT. HOUSE - DAY', 'EXT. STREET - NIGHT']);
    const out = sceneSelectionDocument(doc, {
      scenes: [headings.length - 1],
      oneScenePerPage: false,
    });
    expect(textsOf(out)).toContain('EXT. STREET - NIGHT');
    expect(textsOf(out)).not.toContain('INT. HOUSE - DAY');
  });

  it('never falls back to the whole script for indices from another document', () => {
    const out = sceneSelectionDocument(script(), { scenes: [99], oneScenePerPage: false });
    // Clamped the same way a range is: the last scene, not the whole script.
    const range = sceneRangeDocument(script(), { from: 99, to: 99, oneScenePerPage: false });
    expect(textsOf(out)).toEqual(['THE SCRIPT', 'INT. CAR - CONTINUOUS', 'She drives away.']);
    expect(textsOf(out)).toEqual(textsOf(range));
  });

  it('numbers the scenes from the document that is exported, not the live one', () => {
    // A pending suggestion to turn an action into a scene heading is in the
    // editor, but not in the file the exporter lays out.
    const live: JSONContent = {
      type: 'doc',
      content: [
        block('sceneHeading', 'INT. HOUSE - DAY'),
        {
          type: 'sceneHeading',
          attrs: { suggestedType: { id: 's1', by: 'Reviewer', from: 'action' } },
          content: [{ type: 'text', text: 'INT. SUGGESTED - DAY' }],
        },
        block('sceneHeading', 'EXT. STREET - NIGHT'),
      ],
    };
    expect(sceneHeadings(live)).toHaveLength(3);
    const exported = withoutSuggestionsJSON(live);
    expect(sceneHeadings(exported)).toEqual(['INT. HOUSE - DAY', 'EXT. STREET - NIGHT']);
    // "Scene 2" is EXT. STREET in the file, despite the live list numbering it 3.
    const out = sceneSelectionDocument(exported, { scenes: [1], oneScenePerPage: false });
    expect(textsOf(out)).toEqual(['EXT. STREET - NIGHT']);
  });
});
describe('PDF one scene per page with act breaks', () => {
  it('opens the page at the act break, not at the heading after it', () => {
    const out = sceneRangeDocument(scriptWithOpening(), { from: 0, to: 1, oneScenePerPage: true });
    const blocks = out.content ?? [];
    const act = blocks.find((node) => node.type === 'newAct');
    const street = blocks.find(
      (node) => node.type === 'sceneHeading' && JSON.stringify(node).includes('EXT. STREET'),
    );
    expect(act?.attrs?.startsNewPage).toBe(true);
    expect(street?.attrs?.startsNewPage).toBeFalsy();
    // The first scene follows the opening matter, so it needs no break.
    const first = blocks.find((node) => node.type === 'sceneHeading');
    expect(first?.attrs?.startsNewPage).toBeFalsy();
  });

  it('does not put the opening matter on a page of its own', () => {
    const out = sceneRangeDocument(scriptWithOpening(), { from: 0, to: 1, oneScenePerPage: true });
    const blocks = out.content ?? [];
    const fadeIn = blocks.find((node) => (node.content ?? []).some((child) => child.text === 'FADE IN:'));
    expect(fadeIn?.attrs?.startsNewPage).toBeFalsy();
    const house = blocks.find((node) => node.type === 'sceneHeading');
    expect(house?.attrs?.startsNewPage).toBeFalsy();
  });

  it('draws the opening matter and scene 1 on the same page', async () => {
    draws.length = 0;
    currentPage = 1;
    const out = sceneRangeDocument(scriptWithOpening(), { from: 0, to: 1, oneScenePerPage: true });
    await exportPDF(out, 'Test', { ...DEFAULT_PAGE_LAYOUT, headerStartPage: 1 }, { includeTitlePage: false });
    // The page each line was drawn on.
    const pageOf = (needle: string) => draws
      .filter((draw) => draw.text.includes(needle))
      .map((draw) => draw.page);
    expect(pageOf('FADE IN:')).toEqual([1]);
    expect(pageOf('INT. HOUSE')).toEqual([1]);
    expect(pageOf('ACT TWO')).toEqual([2]);
    expect(pageOf('EXT. STREET')).toEqual([2]);
  });
});