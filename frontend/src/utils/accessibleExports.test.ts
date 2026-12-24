/**
 * Accessible exports: headings in order through Word, ODT and the web page,
 * the web page's landmarks and skip link, and large print.
 *
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import JSZip from 'jszip';
import { DOMParser as XmldomDOMParser } from '@xmldom/xmldom';
import type { JSONContent } from '@tiptap/react';
import { block, doc } from '../test/screenplaySchema';

(globalThis as unknown as { DOMParser: unknown }).DOMParser = XmldomDOMParser;
// jsPDF reaches atob through window, which the test setup gives without it.
const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

const saved: { data: unknown } = { data: null };
vi.mock('./fileOps', () => ({ saveFile: (data: unknown) => { saved.data = data; return Promise.resolve(true); } }));

const { exportHeadingLevels } = await import('./exportHeadings');
const { largePrintLayout, largePrintOptions, withLargePrint, LARGE_PRINT_PT } = await import('./largePrint');
const { DEFAULT_PAGE_LAYOUT } = await import('../stores/editorStore');

const title = (text: string, author = 'A. Writer'): JSONContent => ({
  type: 'titlePage', attrs: { field: 'title', tpTitle: text, tpWrittenBy: author }, content: [{ type: 'text', text }],
});

const withActs = () => doc(
  title('Harbour Lights'),
  block('newAct', 'ACT ONE'),
  block('sceneHeading', 'INT. KITCHEN - DAY'),
  block('action', 'Maya waits.'),
);
const scenesOnly = () => doc(block('sceneHeading', 'INT. KITCHEN - DAY'), block('action', 'Maya waits.'));

beforeEach(() => { saved.data = null; });

describe('heading levels', () => {
  it('run from 1 with no gap, whatever the script holds', () => {
    expect(exportHeadingLevels(withActs().content!, true)).toEqual({ title: 1, elements: { newAct: 2, sceneHeading: 3 } });
    expect(exportHeadingLevels(scenesOnly().content!, true)).toEqual({ title: 1, elements: { sceneHeading: 2 } });
    expect(exportHeadingLevels(scenesOnly().content!, false)).toEqual({ elements: { sceneHeading: 1 } });
    expect(exportHeadingLevels([{ type: 'newAct' }], false)).toEqual({ elements: { newAct: 1 } });
    expect(exportHeadingLevels([{ type: 'action' }], false)).toEqual({ elements: {} });
  });
});

describe('Word', () => {
  it('gives acts and scenes outline levels and writes the title in Word’s Title style', async () => {
    const { exportDocx } = await import('./docxExporter');
    await exportDocx(withActs(), 'Harbour Lights', DEFAULT_PAGE_LAYOUT);
    const zip = await JSZip.loadAsync(saved.data as Uint8Array);
    const styles = await zip.file('word/styles.xml')!.async('string');
    const outline = (id: string) => styles.match(new RegExp(`<w:style [^>]*w:styleId="${id}"[\\s\\S]*?</w:style>`))?.[0].match(/<w:outlineLvl w:val="(\d)"/)?.[1];
    expect(outline('Title')).toBe('0');
    expect(outline('newAct')).toBe('1');
    expect(outline('sceneHeading')).toBe('2');
    expect(outline('action')).toBeUndefined();
    const body = await zip.file('word/document.xml')!.async('string');
    expect(body).toMatch(/<w:pStyle w:val="Title"\/>[\s\S]*?HARBOUR LIGHTS/);
    expect(await zip.file('docProps/core.xml')!.async('string')).toContain('<dc:title>Harbour Lights</dc:title>');
  });

  it('starts at the top level when there is no title or act', async () => {
    const { exportDocx } = await import('./docxExporter');
    await exportDocx(scenesOnly(), 'Kitchen', DEFAULT_PAGE_LAYOUT);
    const styles = await (await JSZip.loadAsync(saved.data as Uint8Array)).file('word/styles.xml')!.async('string');
    expect(styles.match(/<w:style [^>]*w:styleId="sceneHeading"[\s\S]*?<\/w:style>/)?.[0]).toContain('<w:outlineLvl w:val="0"/>');
  });
});

describe('ODT', () => {
  it('writes the title, acts and scenes as headings', async () => {
    const { odtBytes } = await import('./odtExporter');
    const zip = await JSZip.loadAsync(await odtBytes(withActs(), 'Harbour Lights', DEFAULT_PAGE_LAYOUT));
    const content = await zip.file('content.xml')!.async('string');
    expect(content).toMatch(/<text:h [^>]*text:outline-level="1"[^>]*>(<text:span[^>]*>)?HARBOUR LIGHTS/);
    expect(content).toMatch(/<text:h [^>]*text:outline-level="2"[^>]*>[\s\S]*?ACT ONE[\s\S]*?<\/text:h>/);
    expect(content).toMatch(/<text:h [^>]*text:outline-level="3"[^>]*>[\s\S]*?INT\. KITCHEN - DAY[\s\S]*?<\/text:h>/);
    expect(content).toMatch(/<text:p [^>]*>[\s\S]*?Maya waits\./);
    new XmldomDOMParser().parseFromString(content, 'application/xml');
    expect(await zip.file('meta.xml')!.async('string')).toContain('<dc:title>Harbour Lights</dc:title>');
  });
});

describe('web page', () => {
  const options = async () => {
    const { INDUSTRY_STANDARD_TEMPLATE } = await import('../stores/industryStandardTemplate');
    return { template: INDUSTRY_STANDARD_TEMPLATE, leftMargin: 1.5, sceneNumbersVisible: false };
  };

  it('has the title page as banner, the script as main, a skip link and headings in order', async () => {
    const { exportHtml } = await import('./textExport');
    const html = exportHtml(withActs(), 'Harbour Lights', await options());
    expect(html).toMatch(/<a class="skip-link" href="#script" lang="en">Skip to the script<\/a>/);
    // The banner sits outside main, so it is a landmark of its own.
    expect(html.indexOf('<header class="title-page">')).toBeLessThan(html.indexOf('<main id="script"'));
    expect(html.indexOf('</header>')).toBeLessThan(html.indexOf('<main id="script"'));
    expect(html).toMatch(/<h1 [^>]*>HARBOUR LIGHTS<\/h1>/);
    expect(html).toMatch(/<h2 class="el-newAct"[^>]*>ACT ONE<\/h2>/);
    expect(html).toMatch(/<h3 class="el-sceneHeading"[^>]*>INT\. KITCHEN - DAY<\/h3>/);
  });

  it('always has one top-level heading, and no skip link with nothing to skip', async () => {
    const { exportHtml } = await import('./textExport');
    const html = exportHtml(scenesOnly(), 'Kitchen', await options());
    expect(html).toContain('<h1 class="visually-hidden">Kitchen</h1>');
    expect(html).toMatch(/<h2 class="el-sceneHeading"[^>]*>INT\. KITCHEN - DAY<\/h2>/);
    expect(html).not.toContain('skip-link"');
    expect(html.match(/<h1/g)).toHaveLength(1);
  });

  it('marks the file’s name as the heading when the title page has no title', async () => {
    const { exportHtml } = await import('./textExport');
    const untitled: JSONContent = { type: 'titlePage', attrs: { field: 'title', tpWrittenBy: 'A. Writer' } };
    const html = exportHtml(doc(untitled, block('sceneHeading', 'INT. KITCHEN - DAY')), 'Kitchen', await options());
    expect(html).toMatch(/<header class="title-page">\n<h1 class="visually-hidden">Kitchen<\/h1>/);
    expect(html.match(/<h1/g)).toHaveLength(1);
  });
});

describe('large print', () => {
  it('sets 18 point sans-serif on the same page, black on white, renumbered, one page to a sheet', () => {
    const layout = largePrintLayout(DEFAULT_PAGE_LAYOUT);
    expect(layout.fontSize).toBe(LARGE_PRINT_PT);
    expect(layout.pageWidth).toBe(DEFAULT_PAGE_LAYOUT.pageWidth);
    expect(layout.leftMargin).toBe(DEFAULT_PAGE_LAYOUT.leftMargin);
    const keep = () => true;
    const options = largePrintOptions({ textColors: true, pageLabels: ['1', '1A'], highlightCharacters: ['MAYA'], pageSelection: { keep, twoUp: true } });
    expect(options).toMatchObject({ documentFont: 'Arial', textColors: false, pageLabels: null, sheet: null, highlightCharacters: ['MAYA'] });
    expect(options.pageSelection).toEqual({ keep, twoUp: false });
  });

  it('keeps a script already set larger, and changes nothing when off', () => {
    expect(largePrintLayout({ ...DEFAULT_PAGE_LAYOUT, fontSize: 24 }).fontSize).toBe(24);
    const options = { textColors: true };
    expect(withLargePrint(false, DEFAULT_PAGE_LAYOUT, options)).toEqual([DEFAULT_PAGE_LAYOUT, options]);
  });

  it('runs a script to more pages in the PDF', async () => {
    const { renderPDF } = await import('./pdfExporter');
    const long = doc(...Array.from({ length: 60 }, (_, i) => block('action', `Line ${i + 1} of a long scene that goes on for a while longer than one line would.`)));
    const pages = async (layout: typeof DEFAULT_PAGE_LAYOUT, opts = {}) => {
      const { bytes } = await renderPDF(long, 'Long', layout, opts);
      return (new TextDecoder('latin1').decode(bytes).match(/\/Type \/Page\b/g) ?? []).length;
    };
    const standard = await pages(DEFAULT_PAGE_LAYOUT);
    const [layout, opts] = withLargePrint(true, DEFAULT_PAGE_LAYOUT, {});
    expect(await pages(layout, opts)).toBeGreaterThan(standard);
  });
});

describe('lines wider than their column', () => {
  /** The horizontal scales the PDF draws lines at: one entry per squeezed line. */
  const squeezes = (bytes: Uint8Array) => [...new TextDecoder('latin1').decode(bytes)
    .matchAll(/^([\d.]+) 0\.? 0\.? 1\.? [\d.-]+ 0\.? cm$/gm)].map((m) => Number(m[1]));
  const shouting = () => doc(
    block('character', 'MAYA'),
    block('dialogue', 'WHAT DO YOU MEAN, WE HAVE NO MORE WATER? WHO WOULD DO THAT TO US?'),
    block('action', 'Maya waits by the window.'),
  );

  it('need no squeeze when they fit', async () => {
    const { lineSqueeze } = await import('./pdfExporter');
    expect(lineSqueeze(250, 252)).toBe(1);
    expect(lineSqueeze(252.3, 252)).toBe(1);
    expect(lineSqueeze(264, 252)).toBeCloseTo(252 / 264, 10);
    expect(lineSqueeze(10, 0)).toBe(1);
  });

  it('are drawn narrower in a proportional face, so all-caps dialogue stays inside its column', async () => {
    const { renderPDF } = await import('./pdfExporter');
    const [layout, opts] = withLargePrint(true, DEFAULT_PAGE_LAYOUT, {});
    const scales = squeezes((await renderPDF(shouting(), 'Shout', layout, opts)).bytes);
    expect(scales.length).toBeGreaterThan(0);
    expect(scales.every((s) => s > 0.5 && s < 1)).toBe(true);
    // Arial at the standard size, as a writer can already set.
    const wide = doc(block('character', 'MAYA'), block('dialogue', 'MMMMMMMM WWWWWWWW MMMMMMMM WWWWWWWW'));
    expect(squeezes((await renderPDF(wide, 'Wide', DEFAULT_PAGE_LAYOUT, { documentFont: 'Arial' })).bytes).length).toBeGreaterThan(0);
  });

  it('never happen in Courier, whose letters are the grid', async () => {
    const { renderPDF } = await import('./pdfExporter');
    const script = doc(
      block('sceneHeading', 'INT. WAREHOUSE - NIGHT - CONTINUOUS - MOMENTS LATER - FLASHBACK'),
      block('action', 'WWWWWWWWWW MMMMMMMMMM WWWWWWWWWW MMMMMMMMMM WWWWWWWWWW MMMMMMMMMM'),
      ...shouting().content!,
      block('transition', 'SMASH CUT TO BLACK AND WHITE:'),
    );
    // These fill their narrow columns to the last cell the grid allows.
    script.content!.push(block('parenthetical', '(under his breath, to Sam)'), block('transition', 'SLOW DISSOLVE TO THE:'));
    expect(squeezes((await renderPDF(script, 'Courier', DEFAULT_PAGE_LAYOUT, {})).bytes)).toEqual([]);
    expect(squeezes((await renderPDF(script, 'Courier', largePrintLayout(DEFAULT_PAGE_LAYOUT), {})).bytes)).toEqual([]);
  });
});
