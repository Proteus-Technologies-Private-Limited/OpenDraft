/**
 * The Text Message element: which formats offer it, and that its column, its
 * italics and its name survive pagination, every export and the way back in.
 *
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import JSZip from 'jszip';
import { DOMParser as XmldomDOMParser } from '@xmldom/xmldom';
import type { JSONContent } from '@tiptap/react';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { block, doc, pmDoc } from '../test/screenplaySchema';

(globalThis as unknown as { DOMParser: unknown }).DOMParser = XmldomDOMParser;
const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

const saved: { data: Uint8Array | null } = { data: null };
vi.mock('./fileOps', () => ({ saveFile: (data: Uint8Array) => { saved.data = data; return Promise.resolve(true); } }));

const { TEXT_MESSAGE_ID, TEXT_MESSAGE_LABEL } = await import('../stores/formattingTypes');
const { SYSTEM_TEMPLATES, findTemplate, useFormattingTemplateStore } = await import('../stores/formattingTemplateStore');
const { INDUSTRY_STANDARD_TEMPLATE } = await import('../stores/industryStandardTemplate');
const { MANUSCRIPT_ID } = await import('../stores/templates/manuscriptTemplate');
const { DEFAULT_PAGE_LAYOUT } = await import('../stores/editorStore');
const { elementLabel } = await import('../editor/elementLabels');
const { buildTemplateHints, charsPerLineFor } = await import('../editor/pagination');
const { generateTemplateCss } = await import('./templateCss');
const { templateColumns } = await import('./speechBeside');
const { exportPDF } = await import('./pdfExporter');
const { exportDocx } = await import('./docxExporter');
const { parseDocx } = await import('./docxImporter');
const { odtBytes } = await import('./odtExporter');
const { exportFDX } = await import('./fdxExporter');
const { resolveFdxType } = await import('./fdxParser');
const { exportFountain } = await import('./fountainExporter');
const { parseFountain } = await import('./fountainParser');
const { scriptToBook, opensSection } = await import('./bookModel');
const { bookToEpub } = await import('./bookEpub');
const { layoutBook, TRIM_SIZES } = await import('./bookPdf');
const { analyzeScriptHealth } = await import('./scriptHealth');

const message = (text: string): JSONContent => ({
  type: 'customElement',
  attrs: { customTypeId: TEXT_MESSAGE_ID, customLabel: TEXT_MESSAGE_LABEL },
  content: [{ type: 'text', text }],
});
const LONG = 'MAYA: Wait for me by the harbour wall and do not talk to anybody until I get there, please.';
const script = () => doc(
  block('sceneHeading', 'INT. KITCHEN - NIGHT'),
  block('action', 'Maya’s phone lights up.'),
  message('DYLAN: Hey. You up?'),
  message(LONG),
  block('action', 'She puts it down.'),
);

const use = (id: string | null) => useFormattingTemplateStore.setState({ activeTemplateId: id });
beforeEach(() => { saved.data = null; });
afterEach(() => { useFormattingTemplateStore.setState({ templates: [], activeTemplateId: null }); });

describe('which formats offer it', () => {
  it('film, television, scriptments and prose, not stage, audio, comics or AV', () => {
    const offering = Object.values(SYSTEM_TEMPLATES).filter((tpl) => tpl.rules[TEXT_MESSAGE_ID]?.enabled).map((tpl) => tpl.id).sort();
    expect(offering).toEqual([
      '__animation__', '__half_hour_single_cam__', '__industry_standard__', '__interactive__', '__manuscript__', '__multicam_sitcom__',
      '__one_hour_drama__', '__scriptment__', '__short_story__', '__vertical_series__',
    ]);
  });

  it('a saved format from before it gets it switched off, and its page is unchanged', () => {
    const rules = { ...INDUSTRY_STANDARD_TEMPLATE.rules };
    delete rules[TEXT_MESSAGE_ID];
    const old: FormattingTemplate = { ...INDUSTRY_STANDARD_TEMPLATE, id: 'mine', category: 'user', rules };
    useFormattingTemplateStore.setState({ templates: [old] });
    const filled = findTemplate('mine')!;
    expect(filled.rules[TEXT_MESSAGE_ID].enabled).toBe(false);
    expect(templateColumns(filled)).toBeNull();
  });

  it('keeps a label the writer gave it', () => {
    expect(elementLabel(TEXT_MESSAGE_ID, TEXT_MESSAGE_LABEL)).toBe('Text Message');
    expect(elementLabel(TEXT_MESSAGE_ID, 'DM')).toBe('DM');
  });
});

describe('on the page', () => {
  it('is measured in its own column, which the PDF prints in', async () => {
    const hints = buildTemplateHints(INDUSTRY_STANDARD_TEMPLATE);
    const width = charsPerLineFor(hints, 'customElement', TEXT_MESSAGE_ID, 1);
    expect(width).toBe(charsPerLineFor(hints, 'dialogue', 'dialogue', 1));
    expect(charsPerLineFor(hints, 'customElement', 'soundEffect', 1)).toBe(62);

    await exportPDF(script(), 'Texts', DEFAULT_PAGE_LAYOUT);
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(saved.data!) }).promise;
    const { items } = await (await pdf.getPage(1)).getTextContent();
    const drawn = items.filter((it): it is Extract<typeof it, { str: string }> => 'str' in it && !!it.str.trim());
    const leftOf = (start: string) => drawn.find((it) => it.str.startsWith(start))!.transform[4] / 72;
    expect(leftOf('DYLAN')).toBeCloseTo(2.5, 1);
    expect(leftOf('She')).toBeCloseTo(1.5, 1);
    expect(LONG.length).toBeGreaterThan(62);
    expect(leftOf('MAYA')).toBeCloseTo(2.5, 1);
  });

  it('is styled on the default format, whose built-in elements the static stylesheet draws', () => {
    const css = generateTemplateCss(INDUSTRY_STANDARD_TEMPLATE, DEFAULT_PAGE_LAYOUT, { withoutStaticRules: true });
    expect(css).toMatch(/\[data-custom-type="textMessage"\] \{[^}]*font-style: italic;/);
    expect(css).not.toContain('.screenplay-element.action');
  });

  it('counts as an answer to the cue above it in Script Health', () => {
    const checks = (...content: JSONContent[]) => analyzeScriptHealth(pmDoc(doc(block('sceneHeading', 'INT. KITCHEN - NIGHT'), ...content)), { notes: [], dialogueChecks: true, numbering: {}, sceneNumbersVisible: false })
      .map((f) => f.check);
    expect(checks(block('character', 'DYLAN'), message('Hey. You up?'))).not.toContain('missingDialogue');
    expect(checks(block('character', 'DYLAN'), block('action', 'He leaves.'))).toContain('missingDialogue');
  });
});

describe('exports', () => {
  it('Word: its own style, indents and italics, read back as the same element', async () => {
    await exportDocx(script(), 'Texts', DEFAULT_PAGE_LAYOUT);
    const xml = await (await JSZip.loadAsync(saved.data!)).file('word/document.xml')!.async('string');
    const para = xml.match(/<w:p>(?:(?!<\/w:p>)[\s\S])*DYLAN[\s\S]*?<\/w:p>/)![0];
    expect(para).toContain('<w:pStyle w:val="textMessage"/>');
    expect(para).toContain('<w:i/>');
    expect(para).toContain('w:left="1440"');

    const { doc: back } = await parseDocx(saved.data!.buffer as ArrayBuffer);
    expect((back.content ?? []).filter((n) => n.type === 'customElement')).toEqual([message('DYLAN: Hey. You up?'), message(LONG)]);
  });

  it('ODT: its own style with its indents', async () => {
    const zip = await JSZip.loadAsync(await odtBytes(script(), 'Texts', DEFAULT_PAGE_LAYOUT));
    const styles = await zip.file('styles.xml')!.async('string');
    const style = styles.match(/<style:style [^>]*style:display-name="Text Message"[\s\S]*?<\/style:style>/)![0];
    expect(style).toMatch(/fo:margin-left="1(\.0+)?in"/);
  });

  it('Final Draft: a type it is told about, only when the script uses it', () => {
    const fdx = exportFDX(script(), 'Texts');
    expect(fdx).toContain('<ElementSettings Type="Text Message">');
    expect(fdx.match(/<Paragraph [^>]*Type="Text Message"/g)).toHaveLength(2);
    expect(exportFDX(doc(block('action', 'Rain.')), 'Rain')).not.toContain('Text Message');
    expect(resolveFdxType('Text Message')).toEqual({ kind: 'custom', customTypeId: TEXT_MESSAGE_ID, customLabel: TEXT_MESSAGE_LABEL });
  });

  it('Final Draft: Action in a format that has it switched off', () => {
    const off = { ...INDUSTRY_STANDARD_TEMPLATE, rules: { ...INDUSTRY_STANDARD_TEMPLATE.rules, [TEXT_MESSAGE_ID]: { ...INDUSTRY_STANDARD_TEMPLATE.rules[TEXT_MESSAGE_ID], enabled: false } } };
    const fdx = exportFDX(script(), 'Texts', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { template: off });
    expect(fdx).not.toContain('Text Message');
    expect(fdx.match(/<Paragraph [^>]*Type="Action"/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('Fountain: Action, one paragraph a message, never a character cue', () => {
    const out = exportFountain(doc(block('action', 'A buzz.'), message('LOL'), message('MAYA: Stop.'), block('action', 'Silence.')));
    const back = parseFountain(out);
    expect((back.content ?? []).map((n) => n.type)).not.toContain('character');
    expect(out).toContain('!LOL\n\n');
    expect(out).toMatch(/MAYA: Stop\.\n\n/);
  });
});

describe('a book', () => {
  const novel = () => doc(
    block('sceneHeading', 'Chapter One'), block('action', 'The phone buzzed.'),
    message('Mara: Where are you?'), block('action', 'She waited.'),
  );
  const layout = { chapterStyle: 'classic' as const, ornament: 'asterisks' as const, dropCaps: false, contents: false };
  const matter = { copyright: '', dedication: '', aboutAuthor: '' };
  const labels = { contents: 'Contents', aboutAuthor: 'About the Author' };

  it('sets a message apart without starting a new section', async () => {
    use(MANUSCRIPT_ID);
    const book = scriptToBook(novel(), 'Lamp');
    const { blocks } = book.sections[0];
    expect(blocks.map((b) => b.kind)).toEqual(['paragraph', 'message', 'paragraph']);
    expect(opensSection(blocks, 2)).toBe(false);

    const zip = await JSZip.loadAsync(await bookToEpub(book, { language: 'en', layout, matter, labels }));
    const pages = await Promise.all(Object.values(zip.files).filter((f) => f.name.endsWith('.xhtml')).map((f) => f.async('string')));
    expect(pages.join('\n')).toContain('<p class="message">Mara: Where are you?</p>');
  });

  it('is inset and italic in the print PDF', () => {
    const book = scriptToBook(novel(), 'Lamp');
    const { pages } = layoutBook(book, { trim: TRIM_SIZES[3], layout, matter, labels, rectoChapters: true } as Parameters<typeof layoutBook>[1],
      (text, size) => text.length * size * 0.5);
    const words = pages.flatMap((p) => p.ops).filter((op) => op.t === 'text');
    const find = (start: string) => words.find((op) => op.text.startsWith(start))!;
    expect(find('Mara').italic).toBe(true);
    expect(find('The').italic).toBe(false);
    expect(find('Mara').x).toBeGreaterThan(find('The').x);
  });
});
