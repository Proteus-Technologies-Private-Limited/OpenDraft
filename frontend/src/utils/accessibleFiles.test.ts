/**
 * Accessible files (ATAG Part B): alt text on every picture, the script's
 * language, Script Health's accessibility checks, and both carried through
 * the formats a script is exported to and imported from.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Node, getSchema } from '@tiptap/core';
import JSZip from 'jszip';
import { DOMParser as XmldomDOMParser } from '@xmldom/xmldom';
import type { JSONContent } from '@tiptap/react';
import type { AccessibilityInput } from './accessibilityHealth';
import { block, doc, testExtensions } from '../test/screenplaySchema';

(globalThis as unknown as { DOMParser: unknown }).DOMParser = XmldomDOMParser;

// A 1×1 PNG, for the exporters that embed pictures.
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
const PNG = Uint8Array.from(atob(PNG_BASE64), (c) => c.charCodeAt(0));
vi.mock('./imageAsset', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./imageAsset')>()),
  resolveImageUrl: () => 'picture.png',
  loadImageBytes: async () => ({ data: PNG, width: 1, height: 1 }),
  loadImageData: async () => ({ dataUrl: `data:image/png;base64,${PNG_BASE64}`, width: 1, height: 1 }),
}));
const saved: { data: unknown } = { data: null };
vi.mock('./fileOps', () => ({ saveFile: (data: unknown) => { saved.data = data; return Promise.resolve(true); } }));

const { cleanAltMap, exportAlt, isDescribed, readAltText, remapAltMap, setAltEntry } = await import('./altText');
const { cleanLanguageTag: languageTag } = await import('./languageNames');
const { useEditorStore } = await import('../stores/editorStore');
const { DEFAULT_SCRIPT_PROFILE, normalizeScriptProfile } = await import('./scriptProfile');
const { documentLanguage } = await import('./documentLanguage');
const { analyzeScriptHealth } = await import('./scriptHealth');
const { DEFAULT_PAGE_LAYOUT } = await import('../stores/editorStore');

const picture = (attrs: Record<string, unknown> = {}): JSONContent => ({ type: 'screenplayImage', attrs: { assetId: 'a1', projectId: 'p', ...attrs } });
const titlePage = (attrs: Record<string, unknown>, text = ''): JSONContent => ({ type: 'titlePage', attrs: { field: 'title', ...attrs }, ...(text ? { content: [{ type: 'text', text }] } : {}) });

// The profile merges, so the language is cleared by name.
const resetProfile = () => useEditorStore.getState().setScriptProfile({ ...DEFAULT_SCRIPT_PROFILE, language: undefined });

beforeEach(() => {
  resetProfile();
  saved.data = null;
});

describe('alt text', () => {
  it('counts a description or a decorative mark, never a file name', () => {
    expect(isDescribed(readAltText({ alt: 'Maya on the pier at dusk' }))).toBe(true);
    expect(isDescribed(readAltText({ decorative: true }))).toBe(true);
    expect(isDescribed(readAltText({ alt: '  ' }))).toBe(false);
    expect(isDescribed(readAltText({ alt: 'IMG_2041.JPG' }))).toBe(false);
    expect(exportAlt(readAltText({ alt: 'IMG_2041.JPG' }))).toBe('');
    expect(exportAlt(readAltText({ alt: 'A gull', decorative: true }))).toBe('');
    expect(readAltText({ imageAlt: ' A  gull ' }, { alt: 'imageAlt' }).alt).toBe('A gull');
  });

  it('keeps a map of photos by asset id, and follows them to new ids', () => {
    const map = setAltEntry(setAltEntry({}, 'a', { alt: 'Front door', decorative: false }), 'b', { alt: '', decorative: true });
    expect(map).toEqual({ a: { alt: 'Front door' }, b: { decorative: true } });
    expect(setAltEntry(map, 'a', { alt: '', decorative: false })).toEqual({ b: { decorative: true } });
    expect(cleanAltMap({ a: { alt: 'x' }, b: 'junk', c: {}, '': { alt: 'y' } })).toEqual({ a: { alt: 'x' } });
    expect(remapAltMap(map, (id) => `new-${id}`)).toEqual({ 'new-a': { alt: 'Front door' }, 'new-b': { decorative: true } });
  });

  it('reads a language tag, and keeps it on the script profile', () => {
    expect(languageTag('pt_BR')).toBe('pt-BR');
    expect(languageTag('not a tag')).toBeNull();
    expect(normalizeScriptProfile({ pacing: 'brisk', genres: [], language: 'fr' })).toEqual({ pacing: 'brisk', genres: [], language: 'fr' });
    expect(normalizeScriptProfile({ pacing: 'brisk', genres: [], language: 'x y' })).toEqual({ pacing: 'brisk', genres: [] });
  });

  it('declares the language the writer set, else the one the text makes clear', () => {
    const french = doc(block('action', 'Je ne sais pas. Les enfants et les chiens qui dorment. Vous êtes une amie des enfants, je pense. Le vent est froid et les portes sont fermées.'));
    expect(documentLanguage(french)).toBe('fr');
    useEditorStore.getState().setScriptProfile({ ...DEFAULT_SCRIPT_PROFILE, language: 'fr-CA' });
    expect(documentLanguage(french)).toBe('fr-CA');
    // A saved script exported from the project list carries its own.
    expect(documentLanguage({ ...doc(block('action', 'x')), _scriptProfile: { language: 'es' } } as JSONContent)).toBe('es');
  });

  it('clears the language when the writer goes back to working it out from the text', () => {
    useEditorStore.getState().setScriptProfile({ ...DEFAULT_SCRIPT_PROFILE, language: 'fr' });
    useEditorStore.getState().setScriptProfile({ pacing: 'standard', genres: [], language: undefined });
    expect(useEditorStore.getState().scriptProfile.language).toBeUndefined();
  });
});

describe('Script Health accessibility checks', () => {
  const ScreenplayImageNode = Node.create({
    name: 'screenplayImage', group: 'block', atom: true,
    addAttributes: () => ({ assetId: { default: null }, projectId: { default: null }, alt: { default: null }, decorative: { default: false } }),
  });
  const schema = getSchema([...testExtensions, ScreenplayImageNode]);
  const input: AccessibilityInput = { language: 'en', beats: [], boards: [], characters: [], locations: [] };
  const run = (json: JSONContent, more: Partial<AccessibilityInput> = {}) =>
    analyzeScriptHealth(schema.nodeFromJSON(json), { numbering: {}, sceneNumbersVisible: false, dialogueChecks: false, notes: [], accessibility: { ...input, ...more } })
      .map((f) => [f.check, f.reference].filter((v) => v !== undefined).join(' '));

  it('lists pictures without alt text wherever the project keeps them', () => {
    const findings = run(doc(
      titlePage({ tpTitle: 'Harbour Lights', tpWrittenBy: 'A. Writer' }),
      picture({ alt: 'The harbour at night' }),
      picture(),
      picture({ decorative: true }),
      { type: 'sceneHeading', attrs: { storyboard: [{ id: 'f1', assetId: 'a', projectId: 'p', caption: 'Wide' }, { id: 'f2', assetId: 'b', projectId: 'p', caption: '', alt: 'Close on Maya' }] }, content: [{ type: 'text', text: 'INT. KITCHEN - DAY' }] },
    ), {
      beats: [
        { title: 'Opening image', imageUrl: 'data:x', imageAlt: '' },
        { title: 'Described', imageUrl: 'data:y', imageAlt: 'A gull' },
        // A picture kept in the project's files has no data URL.
        { title: 'Filed', imageUrl: '', imageAssetId: 'asset-1' },
      ],
      boards: [{ name: 'Mood', items: [{ type: 'image' }, { type: 'image', decorative: true }, { type: 'note' }] }],
      characters: [{ name: 'MAYA', images: ['c1', 'c2'], imageAlts: { c1: { alt: 'Maya in her coat' } } }],
      locations: [{ name: 'KITCHEN', imageAssetIds: ['l1'] }],
    });
    expect(findings).toEqual([
      'pictureNoAlt',
      'storyboardNoAlt 1',
      'beatPictureNoAlt Opening image',
      'beatPictureNoAlt Filed',
      'boardPictureNoAlt Mood',
      'characterPictureNoAlt MAYA',
      'locationPictureNoAlt KITCHEN',
    ].sort((a, b) => findings.indexOf(a) - findings.indexOf(b)));
    expect(findings).toHaveLength(7);
    expect(run(doc(picture(), block('action', 'Plain.')), { language: 'en' })).toEqual(['pictureNoAlt']);
  });

  it('flags colour-only meaning, a missing language and an empty act, and nothing the writer cannot fix', () => {
    const findings = run(doc(
      { type: 'section', attrs: { level: 1 }, content: [{ type: 'text', text: 'Act one' }] },
      { type: 'section', attrs: { level: 3 }, content: [{ type: 'text', text: 'Too deep' }] },
      { type: 'newAct', content: [] },
      { type: 'action', content: [{ type: 'text', text: 'The red words matter.', marks: [{ type: 'highlight', attrs: { color: '#ff0' } }] }] },
      block('action', Array.from({ length: 210 }, (_, i) => `word${i}`).join(' ')),
    ), { language: null });
    expect([...findings].sort()).toEqual(['colourOnly', 'emptyAct', 'missingLanguage']);
  });

  it('waits for enough text before flagging a language it cannot tell', () => {
    expect(run(doc(block('action', 'Maya waits by the door.')), { language: null })).toEqual([]);
  });

  it('has nothing to say about a draft in a known language, title page or not', () => {
    expect(run(doc(titlePage({ tpTitle: 'T', tpWrittenBy: 'W' }), block('action', 'Plain.')))).toEqual([]);
    expect(run(doc(block('action', 'Plain.')))).toEqual([]);
  });
});

describe('exports carry alt text, language and title', () => {
  const script = () => doc(
    titlePage({ tpTitle: 'Harbour Lights', tpWrittenBy: 'A. Writer' }, 'Harbour Lights'),
    block('sceneHeading', 'INT. KITCHEN - DAY'),
    picture({ alt: 'Maya at the sink' }),
    picture({ decorative: true }),
    block('action', 'Maya waits.'),
  );

  it('Word: the description on each picture, and the language only when the writer set it', async () => {
    useEditorStore.getState().setScriptProfile({ ...DEFAULT_SCRIPT_PROFILE, language: 'hi' });
    const { exportDocx, docxRunLanguage } = await import('./docxExporter');
    await exportDocx(script(), 'Harbour Lights', DEFAULT_PAGE_LAYOUT);
    const zip = await JSZip.loadAsync(saved.data as Uint8Array);
    const body = await zip.file('word/document.xml')!.async('string');
    expect(body).toMatch(/<wp:docPr [^>]*descr="Maya at the sink"/);
    expect(body).toMatch(/<wp:docPr [^>]*descr=""/);
    expect(await zip.file('word/styles.xml')!.async('string')).toMatch(/<w:lang [^>]*w:bidi="hi"/);
    // The author stays as before: the file says which app made it.
    expect(await zip.file('docProps/core.xml')!.async('string')).toContain('<dc:creator>OpenDraft</dc:creator>');
    expect(docxRunLanguage('ja')).toEqual({ value: 'ja', eastAsia: 'ja' });

    // A Word file's default language is Word's, not the writer's: importing it sets none.
    resetProfile();
    const { parseScreenplayImport } = await import('./importScreenplay');
    const bytes = (saved.data as Uint8Array).slice();
    const imported = await parseScreenplayImport('Harbour.docx', bytes.buffer as ArrayBuffer);
    expect(imported.metadata?._scriptProfile).toBeUndefined();

    // Without one set, the file is written as before, with no language.
    await exportDocx(script(), 'Harbour Lights', DEFAULT_PAGE_LAYOUT);
    const plain = await JSZip.loadAsync(saved.data as Uint8Array);
    expect(await plain.file('word/styles.xml')!.async('string')).not.toContain('<w:lang');
  });

  it('ODT: the description as the frame’s svg:desc, decorative pictures marked, and the writer’s language in its meta', async () => {
    useEditorStore.getState().setScriptProfile({ ...DEFAULT_SCRIPT_PROFILE, language: 'fr' });
    const { odtBytes } = await import('./odtExporter');
    const zip = await JSZip.loadAsync(await odtBytes(script(), 'Harbour Lights', DEFAULT_PAGE_LAYOUT));
    const content = await zip.file('content.xml')!.async('string');
    expect(content).toContain('<svg:desc>Maya at the sink</svg:desc>');
    expect(content).toContain('loext:decorative="true"');
    const meta = await zip.file('meta.xml')!.async('string');
    expect(meta).toContain('<dc:language>fr</dc:language>');
    expect(meta).not.toContain('initial-creator');
    resetProfile();
    const plain = await JSZip.loadAsync(await odtBytes(script(), 'Harbour Lights', DEFAULT_PAGE_LAYOUT));
    expect(await plain.file('meta.xml')!.async('string')).not.toContain('dc:language');
  });

  it('web page: the writer’s language, and the title, acts and scenes as headings; pictures still left out', async () => {
    useEditorStore.getState().setScriptProfile({ ...DEFAULT_SCRIPT_PROFILE, language: 'es' });
    const { downloadTextExport } = await import('./textExport');
    const { INDUSTRY_STANDARD_TEMPLATE } = await import('../stores/industryStandardTemplate');
    const options = { template: INDUSTRY_STANDARD_TEMPLATE, leftMargin: 1.5, sceneNumbersVisible: false };
    await downloadTextExport('html', script(), 'Harbour Lights', options);
    const html = saved.data as string;
    expect(html).toContain('<html lang="es">');
    expect(html).not.toContain('<img');
    expect(html).toMatch(/<h1 class="title-centred"[^>]*>HARBOUR LIGHTS<\/h1>/);
    expect(html).toMatch(/<h3 class="el-sceneHeading"[^>]*>INT\. KITCHEN - DAY<\/h3>/);
    resetProfile();
    await downloadTextExport('html', script(), 'Harbour Lights', options);
    expect(saved.data as string).toContain('<html>');
  });
});

describe('the language through FDX and Fountain', () => {
  it('survives a trip out and back through each', async () => {
    useEditorStore.getState().setScriptProfile({ ...DEFAULT_SCRIPT_PROFILE, language: 'pt-BR' });
    const { exportFDX } = await import('./fdxExporter');
    const { exportFountain } = await import('./fountainExporter');
    const { parseScreenplayImport } = await import('./importScreenplay');
    const script = doc(block('sceneHeading', 'INT. KITCHEN - DAY'), block('action', 'Maya waits.'));
    const fdx = exportFDX(script, 'T');
    expect(fdx).toContain('<OpenDraftDocumentInfo Language="pt-BR"/>');
    const fountain = exportFountain(script);
    expect(fountain.startsWith('Language: pt-BR\n\n')).toBe(true);

    resetProfile();
    // The DOM parser node tests use has no querySelector, so FDX is read directly.
    const { DOMParser } = await import('@xmldom/xmldom');
    const { readFdxLanguage } = await import('./documentInfoFormats');
    expect(readFdxLanguage(new DOMParser().parseFromString(fdx, 'text/xml') as unknown as Document)).toBe('pt-BR');
    for (const [name, text] of [['T.fountain', fountain]] as const) {
      const imported = await parseScreenplayImport(name, text);
      expect((imported.metadata?._scriptProfile as { language?: string })?.language).toBe('pt-BR');
      // The Fountain line is the title page's, never a line of action.
      expect(JSON.stringify(imported.doc)).not.toContain('Language');
    }
  });

  it('writes a linked file in its own script’s language, never the open one’s', async () => {
    useEditorStore.getState().setScriptProfile({ ...DEFAULT_SCRIPT_PROFILE, language: 'fr' });
    const { serializeContentForFormat } = await import('./linkedFileFormat');
    const other = { ...doc(block('sceneHeading', 'INT. KITCHEN - DAY'), block('action', 'Maya waits.')), _sceneNumbersVisible: true };
    expect(serializeContentForFormat('fountain', other, 'Other')).not.toContain('Language:');
    expect(serializeContentForFormat('fdx', other, 'Other')).not.toContain('OpenDraftDocumentInfo');
    const spanish = { ...other, _scriptProfile: { pacing: 'standard', genres: [], language: 'es' } };
    expect(serializeContentForFormat('fountain', spanish, 'Other')).toContain('Language: es');
  });

  it('takes a Fountain Language: line only when it holds a language tag', async () => {
    const { parseScreenplayImport } = await import('./importScreenplay');
    const imported = await parseScreenplayImport('T.fountain', 'Language: none of it is spoken here.\n\nINT. KITCHEN - DAY\n');
    expect(imported.metadata?._scriptProfile).toBeUndefined();
    expect(JSON.stringify(imported.doc)).toContain('none of it is spoken here.');
  });

  it('leaves files from other apps alone', async () => {
    const { parseScreenplayImport } = await import('./importScreenplay');
    const imported = await parseScreenplayImport('T.fountain', 'Title: Harbour\n\nINT. KITCHEN - DAY\n\nMaya waits.\n');
    expect(imported.metadata?._scriptProfile).toBeUndefined();
  });
});
